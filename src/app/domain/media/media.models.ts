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

export type ExportQualityPreset = 'preserve' | 'high' | 'balanced' | 'light';

export type OutputContainerFormat = 'mp4' | 'webm' | 'm4a' | 'wav';

export type PrecisionMode = 'fast-keyframe' | 'precise-reencode';

export interface ExportConfiguration {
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
  strategy: ExportStrategy;
  videoAction: 'copy' | 'reencode' | 'discard';
  audioAction: 'copy' | 'reencode' | 'mix-and-encode' | 'discard';
  outputFormat: OutputContainerFormat;
  isLosslessVideo: boolean;
  notes: string[];
  warnings: string[];
}

export interface ProcessingProgress {
  phase: 'preparing' | 'processing' | 'packaging' | 'done' | 'cancelled' | 'error';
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
}
