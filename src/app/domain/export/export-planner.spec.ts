import { describe, expect, it } from 'vitest';
import { DeviceCapabilities, ExportConfiguration, MediaAsset } from '../media/media.models';
import { checkMergeCompatibility, planExportStrategy } from './export-planner';

const mockCaps: DeviceCapabilities = {
  webCodecs: true,
  webAudio: true,
  offscreenCanvas: true,
  opfs: true,
  fileSystemAccess: true,
  hardwareConcurrency: 8,
  supportedVideoEncoders: ['avc', 'vp9'],
  supportedAudioEncoders: ['aac', 'opus'],
  supportedFormats: ['mp4', 'webm', 'm4a', 'wav'],
  maxRecommendedResolution: '4k',
  isMobileViewport: false,
};

function makeAsset(overrides: Partial<MediaAsset['metadata']['video']> = {}): MediaAsset {
  return {
    id: 'a1',
    name: 'clip.mp4',
    kind: 'video',
    file: new File([''], 'clip.mp4', { type: 'video/mp4' }),
    objectUrl: 'blob:test',
    thumbnailUrl: null,
    addedAt: 0,
    metadata: {
      container: 'MP4',
      duration: 60,
      sizeBytes: 10_000_000,
      mimeType: 'video/mp4',
      hasVideo: true,
      hasAudio: true,
      video: {
        codec: 'avc',
        width: 1920,
        height: 1080,
        displayWidth: 1920,
        displayHeight: 1080,
        rotation: 0,
        fps: 30,
        isVariableFrameRate: false,
        bitrate: 5_000_000,
        colorSpace: 'bt709',
        isHdr: false,
        ...overrides,
      },
      audio: {
        codec: 'aac',
        sampleRate: 48000,
        channels: 2,
        bitrate: 192_000,
      },
      trackCount: 2,
    },
  };
}

const preserveConfig: ExportConfiguration = {
  profile: 'preserve',
  preset: 'preserve',
  format: 'mp4',
  precision: 'fast-keyframe',
  resolution: 'original',
  fps: 'original',
  filenameBase: 'out',
};

const compatConfig: ExportConfiguration = {
  profile: 'compatibility',
  preset: 'high',
  format: 'mp4',
  precision: 'precise-reencode',
  resolution: 'original',
  fps: 'original',
  filenameBase: 'out',
};

describe('export planner & compatibility profiles', () => {
  it('chooses stream-copy for fast-keyframe trim under preserve profile', () => {
    const plan = planExportStrategy({
      operation: 'trim',
      assets: [makeAsset()],
      config: preserveConfig,
      capabilities: mockCaps,
    });
    expect(plan.strategy).toBe('stream-copy');
    expect(plan.isLosslessVideo).toBe(true);
    expect(plan.avoidEditLists).toBe(false);
  });

  it('avoids edit lists and sets 2s GOP keyframes under compatibility profile (CapCut)', () => {
    const plan = planExportStrategy({
      operation: 'trim',
      assets: [makeAsset({ isVariableFrameRate: true, fps: 29.97 })],
      config: compatConfig,
      capabilities: mockCaps,
    });
    expect(plan.strategy).toBe('webcodecs-transcode');
    expect(plan.avoidEditLists).toBe(true);
    expect(plan.keyFrameIntervalSec).toBe(2);
    expect(plan.forceCfr).toBe(true);
    // Preserves fractional NTSC 30000/1001 instead of rounding blindly to 30
    expect(plan.targetFps).toBeCloseTo(30000 / 1001, 4);
  });

  it('CA-07: chooses selective-reencode (copy video) when adding music to compatible CFR MP4', () => {
    const plan = planExportStrategy({
      operation: 'music',
      assets: [makeAsset()],
      config: compatConfig,
      capabilities: mockCaps,
      requiresAudioMix: true,
    });
    expect(plan.strategy).toBe('selective-reencode');
    expect(plan.videoAction).toBe('copy');
    expect(plan.audioAction).toBe('mix-and-encode');
  });

  it('CA-14: emits explicit warning for HDR input', () => {
    const plan = planExportStrategy({
      operation: 'trim',
      assets: [makeAsset({ isHdr: true })],
      config: compatConfig,
      capabilities: mockCaps,
    });
    expect(plan.warnings.some((w) => w.includes('HDR'))).toBe(true);
  });

  it('detects resolution/codec mismatches when merging', () => {
    const a = makeAsset({ displayWidth: 1920, displayHeight: 1080, codec: 'avc' });
    const b = makeAsset({ displayWidth: 1280, displayHeight: 720, codec: 'vp9' });
    const compat = checkMergeCompatibility([a, b]);
    expect(compat.compatible).toBe(false);
    expect(compat.reasons.length).toBeGreaterThanOrEqual(2);
  });
});
