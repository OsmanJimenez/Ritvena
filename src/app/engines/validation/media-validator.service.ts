import { Injectable } from '@angular/core';
import {
  ALL_FORMATS,
  BlobSource,
  CanvasSink,
  EncodedPacketSink,
  Input,
} from 'mediabunny';
import {
  ValidationCheckItem,
  ValidationReport,
  ValidationStatus,
} from '../../domain/media/media.models';

export interface ValidateMediaOptions {
  expectVideo: boolean;
  expectAudio: boolean;
  expectedDurationSec?: number;
  durationToleranceSec?: number;
  /** Run Level 3 selective decode of first & last frame when WebCodecs decoder is available */
  runSelectiveDecode?: boolean;
}

/**
 * Transversal multimedia validator (Section 18).
 * Level 1: Structural (size > 0, container parse, expected tracks, decoderConfig, duration > 0).
 * Level 2: Temporal & Keyframe (duration tolerance, first video packet is a keyframe, valid timestamps).
 * Level 3: Selective Decode (optional sample frame decode at start & near end).
 */
@Injectable({ providedIn: 'root' })
export class MediaValidatorService {
  async validateBlob(blob: Blob, options: ValidateMediaOptions): Promise<ValidationReport> {
    const checks: ValidationCheckItem[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];

    const sizeOk = blob.size > 0;
    checks.push({
      level: 1,
      name: 'Tamaño de archivo',
      passed: sizeOk,
      detail: sizeOk ? `${blob.size} bytes` : 'El archivo generado está vacío (0 bytes).',
    });

    if (!sizeOk) {
      errors.push('El archivo exportado está vacío.');
      return {
        status: 'invalid',
        checkedAt: Date.now(),
        sizeBytes: 0,
        detectedContainer: null,
        detectedDurationSec: null,
        hasVideo: false,
        hasAudio: false,
        startsWithKeyframe: null,
        checks,
        warnings,
        errors,
      };
    }

    const input = new Input({
      source: new BlobSource(blob),
      formats: ALL_FORMATS,
    });

    let detectedContainer: string | null = null;
    let detectedDurationSec: number | null = null;
    let hasVideo = false;
    let hasAudio = false;
    let startsWithKeyframe: boolean | null = null;

    try {
      // Level 1: Container & tracks
      const format = await input.getFormat();
      detectedContainer = format.name;
      checks.push({
        level: 1,
        name: 'Contenedor reconocido',
        passed: true,
        detail: format.name,
      });

      const duration = await input.computeDuration();
      detectedDurationSec = Number.isFinite(duration) ? duration : null;
      const durationValid = detectedDurationSec !== null && detectedDurationSec > 0.02;
      checks.push({
        level: 1,
        name: 'Duración válida',
        passed: durationValid,
        detail: durationValid
          ? `${detectedDurationSec!.toFixed(2)} s`
          : 'No se pudo determinar una duración válida.',
      });
      if (!durationValid) {
        errors.push('El archivo no reporta una duración válida.');
      }

      const videoTrack = await input.getPrimaryVideoTrack();
      const audioTrack = await input.getPrimaryAudioTrack();
      hasVideo = Boolean(videoTrack);
      hasAudio = Boolean(audioTrack);

      if (options.expectVideo) {
        checks.push({
          level: 1,
          name: 'Pista de vídeo presente',
          passed: hasVideo,
          detail: hasVideo ? `${videoTrack!.displayWidth}×${videoTrack!.displayHeight}` : 'Ausente',
        });
        if (!hasVideo) {
          errors.push('Se esperaba una pista de vídeo pero el resultado no contiene vídeo.');
        } else {
          const decCfg = await videoTrack!.getDecoderConfig();
          const hasConfig = Boolean(decCfg && decCfg.codec);
          checks.push({
            level: 1,
            name: 'Configuración de decodificador vídeo',
            passed: hasConfig,
            detail: hasConfig ? decCfg!.codec : 'Falta configuración de códec (avcC/hvcC)',
          });
          if (!hasConfig) {
            errors.push('La pista de vídeo no contiene configuración válida de decodificador.');
          }
        }
      }

      if (options.expectAudio) {
        checks.push({
          level: 1,
          name: 'Pista de audio presente',
          passed: hasAudio,
          detail: hasAudio
            ? `${audioTrack!.sampleRate} Hz · ${audioTrack!.numberOfChannels} ch`
            : 'Ausente',
        });
        if (!hasAudio) {
          warnings.push('No se detectó pista de audio en el archivo final.');
        }
      }

      // Level 2: Temporal & Keyframe integrity
      if (
        options.expectedDurationSec !== undefined &&
        options.expectedDurationSec > 0 &&
        detectedDurationSec !== null
      ) {
        const tolerance = options.durationToleranceSec ?? Math.max(1.0, options.expectedDurationSec * 0.15);
        const diff = Math.abs(detectedDurationSec - options.expectedDurationSec);
        const withinTol = diff <= tolerance;
        checks.push({
          level: 2,
          name: 'Coherencia de duración',
          passed: withinTol,
          detail: `Esperado ~${options.expectedDurationSec.toFixed(2)} s, obtenido ${detectedDurationSec.toFixed(2)} s (Δ ${diff.toFixed(2)} s)`,
        });
        if (!withinTol) {
          warnings.push(
            `La duración final (${detectedDurationSec.toFixed(2)} s) difiere de la solicitada (${options.expectedDurationSec.toFixed(2)} s).`,
          );
        }
      }

      if (videoTrack) {
        const packetSink = new EncodedPacketSink(videoTrack);
        const firstPacket = await packetSink.getFirstPacket({ metadataOnly: true });
        if (!firstPacket) {
          startsWithKeyframe = false;
          checks.push({
            level: 2,
            name: 'Primer paquete de vídeo',
            passed: false,
            detail: 'No se encontraron paquetes codificados de vídeo.',
          });
          errors.push('La pista de vídeo no contiene fotogramas codificados.');
        } else {
          startsWithKeyframe = firstPacket.type === 'key';
          checks.push({
            level: 2,
            name: 'Inicio en keyframe (IDR)',
            passed: startsWithKeyframe,
            detail: startsWithKeyframe
              ? `Primer paquete es keyframe (PTS ${firstPacket.timestamp.toFixed(3)} s)`
              : `El primer paquete es "${firstPacket.type}" en lugar de keyframe.`,
          });
          if (!startsWithKeyframe) {
            errors.push('El archivo no comienza en un fotograma clave (keyframe).');
          }

          if (firstPacket.timestamp < -0.5) {
            warnings.push(
              `Timestamp inicial negativo (${firstPacket.timestamp.toFixed(2)} s): algunos editores externos pueden mostrar un congelamiento inicial.`,
            );
          }
        }

        // Level 3: Selective decode verification (start & near end)
        if (options.runSelectiveDecode && (await videoTrack.canDecode())) {
          try {
            const canvasSink = new CanvasSink(videoTrack, { width: 160, fit: 'contain' });
            const startFrame = await canvasSink.getCanvas(0.02);
            const endTs = Math.max(0.02, (detectedDurationSec ?? 0.2) - 0.15);
            const endFrame = await canvasSink.getCanvas(endTs);
            const decodedOk = Boolean(startFrame && endFrame);
            checks.push({
              level: 3,
              name: 'Decodificación selectiva (inicio/fin)',
              passed: decodedOk,
              detail: decodedOk
                ? 'Fotogramas inicial y final decodificados correctamente.'
                : 'No se pudo decodificar el fotograma inicial o final.',
            });
            if (!decodedOk) {
              warnings.push('La decodificación selectiva de muestra no devolvió ambos fotogramas.');
            }
          } catch {
            checks.push({
              level: 3,
              name: 'Decodificación selectiva (inicio/fin)',
              passed: false,
              detail: 'El decodificador local falló al decodificar un fotograma de prueba.',
            });
            warnings.push('No se pudo completar la decodificación selectiva en este navegador.');
          }
        }
      }
    } catch (err) {
      errors.push(
        `El contenedor generado no pudo leerse correctamente: ${err instanceof Error ? err.message : 'error estructural'}.`,
      );
      checks.push({
        level: 1,
        name: 'Lectura del contenedor',
        passed: false,
        detail: err instanceof Error ? err.message : 'Contenedor inválido',
      });
    } finally {
      input.dispose();
    }

    const status: ValidationStatus =
      errors.length > 0
        ? 'invalid'
        : warnings.length > 0
          ? 'valid-with-warnings'
          : 'valid';

    return {
      status,
      checkedAt: Date.now(),
      sizeBytes: blob.size,
      detectedContainer,
      detectedDurationSec,
      hasVideo,
      hasAudio,
      startsWithKeyframe,
      checks,
      warnings,
      errors,
    };
  }
}
