import { Injectable, inject } from '@angular/core';
import {
  ALL_FORMATS,
  AudioBufferSource,
  AudioCodec,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Conversion,
  ConversionOptions,
  Input,
  Mp4OutputFormat,
  Output,
  OutputFormat,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  Quality,
  VideoCodec,
  VideoSampleSink,
  WavOutputFormat,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { ExportLogService } from '../../core/diagnostics/export-log.service';
import {
  ExportConfiguration,
  ExportQualityPreset,
  ExportResultItem,
  MediaAsset,
  MediaMetadata,
  MediaSegment,
  OutputContainerFormat,
  PrecisionMode,
  ProcessingPlan,
  ProcessingProgress,
} from '../../domain/media/media.models';
import {
  AspectRatioPreset,
  AudioEditParams,
  MergeClipItem,
  MusicOperationParams,
  ResizeOperationParams,
  TrimOperationParams,
} from '../../domain/operations/operation.models';
import { getVideoBitrateForPreset, planExportStrategy } from '../../domain/export/export-planner';
import { AudioMixerEngine } from '../audio/audio-mixer.engine';
import { FileSaverService } from '../export/file-saver.service';
import { MediaValidatorService } from '../validation/media-validator.service';

@Injectable({ providedIn: 'root' })
export class MediabunnyEngine {
  private readonly capabilities = inject(CapabilitiesService);
  private readonly audioMixer = inject(AudioMixerEngine);
  private readonly validator = inject(MediaValidatorService);
  private readonly exportLog = inject(ExportLogService);
  private readonly fileSaver = inject(FileSaverService);

  /**
   * RF-01: Inspects a local video or audio file using Mediabunny without loading it all into memory.
   * Detects real VFR/CFR via computeFrameRateMetrics() and preserves fractional FPS.
   */
  async inspectFile(rawFile: File): Promise<MediaAsset> {
    if (!rawFile || rawFile.size === 0) {
      throw new Error('El archivo seleccionado está vacío (0 bytes).');
    }

    // On mobile (Android content:// URIs), materializing files <= 80 MB into a stable in-memory File
    // prevents temporary content-provider expiration (NetworkError) during playback and export.
    let file = rawFile;
    const isMobile =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    if (isMobile && rawFile.size > 0 && rawFile.size <= 80 * 1024 * 1024) {
      try {
        const bytes = await rawFile.arrayBuffer();
        file = new File([bytes], rawFile.name, {
          type: rawFile.type || 'video/mp4',
          lastModified: rawFile.lastModified,
        });
      } catch {
        file = rawFile;
      }
    }

    const objectUrl = URL.createObjectURL(file);
    const id = `asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const input = new Input({
        source: new BlobSource(file),
        formats: ALL_FORMATS,
      });

      try {
        const format = await input.getFormat();
        const duration = (await input.computeDuration()) || 0;
        const tracks = await input.getTracks();
        const videoTrack = await input.getPrimaryVideoTrack();
        const audioTrack = await input.getPrimaryAudioTrack();

        let videoInfo: MediaMetadata['video'] = null;
        if (videoTrack) {
          const codec = (await videoTrack.getCodec()) ?? 'desconocido';
          let fps: number | null = null;
          let isVariableFrameRate = false;
          let bitrate: number | null = null;

          // Real VFR vs CFR detection from packet timestamps (Section 11)
          try {
            const fpsMetrics = await videoTrack.computeFrameRateMetrics({ targetPacketCount: 256 });
            fps = Number.isFinite(fpsMetrics.bestGuessFrameRate)
              ? Math.round(fpsMetrics.bestGuessFrameRate * 1000) / 1000
              : null;
            isVariableFrameRate = !fpsMetrics.frameRateIsConstant;
          } catch {
            // Fallback to average packet rate
          }

          try {
            const metrics = await videoTrack.computePacketStats(120);
            if (!fps && Number.isFinite(metrics.averagePacketRate)) {
              fps = Math.round(metrics.averagePacketRate * 100) / 100;
            }
            bitrate = Number.isFinite(metrics.averageBitrate)
              ? Math.round(metrics.averageBitrate)
              : null;
          } catch {
            // Optional stats
          }

          try {
            const decoderCfg = await videoTrack.getDecoderConfig();
            const cs = decoderCfg?.colorSpace;
            const transfer = String(cs?.transfer ?? '').toLowerCase();
            const primaries = String(cs?.primaries ?? '').toLowerCase();
            const isHdr =
              transfer.includes('pq') ||
              transfer.includes('hlg') ||
              transfer.includes('2084') ||
              primaries.includes('2020');
            videoInfo = {
              codec,
              width: videoTrack.codedWidth,
              height: videoTrack.codedHeight,
              displayWidth: videoTrack.displayWidth,
              displayHeight: videoTrack.displayHeight,
              rotation: videoTrack.rotation,
              fps,
              isVariableFrameRate,
              bitrate,
              colorSpace: cs?.primaries ?? null,
              isHdr,
            };
          } catch {
            videoInfo = {
              codec,
              width: videoTrack.codedWidth,
              height: videoTrack.codedHeight,
              displayWidth: videoTrack.displayWidth,
              displayHeight: videoTrack.displayHeight,
              rotation: videoTrack.rotation,
              fps,
              isVariableFrameRate,
              bitrate,
              colorSpace: null,
              isHdr: false,
            };
          }
        }

        let audioInfo: MediaMetadata['audio'] = null;
        if (audioTrack) {
          const codec = (await audioTrack.getCodec()) ?? 'desconocido';
          let bitrate: number | null = null;
          try {
            const stats = await audioTrack.computePacketStats(120);
            bitrate = Number.isFinite(stats.averageBitrate)
              ? Math.round(stats.averageBitrate)
              : null;
          } catch {
            // ignore
          }
          audioInfo = {
            codec,
            sampleRate: audioTrack.sampleRate,
            channels: audioTrack.numberOfChannels,
            bitrate,
          };
        }

        const kind = videoTrack ? 'video' : 'audio';
        const thumbnailUrl =
          kind === 'video' ? await this.generateThumbnail(file, Math.min(1, duration * 0.15)) : null;

        return {
          id,
          name: file.name,
          kind,
          file,
          objectUrl,
          thumbnailUrl,
          addedAt: Date.now(),
          metadata: {
            container: format.name,
            duration,
            sizeBytes: file.size,
            mimeType: file.type || (kind === 'video' ? 'video/mp4' : 'audio/mpeg'),
            hasVideo: Boolean(videoTrack),
            hasAudio: Boolean(audioTrack),
            video: videoInfo,
            audio: audioInfo,
            trackCount: tracks.length,
          },
        };
      } finally {
        input.dispose();
      }
    } catch {
      return this.inspectWithHtmlFallback(file, id, objectUrl);
    }
  }

  /**
   * Generates a single video thumbnail at a specific timestamp using Mediabunny CanvasSink.
   */
  async generateThumbnail(
    file: File,
    timestampSec: number,
    maxWidth = 320,
  ): Promise<string | null> {
    try {
      const input = new Input({
        source: new BlobSource(file),
        formats: ALL_FORMATS,
      });
      try {
        const videoTrack = await input.getPrimaryVideoTrack();
        if (!videoTrack) {
          return null;
        }
        const canDecode = await videoTrack.canDecode();
        if (!canDecode) {
          return this.generateThumbnailHtmlFallback(file, timestampSec, maxWidth);
        }
        const sink = new CanvasSink(videoTrack, {
          width: maxWidth,
          fit: 'contain',
        });
        const wrapped = await sink.getCanvas(Math.max(0, timestampSec));
        if (!wrapped) {
          return null;
        }
        const canvas = wrapped.canvas;
        if (canvas instanceof HTMLCanvasElement) {
          return canvas.toDataURL('image/jpeg', 0.78);
        }
        if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
          const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.78 });
          return await this.blobToDataUrl(blob);
        }
        return null;
      } finally {
        input.dispose();
      }
    } catch {
      return this.generateThumbnailHtmlFallback(file, timestampSec, maxWidth);
    }
  }

  /**
   * RF-02.1: Trim video with profile-driven compatibility, Level 1-2 validation,
   * and bounded 1-shot recovery from stream-copy to safe WebCodecs transcode.
   */
  async trimVideo(
    asset: MediaAsset,
    params: TrimOperationParams,
    exportConfig: ExportConfiguration,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem> {
    if (params.mode === 'remove') {
      const clips: MergeClipItem[] = [];
      if (params.start > 0.1) {
        clips.push({ assetId: asset.id, startSec: 0, endSec: params.start });
      }
      if (asset.metadata.duration - params.end > 0.1) {
        clips.push({
          assetId: asset.id,
          startSec: params.end,
          endSec: asset.metadata.duration,
        });
      }
      if (clips.length === 0) {
        throw new Error('No puedes eliminar el vídeo completo; deja al menos un fragmento.');
      }
      if (clips.length === 1) {
        return this.trimVideo(
          asset,
          { ...params, mode: 'keep', start: clips[0].startSec, end: clips[0].endSec },
          exportConfig,
          onProgress,
          signal,
        );
      }
      return this.mergeVideos([asset], clips, exportConfig, onProgress, signal);
    }

    const startedAt = performance.now();
    const initialPlan = planExportStrategy({
      operation: 'trim',
      assets: [asset],
      config: { ...exportConfig, precision: params.precision },
      capabilities: this.capabilities.capabilities(),
    });

    try {
      const result = await this.executeTrimWithPlan(
        asset,
        params,
        exportConfig,
        initialPlan,
        onProgress,
        signal,
      );
      this.recordLog('trim', asset, initialPlan, result, false, performance.now() - startedAt);
      return result;
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }

      // Bounded 1-shot recovery: if stream-copy failed (e.g., Mediabunny #511 GOP/timestamp error),
      // retry once with safe WebCodecs transcode under compatibility profile (Section 19).
      if (initialPlan.strategy === 'stream-copy' && this.capabilities.capabilities().webCodecs) {
        onProgress?.({
          phase: 'recovering',
          determinate: false,
          ratio: 0.05,
          message: 'Ajustando compatibilidad del corte con WebCodecs…',
        });

        const fallbackPlan = planExportStrategy({
          operation: 'trim',
          assets: [asset],
          config: {
            ...exportConfig,
            profile: 'compatibility',
            precision: 'precise-reencode',
          },
          capabilities: this.capabilities.capabilities(),
        });

        const recovered = await this.executeTrimWithPlan(
          asset,
          { ...params, precision: 'precise-reencode' },
          { ...exportConfig, profile: 'compatibility', precision: 'precise-reencode' },
          fallbackPlan,
          onProgress,
          signal,
        );
        recovered.recoveredWithFallback = true;
        this.recordLog('trim', asset, fallbackPlan, recovered, true, performance.now() - startedAt);
        return recovered;
      }

      this.recordErrorLog('trim', asset, initialPlan, err, performance.now() - startedAt);
      throw err;
    }
  }

  private async executeTrimWithPlan(
    asset: MediaAsset,
    params: TrimOperationParams,
    exportConfig: ExportConfiguration,
    plan: ProcessingPlan,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem> {
    const input = new Input({ source: new BlobSource(asset.file), formats: ALL_FORMATS });
    const target = new BufferTarget();
    const outFormat = this.createOutputFormat(plan.outputFormat);
    const output = new Output({ format: outFormat, target });

    try {
      onProgress?.({
        phase: 'preparing',
        determinate: false,
        ratio: 0,
        message:
          plan.strategy === 'stream-copy'
            ? 'Preparando corte rápido sin recodificación…'
            : 'Preparando exportación compatible con WebCodecs…',
      });

      const isStreamCopy = plan.strategy === 'stream-copy';
      const bestVideoCodec = isStreamCopy ? undefined : await this.pickVideoCodec(outFormat);
      const bestAudioCodec =
        !asset.metadata.hasAudio || isStreamCopy ? undefined : await this.pickAudioCodec(outFormat);

      const videoOpts = this.buildVideoOptions(exportConfig, plan, bestVideoCodec);
      const conversionOpts: ConversionOptions = {
        input,
        output,
        trim: { start: params.start, end: params.end },
        copy: isStreamCopy ? { mode: 'preferred', boundaryPolicy: 'expand', shiftTolerance: 0 } : false,
        video: videoOpts,
        audio: !asset.metadata.hasAudio
          ? { discard: true }
          : isStreamCopy
            ? undefined
            : bestAudioCodec
              ? { codec: bestAudioCodec, sampleRate: 48000 }
              : { sampleRate: 48000 },
        showWarnings: false,
      };

      const conversion = await Conversion.init(conversionOpts);
      if (!conversion.isValid) {
        throw new Error(
          'No se pudo inicializar el corte con esta configuración en el dispositivo.',
        );
      }

      const abortHandler = () => {
        void conversion.cancel();
      };
      signal?.addEventListener('abort', abortHandler, { once: true });

      conversion.onProgress = (ratio) => {
        onProgress?.({
          phase: 'processing',
          determinate: true,
          ratio: ratio * 0.92,
          message: `Procesando corte (${Math.round(ratio * 100)} %)…`,
        });
      };

      await conversion.execute();
      signal?.removeEventListener('abort', abortHandler);

      if (signal?.aborted) {
        throw new DOMException('Operación cancelada.', 'AbortError');
      }

      const buffer = target.buffer;
      if (!buffer || buffer.byteLength === 0) {
        throw new Error('No se generó ningún archivo de salida válido.');
      }

      const blob = new Blob([buffer], { type: this.getMimeForFormat(plan.outputFormat) });
      const expectedDuration = Math.max(0.1, params.end - params.start);

      onProgress?.({
        phase: 'validating',
        determinate: true,
        ratio: 0.96,
        message: 'Verificando integridad del archivo…',
      });

      const validation = await this.validator.validateBlob(blob, {
        expectVideo: true,
        expectAudio: asset.metadata.hasAudio,
        expectedDurationSec: expectedDuration,
        durationToleranceSec: isStreamCopy ? Math.max(4, expectedDuration * 0.4) : Math.max(0.8, expectedDuration * 0.1),
      });

      if (validation.status === 'invalid') {
        throw new Error(
          `El archivo generado no superó la verificación de integridad: ${validation.errors[0] ?? 'estructura inválida'}.`,
        );
      }

      return {
        filename: `${exportConfig.filenameBase}.${plan.outputFormat}`,
        blob,
        sizeBytes: blob.size,
        durationSec: validation.detectedDurationSec ?? expectedDuration,
        format: plan.outputFormat,
        strategy: plan.strategy,
        validation,
      };
    } finally {
      input.dispose();
    }
  }

  /**
   * RF-02.2..RF-02.7: Splits a video into multiple segments sequentially.
   */
  async splitSegments(
    asset: MediaAsset,
    segments: MediaSegment[],
    precision: PrecisionMode,
    exportConfig: ExportConfiguration,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem[]> {
    const selected = segments.filter((s) => s.selected);
    if (selected.length === 0) {
      throw new Error('Selecciona al menos un fragmento para exportar.');
    }

    const results: ExportResultItem[] = [];
    for (let i = 0; i < selected.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('División cancelada por el usuario.', 'AbortError');
      }
      const seg = selected[i];
      const padIdx = String(i + 1).padStart(2, '0');
      const segConfig: ExportConfiguration = {
        ...exportConfig,
        precision,
        filenameBase: `${exportConfig.filenameBase}-parte-${padIdx}`,
      };

      const item = await this.trimVideo(
        asset,
        { mode: 'keep', start: seg.start, end: seg.end, precision },
        segConfig,
        (inner) => {
          const overall = (i + inner.ratio) / selected.length;
          onProgress?.({
            phase: inner.phase === 'recovering' ? 'recovering' : 'processing',
            determinate: true,
            ratio: overall,
            currentItemIndex: i + 1,
            totalItems: selected.length,
            message: `Exportando fragmento ${i + 1} de ${selected.length} (${Math.round(overall * 100)} %)…`,
          });
        },
        signal,
      );
      results.push(item);
    }

    return results;
  }

  /**
   * Memory-efficient incremental ZIP split: streams each validated segment straight into
   * ZipWriter (level 0) and releases its Blob reference before starting the next segment (Section 17).
   */
  async splitSegmentsToZip(
    asset: MediaAsset,
    segments: MediaSegment[],
    precision: PrecisionMode,
    exportConfig: ExportConfiguration,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem> {
    const selected = segments.filter((s) => s.selected);
    if (selected.length === 0) {
      throw new Error('Selecciona al menos un fragmento para exportar.');
    }

    const zipSession = this.fileSaver.createStreamingZip();
    let totalDuration = 0;
    let lastStrategy: ExportResultItem['strategy'] = 'webcodecs-transcode';

    try {
      for (let i = 0; i < selected.length; i++) {
        if (signal?.aborted) {
          throw new DOMException('División cancelada por el usuario.', 'AbortError');
        }
        const seg = selected[i];
        const padIdx = String(i + 1).padStart(2, '0');
        const segConfig: ExportConfiguration = {
          ...exportConfig,
          precision,
          filenameBase: `${exportConfig.filenameBase}-parte-${padIdx}`,
        };

        const item = await this.trimVideo(
          asset,
          { mode: 'keep', start: seg.start, end: seg.end, precision },
          segConfig,
          (inner) => {
            const overall = ((i + inner.ratio) / selected.length) * 0.95;
            onProgress?.({
              phase: inner.phase === 'recovering' ? 'recovering' : 'processing',
              determinate: true,
              ratio: overall,
              currentItemIndex: i + 1,
              totalItems: selected.length,
              message: `Fragmento ${i + 1} de ${selected.length} (${Math.round(overall * 100)} %)…`,
            });
          },
          signal,
        );

        await zipSession.addEntry(item.filename, item.blob);
        totalDuration += item.durationSec;
        lastStrategy = item.strategy;
      }

      onProgress?.({
        phase: 'packaging',
        determinate: true,
        ratio: 0.98,
        message: 'Finalizando archivo ZIP…',
      });

      const zipBlob = await zipSession.finalize();
      if (zipBlob.size === 0) {
        throw new Error('El archivo ZIP generado está vacío.');
      }

      return {
        filename: `${exportConfig.filenameBase}-fragmentos.zip`,
        blob: zipBlob,
        sizeBytes: zipBlob.size,
        durationSec: totalDuration,
        format: exportConfig.format,
        strategy: lastStrategy,
      };
    } catch (err) {
      await zipSession.abort();
      throw err;
    }
  }

  /**
   * RF-03: Adds/mixes music into a video.
   * Uses Mediabunny composable output + AudioBufferSource to preserve original video stream
   * without re-encoding whenever compatible (CA-05, CA-06, CA-07).
   */
  async addMusicToVideo(
    videoAsset: MediaAsset,
    audioAsset: MediaAsset,
    params: MusicOperationParams,
    exportConfig: ExportConfiguration,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem> {
    const startedAt = performance.now();
    const plan = planExportStrategy({
      operation: 'music',
      assets: [videoAsset, audioAsset],
      config: exportConfig,
      capabilities: this.capabilities.capabilities(),
      requiresAudioMix: true,
    });

    onProgress?.({
      phase: 'preparing',
      determinate: false,
      ratio: 0.05,
      message: 'Mezclando pista musical y volumen con Web Audio…',
    });

    if (signal?.aborted) {
      throw new DOMException('Operación cancelada.', 'AbortError');
    }

    const mixedAudioBuffer = await this.audioMixer.renderMusicMix(
      videoAsset.file,
      videoAsset.metadata.duration,
      audioAsset.file,
      params,
    );

    if (signal?.aborted) {
      throw new DOMException('Operación cancelada.', 'AbortError');
    }

    const input = new Input({ source: new BlobSource(videoAsset.file), formats: ALL_FORMATS });
    const target = new BufferTarget();
    const outFormat = this.createOutputFormat(plan.outputFormat);
    const output = new Output({ format: outFormat, target });

    try {
      const copyVideo = plan.videoAction === 'copy';
      const bestVideoCodec = copyVideo ? undefined : await this.pickVideoCodec(outFormat);
      const videoConversion = await Conversion.init({
        input,
        output,
        composable: true,
        copy: copyVideo ? {} : false,
        video: this.buildVideoOptions(exportConfig, plan, bestVideoCodec),
        audio: { discard: true },
        showWarnings: false,
      });

      if (!videoConversion.isValid) {
        throw new Error('No se pudo preparar la pista de vídeo para combinar con la música.');
      }

      const audioCodec =
        (await this.pickAudioCodec(outFormat)) ?? (plan.outputFormat === 'webm' ? 'opus' : 'aac');
      const audioSource = new AudioBufferSource({
        codec: audioCodec,
        bitrate: (exportConfig.audioBitrateKbps ?? 192) * 1000,
      });
      output.addAudioTrack(audioSource);

      const abortHandler = () => {
        void videoConversion.cancel();
      };
      signal?.addEventListener('abort', abortHandler, { once: true });

      videoConversion.onProgress = (ratio) => {
        onProgress?.({
          phase: 'processing',
          determinate: true,
          ratio: 0.15 + ratio * 0.75,
          message: copyVideo
            ? `Conservando vídeo original y sincronizando audio (${Math.round(ratio * 100)} %)…`
            : `Codificando vídeo con música (${Math.round(ratio * 100)} %)…`,
        });
      };

      await output.start();
      await Promise.all([
        videoConversion.execute(),
        (async () => {
          await audioSource.add(mixedAudioBuffer);
          audioSource.close();
        })(),
      ]);

      signal?.removeEventListener('abort', abortHandler);

      onProgress?.({
        phase: 'packaging',
        determinate: true,
        ratio: 0.92,
        message: 'Finalizando archivo multimedia…',
      });

      await output.finalize();

      const buffer = target.buffer;
      if (!buffer || buffer.byteLength === 0) {
        throw new Error('No se pudo generar el archivo con música.');
      }

      const blob = new Blob([buffer], { type: this.getMimeForFormat(plan.outputFormat) });

      onProgress?.({
        phase: 'validating',
        determinate: true,
        ratio: 0.96,
        message: 'Verificando integridad del archivo…',
      });

      const validation = await this.validator.validateBlob(blob, {
        expectVideo: true,
        expectAudio: true,
        expectedDurationSec: videoAsset.metadata.duration,
      });

      if (validation.status === 'invalid') {
        throw new Error(
          `El vídeo con música no superó la validación: ${validation.errors[0] ?? 'archivo inválido'}.`,
        );
      }

      const result: ExportResultItem = {
        filename: `${exportConfig.filenameBase}-musica.${plan.outputFormat}`,
        blob,
        sizeBytes: blob.size,
        durationSec: validation.detectedDurationSec ?? videoAsset.metadata.duration,
        format: plan.outputFormat,
        strategy: plan.strategy,
        validation,
      };
      this.recordLog('music', videoAsset, plan, result, false, performance.now() - startedAt);
      return result;
    } catch (err) {
      this.recordErrorLog('music', videoAsset, plan, err, performance.now() - startedAt);
      throw err;
    } finally {
      input.dispose();
    }
  }

  /**
   * RF-06: Audio utilities (mute video losslessly, adjust volume, or extract audio).
   */
  async editAudio(
    asset: MediaAsset,
    params: AudioEditParams,
    exportConfig: ExportConfiguration,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem> {
    if (params.action === 'mute') {
      const plan = planExportStrategy({
        operation: 'audio-edit',
        assets: [asset],
        config: exportConfig,
        capabilities: this.capabilities.capabilities(),
        requiresAudioMix: false,
      });

      const input = new Input({ source: new BlobSource(asset.file), formats: ALL_FORMATS });
      const target = new BufferTarget();
      const outFormat = this.createOutputFormat(plan.outputFormat);
      const output = new Output({ format: outFormat, target });

      try {
        const bestVideoCodec =
          plan.strategy === 'stream-copy' ? undefined : await this.pickVideoCodec(outFormat);
        const conversion = await Conversion.init({
          input,
          output,
          copy: plan.strategy === 'stream-copy' ? {} : false,
          video: this.buildVideoOptions(exportConfig, plan, bestVideoCodec),
          audio: { discard: true },
          showWarnings: false,
        });
        const abortHandler = () => void conversion.cancel();
        signal?.addEventListener('abort', abortHandler, { once: true });
        conversion.onProgress = (ratio) => {
          onProgress?.({
            phase: 'processing',
            determinate: true,
            ratio: ratio * 0.92,
            message: `Eliminando audio (${Math.round(ratio * 100)} %)…`,
          });
        };
        await conversion.execute();
        signal?.removeEventListener('abort', abortHandler);

        const blob = new Blob([target.buffer!], { type: this.getMimeForFormat(plan.outputFormat) });
        const validation = await this.validator.validateBlob(blob, {
          expectVideo: true,
          expectAudio: false,
          expectedDurationSec: asset.metadata.duration,
        });
        return {
          filename: `${exportConfig.filenameBase}-sin-audio.${plan.outputFormat}`,
          blob,
          sizeBytes: blob.size,
          durationSec: validation.detectedDurationSec ?? asset.metadata.duration,
          format: plan.outputFormat,
          strategy: plan.strategy,
          validation,
        };
      } finally {
        input.dispose();
      }
    }

    if (params.action === 'extract-audio') {
      const audioFormat: OutputContainerFormat = exportConfig.format === 'wav' ? 'wav' : 'm4a';
      const input = new Input({ source: new BlobSource(asset.file), formats: ALL_FORMATS });
      const target = new BufferTarget();
      const outFormat =
        audioFormat === 'wav'
          ? new WavOutputFormat()
          : new Mp4OutputFormat({ fastStart: 'in-memory' });
      const output = new Output({ format: outFormat, target });

      try {
        const bestAudioCodec =
          audioFormat === 'wav' ? undefined : await this.pickAudioCodec(outFormat);
        const conversion = await Conversion.init({
          input,
          output,
          video: { discard: true },
          audio: audioFormat === 'wav' ? {} : bestAudioCodec ? { codec: bestAudioCodec } : {},
          showWarnings: false,
        });
        const abortHandler = () => void conversion.cancel();
        signal?.addEventListener('abort', abortHandler, { once: true });
        conversion.onProgress = (ratio) => {
          onProgress?.({
            phase: 'processing',
            determinate: true,
            ratio: ratio * 0.92,
            message: `Extrayendo audio (${Math.round(ratio * 100)} %)…`,
          });
        };
        await conversion.execute();
        signal?.removeEventListener('abort', abortHandler);

        const blob = new Blob([target.buffer!], {
          type: audioFormat === 'wav' ? 'audio/wav' : 'audio/mp4',
        });
        const validation = await this.validator.validateBlob(blob, {
          expectVideo: false,
          expectAudio: true,
          expectedDurationSec: asset.metadata.duration,
        });
        return {
          filename: `${exportConfig.filenameBase}-audio.${audioFormat}`,
          blob,
          sizeBytes: blob.size,
          durationSec: validation.detectedDurationSec ?? asset.metadata.duration,
          format: audioFormat,
          strategy: 'webcodecs-transcode',
          validation,
        };
      } finally {
        input.dispose();
      }
    }

    // Volume adjustment preserving original video stream
    onProgress?.({
      phase: 'preparing',
      determinate: false,
      ratio: 0.1,
      message: 'Ajustando ganancia de audio…',
    });
    const adjustedAudio = await this.audioMixer.renderAdjustedVolume(asset.file, params.volume);
    const format: OutputContainerFormat = exportConfig.format === 'webm' ? 'webm' : 'mp4';
    const input = new Input({ source: new BlobSource(asset.file), formats: ALL_FORMATS });
    const target = new BufferTarget();
    const outFormat = this.createOutputFormat(format);
    const output = new Output({ format: outFormat, target });

    try {
      const videoConversion = await Conversion.init({
        input,
        output,
        composable: true,
        copy: {},
        audio: { discard: true },
        showWarnings: false,
      });
      const audioCodec =
        (await this.pickAudioCodec(outFormat)) ?? (format === 'webm' ? 'opus' : 'aac');
      const audioSource = new AudioBufferSource({
        codec: audioCodec,
        bitrate: 192_000,
      });
      output.addAudioTrack(audioSource);

      videoConversion.onProgress = (ratio) => {
        onProgress?.({
          phase: 'processing',
          determinate: true,
          ratio: 0.2 + ratio * 0.72,
          message: `Aplicando volumen (${Math.round(ratio * 100)} %)…`,
        });
      };

      await output.start();
      await Promise.all([
        videoConversion.execute(),
        (async () => {
          await audioSource.add(adjustedAudio);
          audioSource.close();
        })(),
      ]);
      await output.finalize();

      const blob = new Blob([target.buffer!], { type: this.getMimeForFormat(format) });
      const validation = await this.validator.validateBlob(blob, {
        expectVideo: true,
        expectAudio: true,
        expectedDurationSec: asset.metadata.duration,
      });
      return {
        filename: `${exportConfig.filenameBase}-volumen.${format}`,
        blob,
        sizeBytes: blob.size,
        durationSec: validation.detectedDurationSec ?? asset.metadata.duration,
        format,
        strategy: 'selective-reencode',
        validation,
      };
    } finally {
      input.dispose();
    }
  }

  /**
   * RF-04: Merges multiple video clips into a single valid MP4 or WebM file (CA-08).
   * Enforces 2s GOP keyframes, explicit keyframes at every clip boundary, and monotonic timestamps.
   */
  async mergeVideos(
    assets: MediaAsset[],
    clips: MergeClipItem[],
    exportConfig: ExportConfiguration,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem> {
    if (clips.length === 0) {
      throw new Error('Agrega al menos un vídeo para unir.');
    }

    const startedAt = performance.now();
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const resolvedClips = clips
      .map((c) => ({ clip: c, asset: assetMap.get(c.assetId) }))
      .filter((x): x is { clip: MergeClipItem; asset: MediaAsset } => Boolean(x.asset));

    if (resolvedClips.length === 0) {
      throw new Error('No se encontraron los archivos seleccionados para unir.');
    }

    const plan = planExportStrategy({
      operation: 'merge',
      assets: resolvedClips.map((r) => r.asset),
      config: exportConfig,
      capabilities: this.capabilities.capabilities(),
    });

    const firstVideo = resolvedClips[0].asset.metadata.video;
    const { width, height } = this.resolveTargetDimensions(
      firstVideo?.displayWidth ?? 1280,
      firstVideo?.displayHeight ?? 720,
      exportConfig.resolution,
    );

    const outFormatKey: OutputContainerFormat =
      plan.outputFormat === 'webm' ? 'webm' : 'mp4';
    const outFormat = this.createOutputFormat(outFormatKey);
    const target = new BufferTarget();
    const output = new Output({ format: outFormat, target });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto gráfico Canvas 2D.');
    }

    const bestVideoCodec =
      (await this.pickVideoCodec(outFormat)) ?? (outFormatKey === 'webm' ? 'vp9' : 'avc');
    const videoSource = new CanvasSource(canvas, {
      codec: bestVideoCodec,
      bitrate: getVideoBitrateForPreset(exportConfig.preset, height),
      keyFrameInterval: plan.keyFrameIntervalSec,
    });
    output.addVideoTrack(videoSource);

    onProgress?.({
      phase: 'preparing',
      determinate: false,
      ratio: 0.05,
      message: 'Preparando pistas de audio para la unión…',
    });

    const mergedAudio = await this.audioMixer.renderMergedAudio(
      resolvedClips.map(({ clip, asset }) => ({
        file: asset.file,
        startSec: clip.startSec,
        endSec: clip.endSec,
      })),
    );

    let audioSource: AudioBufferSource | null = null;
    if (mergedAudio) {
      const bestAudioCodec =
        (await this.pickAudioCodec(outFormat)) ?? (outFormatKey === 'webm' ? 'opus' : 'aac');
      audioSource = new AudioBufferSource({
        codec: bestAudioCodec,
        bitrate: 192_000,
      });
      output.addAudioTrack(audioSource);
    }

    await output.start();

    const totalDuration = resolvedClips.reduce(
      (sum, { clip }) => sum + Math.max(0, clip.endSec - clip.startSec),
      0,
    );
    let timelineOffset = 0;
    let lastEmittedTs = -1;

    try {
      for (let i = 0; i < resolvedClips.length; i++) {
        if (signal?.aborted) {
          throw new DOMException('Unión cancelada por el usuario.', 'AbortError');
        }
        const { clip, asset } = resolvedClips[i];
        const clipDuration = Math.max(0.05, clip.endSec - clip.startSec);
        const input = new Input({ source: new BlobSource(asset.file), formats: ALL_FORMATS });

        try {
          const videoTrack = await input.getPrimaryVideoTrack();
          if (!videoTrack) {
            timelineOffset += clipDuration;
            continue;
          }
          const sink = new VideoSampleSink(videoTrack);
          let isFirstFrameOfClip = true;

          for await (const sample of sink.samples(clip.startSec, clip.endSec)) {
            if (signal?.aborted) {
              sample.close();
              throw new DOMException('Unión cancelada por el usuario.', 'AbortError');
            }
            const relativeTs = Math.max(0, sample.timestamp - clip.startSec);
            let outTs = timelineOffset + relativeTs;
            if (outTs <= lastEmittedTs) {
              outTs = lastEmittedTs + 1 / 120;
            }
            const dur = Math.max(1 / 120, sample.duration || 1 / 30);

            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, width, height);
            const scale = Math.min(width / sample.displayWidth, height / sample.displayHeight);
            const drawW = sample.displayWidth * scale;
            const drawH = sample.displayHeight * scale;
            const dx = (width - drawW) / 2;
            const dy = (height - drawH) / 2;
            sample.draw(ctx, dx, dy, drawW, drawH);
            sample.close();

            await videoSource.add(outTs, dur, isFirstFrameOfClip ? { keyFrame: true } : undefined);
            lastEmittedTs = outTs;
            isFirstFrameOfClip = false;

            const ratio = Math.min(0.9, 0.1 + (outTs / Math.max(0.1, totalDuration)) * 0.8);
            onProgress?.({
              phase: 'processing',
              determinate: true,
              ratio,
              currentItemIndex: i + 1,
              totalItems: resolvedClips.length,
              message: `Uniendo clip ${i + 1} de ${resolvedClips.length} (${Math.round(ratio * 100)} %)…`,
            });
          }
        } finally {
          input.dispose();
        }

        timelineOffset += clipDuration;
      }

      videoSource.close();

      if (audioSource && mergedAudio) {
        await audioSource.add(mergedAudio);
        audioSource.close();
      }

      onProgress?.({
        phase: 'packaging',
        determinate: true,
        ratio: 0.93,
        message: 'Finalizando vídeo unido…',
      });

      await output.finalize();

      const blob = new Blob([target.buffer!], { type: this.getMimeForFormat(outFormatKey) });

      onProgress?.({
        phase: 'validating',
        determinate: true,
        ratio: 0.97,
        message: 'Verificando integridad del vídeo unido…',
      });

      const validation = await this.validator.validateBlob(blob, {
        expectVideo: true,
        expectAudio: Boolean(mergedAudio),
        expectedDurationSec: totalDuration,
      });

      if (validation.status === 'invalid') {
        throw new Error(
          `El vídeo unido no superó la verificación: ${validation.errors[0] ?? 'estructura inválida'}.`,
        );
      }

      const result: ExportResultItem = {
        filename: `${exportConfig.filenameBase}-unido.${outFormatKey}`,
        blob,
        sizeBytes: blob.size,
        durationSec: validation.detectedDurationSec ?? totalDuration,
        format: outFormatKey,
        strategy: 'webcodecs-transcode',
        validation,
      };
      this.recordLog('merge', resolvedClips[0].asset, plan, result, false, performance.now() - startedAt);
      return result;
    } catch (err) {
      this.recordErrorLog('merge', resolvedClips[0].asset, plan, err, performance.now() - startedAt);
      throw err;
    }
  }

  /**
   * RF-05: Adapts aspect ratio and framing with 2s GOP keyframes and post-export validation.
   */
  async resizeVideo(
    asset: MediaAsset,
    params: ResizeOperationParams,
    exportConfig: ExportConfiguration,
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<ExportResultItem> {
    const startedAt = performance.now();
    const plan = planExportStrategy({
      operation: 'resize',
      assets: [asset],
      config: exportConfig,
      capabilities: this.capabilities.capabilities(),
      requiresVisualTransform: true,
    });

    const srcW = asset.metadata.video?.displayWidth ?? 1280;
    const srcH = asset.metadata.video?.displayHeight ?? 720;
    const { width, height } = this.computeAspectDimensions(srcW, srcH, params.aspectRatio);

    const outFormatKey: OutputContainerFormat = plan.outputFormat === 'webm' ? 'webm' : 'mp4';
    const outFormat = this.createOutputFormat(outFormatKey);
    const input = new Input({ source: new BlobSource(asset.file), formats: ALL_FORMATS });
    const target = new BufferTarget();
    const output = new Output({ format: outFormat, target });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      input.dispose();
      throw new Error('No se pudo inicializar el lienzo de composición.');
    }

    try {
      const bestVideoCodec =
        (await this.pickVideoCodec(outFormat)) ?? (outFormatKey === 'webm' ? 'vp9' : 'avc');
      const conversion = await Conversion.init({
        input,
        output,
        copy: false,
        video: {
          codec: bestVideoCodec,
          bitrate: getVideoBitrateForPreset(exportConfig.preset, Math.max(width, height)),
          keyFrameInterval: plan.keyFrameIntervalSec,
          frameRate: plan.targetFps,
          processedWidth: width,
          processedHeight: height,
          process: (sample) => {
            ctx.save();
            ctx.filter = 'none';

            if (params.framing === 'solid-bg' || params.framing === 'fit') {
              ctx.fillStyle = params.framing === 'solid-bg' ? params.backgroundColor : '#000000';
              ctx.fillRect(0, 0, width, height);
            } else if (params.framing === 'blur-bg') {
              const bgScale =
                Math.max(width / sample.displayWidth, height / sample.displayHeight) * 1.08;
              const bgW = sample.displayWidth * bgScale;
              const bgH = sample.displayHeight * bgScale;
              ctx.filter = 'blur(26px) brightness(0.65)';
              sample.draw(ctx, (width - bgW) / 2, (height - bgH) / 2, bgW, bgH);
              ctx.filter = 'none';
            }

            const baseScale =
              params.framing === 'fill'
                ? Math.max(width / sample.displayWidth, height / sample.displayHeight)
                : Math.min(width / sample.displayWidth, height / sample.displayHeight);
            const finalScale = baseScale * Math.max(0.25, params.scale);
            const drawW = sample.displayWidth * finalScale;
            const drawH = sample.displayHeight * finalScale;
            const dx = (width - drawW) / 2 + params.offsetX * (width * 0.35);
            const dy = (height - drawH) / 2 + params.offsetY * (height * 0.35);

            sample.draw(ctx, dx, dy, drawW, drawH);
            ctx.restore();
            return canvas;
          },
        },
        audio: asset.metadata.hasAudio ? {} : { discard: true },
        showWarnings: false,
      });

      const abortHandler = () => void conversion.cancel();
      signal?.addEventListener('abort', abortHandler, { once: true });

      conversion.onProgress = (ratio) => {
        onProgress?.({
          phase: 'processing',
          determinate: true,
          ratio: ratio * 0.92,
          message: `Adaptando formato ${params.aspectRatio} (${Math.round(ratio * 100)} %)…`,
        });
      };

      await conversion.execute();
      signal?.removeEventListener('abort', abortHandler);

      const blob = new Blob([target.buffer!], { type: this.getMimeForFormat(outFormatKey) });

      onProgress?.({
        phase: 'validating',
        determinate: true,
        ratio: 0.96,
        message: 'Verificando integridad del archivo…',
      });

      const validation = await this.validator.validateBlob(blob, {
        expectVideo: true,
        expectAudio: asset.metadata.hasAudio,
        expectedDurationSec: asset.metadata.duration,
      });

      if (validation.status === 'invalid') {
        throw new Error(
          `El archivo adaptado no superó la validación: ${validation.errors[0] ?? 'estructura inválida'}.`,
        );
      }

      const result: ExportResultItem = {
        filename: `${exportConfig.filenameBase}-${params.aspectRatio.replace(':', 'x')}.${outFormatKey}`,
        blob,
        sizeBytes: blob.size,
        durationSec: validation.detectedDurationSec ?? asset.metadata.duration,
        format: outFormatKey,
        strategy: 'webcodecs-transcode',
        validation,
      };
      this.recordLog('resize', asset, plan, result, false, performance.now() - startedAt);
      return result;
    } catch (err) {
      this.recordErrorLog('resize', asset, plan, err, performance.now() - startedAt);
      throw err;
    } finally {
      input.dispose();
    }
  }

  private createOutputFormat(format: OutputContainerFormat): OutputFormat {
    switch (format) {
      case 'webm':
        return new WebMOutputFormat();
      case 'wav':
        return new WavOutputFormat();
      case 'm4a':
      case 'mp4':
      default:
        // Conventional MP4 with moov box at start (never fragmented for NLE compatibility)
        return new Mp4OutputFormat({ fastStart: 'in-memory' });
    }
  }

  private async pickVideoCodec(format: OutputFormat): Promise<VideoCodec | undefined> {
    try {
      const codec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs());
      return codec ?? undefined;
    } catch {
      return undefined;
    }
  }

  private async pickAudioCodec(format: OutputFormat): Promise<AudioCodec | undefined> {
    try {
      const codec = await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs());
      return codec ?? undefined;
    } catch {
      return undefined;
    }
  }

  private getMimeForFormat(format: OutputContainerFormat): string {
    switch (format) {
      case 'webm':
        return 'video/webm';
      case 'wav':
        return 'audio/wav';
      case 'm4a':
        return 'audio/mp4';
      case 'mp4':
      default:
        return 'video/mp4';
    }
  }

  private buildVideoOptions(
    config: ExportConfiguration,
    plan: ProcessingPlan,
    codec?: VideoCodec,
  ) {
    if (plan.videoAction === 'copy') {
      return undefined;
    }
    const targetHeight = this.resolutionToHeight(config.resolution);
    const quality = this.presetToQuality(config.preset);
    return {
      codec: codec ?? (plan.outputFormat === 'webm' ? ('vp9' as const) : ('avc' as const)),
      height: targetHeight,
      frameRate: plan.targetFps,
      keyFrameInterval: plan.keyFrameIntervalSec,
      bitrate: quality,
    };
  }

  private presetToQuality(preset: ExportQualityPreset): Quality {
    switch (preset) {
      case 'preserve':
        return QUALITY_VERY_HIGH;
      case 'high':
        return QUALITY_HIGH;
      case 'balanced':
        return QUALITY_MEDIUM;
      case 'light':
        return QUALITY_LOW;
    }
  }

  private resolutionToHeight(res: ExportConfiguration['resolution']): number | undefined {
    switch (res) {
      case '720p':
        return 720;
      case '1080p':
        return 1080;
      case '1440p':
        return 1440;
      case '4k':
        return 2160;
      default:
        return undefined;
    }
  }

  private resolveTargetDimensions(
    srcW: number,
    srcH: number,
    res: ExportConfiguration['resolution'],
  ): { width: number; height: number } {
    const targetH = this.resolutionToHeight(res);
    if (!targetH) {
      return { width: this.even(srcW), height: this.even(srcH) };
    }
    const ratio = srcW / Math.max(1, srcH);
    return { width: this.even(Math.round(targetH * ratio)), height: this.even(targetH) };
  }

  computeAspectDimensions(
    srcW: number,
    srcH: number,
    preset: AspectRatioPreset,
  ): { width: number; height: number } {
    switch (preset) {
      case '9:16':
        return { width: 1080, height: 1920 };
      case '16:9':
        return { width: 1920, height: 1080 };
      case '1:1':
        return { width: 1080, height: 1080 };
      case '4:5':
        return { width: 1080, height: 1350 };
      case 'original':
      default:
        return { width: this.even(srcW), height: this.even(srcH) };
    }
  }

  private even(n: number): number {
    const rounded = Math.max(2, Math.round(n));
    return rounded % 2 === 0 ? rounded : rounded + 1;
  }

  private recordLog(
    operation: string,
    asset: MediaAsset,
    plan: ProcessingPlan,
    result: ExportResultItem,
    recovered: boolean,
    durationMs: number,
  ): void {
    const v = asset.metadata.video;
    this.exportLog.record({
      operation,
      engine: 'mediabunny@1.66.5',
      profile: plan.profile,
      strategy: result.strategy,
      outputFormat: result.format,
      inputSummary: {
        container: asset.metadata.container,
        durationSec: Math.round(asset.metadata.duration * 100) / 100,
        resolution: v ? `${v.displayWidth}x${v.displayHeight}` : 'audio-only',
        fps: v?.fps ?? null,
        isVfr: Boolean(v?.isVariableFrameRate),
        isHdr: Boolean(v?.isHdr),
        videoCodec: v?.codec ?? null,
        audioCodec: asset.metadata.audio?.codec ?? null,
      },
      recoveredWithFallback: recovered,
      validationStatus: result.validation?.status ?? 'not-run',
      durationMs: Math.round(durationMs),
      outputBytes: result.sizeBytes,
      warnings: [...plan.warnings, ...(result.validation?.warnings ?? [])],
    });
  }

  private recordErrorLog(
    operation: string,
    asset: MediaAsset,
    plan: ProcessingPlan,
    err: unknown,
    durationMs: number,
  ): void {
    const v = asset.metadata.video;
    this.exportLog.record({
      operation,
      engine: 'mediabunny@1.66.5',
      profile: plan.profile,
      strategy: plan.strategy,
      outputFormat: plan.outputFormat,
      inputSummary: {
        container: asset.metadata.container,
        durationSec: Math.round(asset.metadata.duration * 100) / 100,
        resolution: v ? `${v.displayWidth}x${v.displayHeight}` : 'audio-only',
        fps: v?.fps ?? null,
        isVfr: Boolean(v?.isVariableFrameRate),
        isHdr: Boolean(v?.isHdr),
        videoCodec: v?.codec ?? null,
        audioCodec: asset.metadata.audio?.codec ?? null,
      },
      recoveredWithFallback: false,
      validationStatus: 'invalid',
      durationMs: Math.round(durationMs),
      outputBytes: 0,
      warnings: plan.warnings,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
  }

  private async inspectWithHtmlFallback(
    file: File,
    id: string,
    objectUrl: string,
  ): Promise<MediaAsset> {
    const isAudio =
      file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(file.name);

    return new Promise((resolve, reject) => {
      const el = document.createElement(isAudio ? 'audio' : 'video');
      el.preload = 'metadata';
      el.src = objectUrl;

      el.onloadedmetadata = async () => {
        const duration = Number.isFinite(el.duration) ? el.duration : 0;
        if (isAudio) {
          resolve({
            id,
            name: file.name,
            kind: 'audio',
            file,
            objectUrl,
            thumbnailUrl: null,
            addedAt: Date.now(),
            metadata: {
              container: file.name.split('.').pop()?.toUpperCase() ?? 'AUDIO',
              duration,
              sizeBytes: file.size,
              mimeType: file.type || 'audio/mpeg',
              hasVideo: false,
              hasAudio: true,
              video: null,
              audio: { codec: 'desconocido', sampleRate: 48000, channels: 2, bitrate: null },
              trackCount: 1,
            },
          });
        } else {
          const v = el as HTMLVideoElement;
          const thumb = await this.generateThumbnailHtmlFallback(
            file,
            Math.min(1, duration * 0.15),
            320,
          );
          resolve({
            id,
            name: file.name,
            kind: 'video',
            file,
            objectUrl,
            thumbnailUrl: thumb,
            addedAt: Date.now(),
            metadata: {
              container: file.name.split('.').pop()?.toUpperCase() ?? 'VIDEO',
              duration,
              sizeBytes: file.size,
              mimeType: file.type || 'video/mp4',
              hasVideo: true,
              hasAudio: true,
              video: {
                codec: 'desconocido',
                width: v.videoWidth || 1280,
                height: v.videoHeight || 720,
                displayWidth: v.videoWidth || 1280,
                displayHeight: v.videoHeight || 720,
                rotation: 0,
                fps: null,
                isVariableFrameRate: false,
                bitrate: null,
                colorSpace: null,
                isHdr: false,
              },
              audio: { codec: 'desconocido', sampleRate: 48000, channels: 2, bitrate: null },
              trackCount: 2,
            },
          });
        }
      };

      el.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(
          new Error(
            `El archivo "${file.name}" no es compatible o está dañado para este navegador.`,
          ),
        );
      };
    });
  }

  private async generateThumbnailHtmlFallback(
    file: File,
    timestampSec: number,
    maxWidth: number,
  ): Promise<string | null> {
    const url = URL.createObjectURL(file);
    try {
      return await new Promise<string | null>((resolve) => {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.src = url;

        const timeout = setTimeout(() => resolve(null), 4000);
        video.onloadeddata = () => {
          video.currentTime = Math.min(timestampSec, Math.max(0, (video.duration || 1) - 0.1));
        };
        video.onseeked = () => {
          clearTimeout(timeout);
          try {
            const scale = Math.min(1, maxWidth / Math.max(1, video.videoWidth));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(video.videoWidth * scale));
            c.height = Math.max(1, Math.round(video.videoHeight * scale));
            const ctx = c.getContext('2d');
            ctx?.drawImage(video, 0, 0, c.width, c.height);
            resolve(c.toDataURL('image/jpeg', 0.78));
          } catch {
            resolve(null);
          }
        };
        video.onerror = () => {
          clearTimeout(timeout);
          resolve(null);
        };
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
}
