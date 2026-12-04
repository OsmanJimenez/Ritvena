export type MediaKind = 'video' | 'audio';

export interface VideoTrackInfo {
  codec: string;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
  rotation: number;
  fps: number | null;
  isVariableFrameRate: boolean;
  bitrate: number | null;
  colorSpace: string | null;
  isHdr: boolean;
}

export interface AudioTrackInfo {
  codec: string;
  sampleRate: number;
  channels: number;
  bitrate: number | null;
}

export interface MediaMetadata {
  container: string;
  duration: number;
  sizeBytes: number;
  mimeType: string;
  hasVideo: boolean;
  hasAudio: boolean;
  video: VideoTrackInfo | null;
  audio: AudioTrackInfo | null;
  trackCount: number;
}

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  file: File;
  objectUrl: string;
  metadata: MediaMetadata;
  thumbnailUrl: string | null;
  addedAt: number;
}

export interface TimeRange {
  start: number;
  end: number;
}

export interface MediaSegment {
  id: string;
  index: number;
  start: number;
  end: number;
  duration: number;
  label: string;
  selected: boolean;
  thumbnailUrl: string | null;
}

/**
 * Centralized export compatibility profiles (Section 12):
 * - 'compatibility': Conventional MP4 + H.264/AVC + CFR + 2s GOP + no edit-list pre-roll (for CapCut & NLEs)
 * - 'preserve': Stream copy / selective re-encode preserving original codec, FPS, and HDR when safe
 * - 'high-quality': High-bitrate WebCodecs transcode preserving resolution & FPS
 */
export type CompatibilityProfile = 'compatibility' | 'preserve' | 'high-quality';

export type ExportQualityPreset = 'preserve' | 'high' | 'balanced' | 'light';

export type OutputContainerFormat = 'mp4' | 'webm' | 'm4a' | 'wav';

export type PrecisionMode = 'fast-keyframe' | 'precise-reencode';

export interface ExportConfiguration {
  profile: CompatibilityProfile;
  preset: ExportQualityPreset;
  format: OutputContainerFormat;
  precision: PrecisionMode;
  resolution: 'original' | '720p' | '1080p' | '1440p' | '4k';
  fps: 'original' | 24 | 25 | 30 | 50 | 60;
  videoBitrateMbps?: number;
  audioBitrateKbps?: number;
  filenameBase: string;
}

export type ExportStrategy =
  | 'stream-copy'
  | 'selective-reencode'
  | 'webcodecs-transcode';

export interface ProcessingPlan {
  profile: CompatibilityProfile;
  strategy: ExportStrategy;
  videoAction: 'copy' | 'reencode' | 'discard';
  audioAction: 'copy' | 'reencode' | 'mix-and-encode' | 'discard';
  outputFormat: OutputContainerFormat;
  isLosslessVideo: boolean;
  keyFrameIntervalSec: number;
  targetFps?: number;
  forceCfr: boolean;
  avoidEditLists: boolean;
  notes: string[];
  warnings: string[];
}

export type ValidationStatus =
  | 'valid'
  | 'valid-with-warnings'
  | 'invalid'
  | 'incomplete';

export interface ValidationCheckItem {
  level: 1 | 2 | 3;
  name: string;
  passed: boolean;
  detail: string;
}

export interface ValidationReport {
  status: ValidationStatus;
  checkedAt: number;
  sizeBytes: number;
  detectedContainer: string | null;
  detectedDurationSec: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  startsWithKeyframe: boolean | null;
  checks: ValidationCheckItem[];
  warnings: string[];
  errors: string[];
}

export interface ProcessingProgress {
  phase:
    | 'preparing'
    | 'processing'
    | 'validating'
    | 'recovering'
    | 'packaging'
    | 'done'
    | 'cancelled'
    | 'error';
  determinate: boolean;
  ratio: number; // 0..1
  currentItemIndex?: number;
  totalItems?: number;
  message: string;
}

export interface DeviceCapabilities {
  webCodecs: boolean;
  webAudio: boolean;
  offscreenCanvas: boolean;
  opfs: boolean;
  fileSystemAccess: boolean;
  hardwareConcurrency: number;
  supportedVideoEncoders: string[];
  supportedAudioEncoders: string[];
  supportedFormats: OutputContainerFormat[];
  maxRecommendedResolution: '720p' | '1080p' | '1440p' | '4k';
  isMobileViewport: boolean;
}

export interface ExportResultItem {
  filename: string;
  blob: Blob;
  sizeBytes: number;
  durationSec: number;
  format: OutputContainerFormat;
  strategy: ExportStrategy;
  validation?: ValidationReport;
  recoveredWithFallback?: boolean;
}
