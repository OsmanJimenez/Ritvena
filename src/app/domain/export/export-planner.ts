import {
  DeviceCapabilities,
  ExportConfiguration,
  MediaAsset,
  OutputContainerFormat,
  ProcessingPlan,
} from '../media/media.models';
import { OperationType } from '../operations/operation.models';

export interface PlanExportInput {
  operation: OperationType;
  assets: MediaAsset[];
  config: ExportConfiguration;
  capabilities: DeviceCapabilities;
  requiresVisualTransform?: boolean;
  requiresAudioMix?: boolean;
}

/**
 * Selects the optimal export strategy based on the active CompatibilityProfile,
 * real input metadata (codec, VFR/CFR, HDR, rotation), operation type, and device capabilities.
 * Never promises lossless stream copy when re-encoding is technically required.
 */
export function planExportStrategy(input: PlanExportInput): ProcessingPlan {
  const { operation, assets, config, capabilities } = input;
  const notes: string[] = [];
  const warnings: string[] = [];
  const primary = assets[0];
  const primaryVideo = primary?.metadata.video ?? null;
  const profile = config.profile ?? 'compatibility';

  const outputFormat: OutputContainerFormat = capabilities.supportedFormats.includes(config.format)
    ? config.format
    : capabilities.supportedFormats[0] ?? 'mp4';

  if (outputFormat !== config.format) {
    warnings.push(
      `El formato ${config.format.toUpperCase()} no es compatible en este dispositivo; se usará ${outputFormat.toUpperCase()}.`,
    );
  }

  // Flag HDR / VFR / rotation explicitly (CA-14)
  if (primaryVideo?.isHdr) {
    warnings.push(
      profile === 'preserve'
        ? 'Vídeo HDR detectado: se intentará conservar los paquetes originales sin recodificar.'
        : 'Vídeo HDR detectado: la recodificación en navegador puede convertir el rango dinámico a SDR.',
    );
  }

  const isInputVfr = Boolean(primaryVideo?.isVariableFrameRate);
  const resolvedFps = resolveTargetFps(config.fps, primaryVideo?.fps ?? null, profile === 'compatibility' && isInputVfr);

  // Audio-only extraction
  if (operation === 'audio-edit' && (outputFormat === 'm4a' || outputFormat === 'wav')) {
    notes.push('Se procesará únicamente la pista de audio.');
    return {
      profile,
      strategy: 'webcodecs-transcode',
      videoAction: 'discard',
      audioAction: 'reencode',
      outputFormat,
      isLosslessVideo: false,
      keyFrameIntervalSec: 2,
      forceCfr: false,
      avoidEditLists: true,
      notes,
      warnings,
    };
  }

  // Visual transforms (resize / aspect / blur bg) always require video re-encoding
  if (operation === 'resize' || input.requiresVisualTransform) {
    notes.push('La adaptación de encuadre recodifica el vídeo con keyframes cada 2 s para edición fluida.');
    return {
      profile,
      strategy: 'webcodecs-transcode',
      videoAction: 'reencode',
      audioAction: primary?.metadata.hasAudio ? 'copy' : 'discard',
      outputFormat,
      isLosslessVideo: false,
      keyFrameIntervalSec: 2,
      targetFps: resolvedFps,
      forceCfr: profile === 'compatibility' && isInputVfr,
      avoidEditLists: true,
      notes,
      warnings,
    };
  }

  // Profile B: Máxima compatibilidad (CapCut, Instagram Edits, NLEs)
  // Avoids MP4 edit-list (elst) pre-roll offsets, normalizes VFR -> CFR, uses 2s GOP keyframes
  if (profile === 'compatibility' && (operation === 'trim' || operation === 'split')) {
    if (isInputVfr) {
      notes.push(
        `FPS variable detectado: se normalizará a ${resolvedFps ?? 30} FPS constantes (CFR) con keyframes cada 2 s para evitar congelamientos en editores como CapCut.`,
      );
    } else {
      notes.push(
        'Perfil Máxima compatibilidad: MP4 convencional sin edit lists de recorte y keyframes cada 2 s para edición fluida en CapCut y otros editores.',
      );
    }
    return {
      profile,
      strategy: 'webcodecs-transcode',
      videoAction: 'reencode',
      audioAction: primary?.metadata.hasAudio ? 'reencode' : 'discard',
      outputFormat: capabilities.supportedFormats.includes('mp4') ? 'mp4' : outputFormat,
      isLosslessVideo: false,
      keyFrameIntervalSec: 2,
      targetFps: resolvedFps,
      forceCfr: isInputVfr,
      avoidEditLists: true,
      notes,
      warnings,
    };
  }

  // Adding/mixing music: preserve original video stream whenever container & profile allow it (CA-07)
  if (operation === 'music') {
    const canCopyVideo =
      profile !== 'high-quality' &&
      config.resolution === 'original' &&
      config.fps === 'original' &&
      !(profile === 'compatibility' && isInputVfr) &&
      isVideoCodecCompatibleWithContainer(primaryVideo?.codec ?? '', outputFormat);

    if (canCopyVideo) {
      notes.push(
        'La pista de vídeo original se conservará intacta sin recodificación; solo se mezclará y codificará el audio.',
      );
      return {
        profile,
        strategy: 'selective-reencode',
        videoAction: 'copy',
        audioAction: 'mix-and-encode',
        outputFormat,
        isLosslessVideo: true,
        keyFrameIntervalSec: 2,
        forceCfr: false,
        avoidEditLists: false,
        notes,
        warnings,
      };
    }

    notes.push('Se recodificará vídeo y audio con keyframes cada 2 s según el perfil seleccionado.');
    return {
      profile,
      strategy: 'webcodecs-transcode',
      videoAction: 'reencode',
      audioAction: 'mix-and-encode',
      outputFormat,
      isLosslessVideo: false,
      keyFrameIntervalSec: 2,
      targetFps: resolvedFps,
      forceCfr: profile === 'compatibility' && isInputVfr,
      avoidEditLists: true,
      notes,
      warnings,
    };
  }

  // Mute audio: can stream-copy video directly!
  if (operation === 'audio-edit' && !input.requiresAudioMix) {
    const canCopyVideo =
      profile !== 'high-quality' &&
      isVideoCodecCompatibleWithContainer(primaryVideo?.codec ?? '', outputFormat);

    if (canCopyVideo) {
      notes.push('Se conservará el vídeo original sin recodificar y se eliminará la pista de audio.');
      return {
        profile,
        strategy: 'stream-copy',
        videoAction: 'copy',
        audioAction: 'discard',
        outputFormat,
        isLosslessVideo: true,
        keyFrameIntervalSec: 2,
        forceCfr: false,
        avoidEditLists: false,
        notes,
        warnings,
      };
    }
  }

  // Trim or Split under 'preserve' or 'high-quality'
  if (operation === 'trim' || operation === 'split') {
    const canStreamCopy =
      profile === 'preserve' &&
      config.precision === 'fast-keyframe' &&
      config.resolution === 'original' &&
      config.fps === 'original' &&
      isVideoCodecCompatibleWithContainer(primaryVideo?.codec ?? '', outputFormat);

    if (canStreamCopy) {
      notes.push(
        'Perfil Conservar original (corte rápido sin recodificar): preserva calidad original. Nota: algunos editores externos como CapCut pueden comportarse mejor usando el perfil «Máxima compatibilidad».',
      );
      return {
        profile,
        strategy: 'stream-copy',
        videoAction: 'copy',
        audioAction: primary?.metadata.hasAudio ? 'copy' : 'discard',
        outputFormat,
        isLosslessVideo: true,
        keyFrameIntervalSec: 2,
        forceCfr: false,
        avoidEditLists: false,
        notes,
        warnings,
      };
    }

    notes.push(
      'Corte preciso con recodificación WebCodecs y keyframes cada 2 s: respeta el tiempo exacto solicitado.',
    );
    return {
      profile,
      strategy: 'webcodecs-transcode',
      videoAction: 'reencode',
      audioAction: primary?.metadata.hasAudio ? 'reencode' : 'discard',
      outputFormat,
      isLosslessVideo: false,
      keyFrameIntervalSec: 2,
      targetFps: resolvedFps,
      forceCfr: isInputVfr,
      avoidEditLists: true,
      notes,
      warnings,
    };
  }

  // Merge: check compatibility across all clips
  if (operation === 'merge') {
    const compatibility = checkMergeCompatibility(assets);
    if (!compatibility.compatible) {
      warnings.push(...compatibility.reasons);
    }
    notes.push(
      'Se homogeneizarán resolución, códec, timestamps y audio con keyframes cada 2 s para reproducción y edición fluida.',
    );
    return {
      profile,
      strategy: 'webcodecs-transcode',
      videoAction: 'reencode',
      audioAction: assets.some((a) => a.metadata.hasAudio) ? 'reencode' : 'discard',
      outputFormat,
      isLosslessVideo: false,
      keyFrameIntervalSec: 2,
      targetFps: resolvedFps,
      forceCfr: profile === 'compatibility',
      avoidEditLists: true,
      notes,
      warnings,
    };
  }

  return {
    profile,
    strategy: 'webcodecs-transcode',
    videoAction: 'reencode',
    audioAction: primary?.metadata.hasAudio ? 'reencode' : 'discard',
    outputFormat,
    isLosslessVideo: false,
    keyFrameIntervalSec: 2,
    targetFps: resolvedFps,
    forceCfr: profile === 'compatibility' && isInputVfr,
    avoidEditLists: true,
    notes,
    warnings,
  };
}

function resolveTargetFps(
  requested: ExportConfiguration['fps'],
  sourceFps: number | null,
  forceCfrFromSource: boolean,
): number | undefined {
  if (requested !== 'original') {
    return requested;
  }
  if (forceCfrFromSource && sourceFps && Number.isFinite(sourceFps) && sourceFps >= 10) {
    // Preserve fractional NTSC frame rates (23.976, 29.97, 59.94) rather than blindly rounding!
    if (Math.abs(sourceFps - 24000 / 1001) < 0.08) return 24000 / 1001;
    if (Math.abs(sourceFps - 30000 / 1001) < 0.08) return 30000 / 1001;
    if (Math.abs(sourceFps - 60000 / 1001) < 0.12) return 60000 / 1001;
    return Math.round(sourceFps);
  }
  return undefined;
}

export function isVideoCodecCompatibleWithContainer(
  codec: string,
  container: OutputContainerFormat,
): boolean {
  const c = codec.toLowerCase();
  if (!c) {
    return false;
  }
  if (container === 'mp4') {
    return c.includes('avc') || c.includes('h264') || c.includes('hevc') || c.includes('h265') || c.includes('av1') || c.includes('vp9');
  }
  if (container === 'webm') {
    return c.includes('vp8') || c.includes('vp9') || c.includes('av1');
  }
  return false;
}

export function checkMergeCompatibility(assets: MediaAsset[]): {
  compatible: boolean;
  reasons: string[];
} {
  if (assets.length < 2) {
    return { compatible: true, reasons: [] };
  }
  const reasons: string[] = [];
  const first = assets[0];
  const firstV = first.metadata.video;
  const firstA = first.metadata.audio;

  for (let i = 1; i < assets.length; i++) {
    const cur = assets[i];
    const v = cur.metadata.video;
    const a = cur.metadata.audio;

    if (firstV && v) {
      if (firstV.codec !== v.codec) {
        reasons.push(`Códecs de vídeo distintos (${firstV.codec} vs ${v.codec}).`);
      }
      if (firstV.displayWidth !== v.displayWidth || firstV.displayHeight !== v.displayHeight) {
        reasons.push(
          `Resoluciones distintas (${firstV.displayWidth}×${firstV.displayHeight} vs ${v.displayWidth}×${v.displayHeight}).`,
        );
      }
    }

    if (first.metadata.hasAudio !== cur.metadata.hasAudio) {
      reasons.push('Algunos clips tienen audio y otros son mudos.');
    } else if (firstA && a && (firstA.sampleRate !== a.sampleRate || firstA.channels !== a.channels)) {
      reasons.push(
        `Configuración de audio distinta (${firstA.sampleRate} Hz/${firstA.channels}ch vs ${a.sampleRate} Hz/${a.channels}ch).`,
      );
    }
  }

  return {
    compatible: reasons.length === 0,
    reasons: Array.from(new Set(reasons)),
  };
}

export function getVideoBitrateForPreset(
  preset: ExportConfiguration['preset'],
  targetHeight: number,
): number {
  const scale = targetHeight >= 2160 ? 3.5 : targetHeight >= 1440 ? 2.0 : targetHeight >= 1080 ? 1.0 : 0.55;
  switch (preset) {
    case 'preserve':
    case 'high':
      return Math.round(8_000_000 * scale);
    case 'balanced':
      return Math.round(4_500_000 * scale);
    case 'light':
      return Math.round(2_000_000 * scale);
  }
}
