import { Injectable, signal } from '@angular/core';
import { getEncodableAudioCodecs, getEncodableVideoCodecs } from 'mediabunny';
import { DeviceCapabilities, OutputContainerFormat } from '../../domain/media/media.models';

@Injectable({ providedIn: 'root' })
export class CapabilitiesService {
  readonly capabilities = signal<DeviceCapabilities>({
    webCodecs: typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined',
    webAudio: typeof AudioContext !== 'undefined' || typeof OfflineAudioContext !== 'undefined',
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    opfs: typeof navigator !== 'undefined' && 'storage' in navigator && 'getDirectory' in navigator.storage,
    fileSystemAccess: typeof window !== 'undefined' && 'showSaveFilePicker' in window,
    hardwareConcurrency: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2,
    supportedVideoEncoders: [],
    supportedAudioEncoders: [],
    supportedFormats: ['mp4', 'webm', 'wav'],
    maxRecommendedResolution: '1080p',
    isMobileViewport: typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  });

  readonly initialized = signal(false);

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => {
        this.capabilities.update((c) => ({
          ...c,
          isMobileViewport: window.innerWidth < 768,
        }));
      });
    }
    void this.detect();
  }

  async detect(): Promise<DeviceCapabilities> {
    const webCodecs =
      typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined';

    let videoCodecs: string[] = [];
    let audioCodecs: string[] = [];

    if (webCodecs) {
      try {
        videoCodecs = await getEncodableVideoCodecs();
      } catch {
        videoCodecs = [];
      }
      try {
        audioCodecs = await getEncodableAudioCodecs();
      } catch {
        audioCodecs = [];
      }
    }

    const supportedFormats: OutputContainerFormat[] = [];
    if (videoCodecs.some((c) => c === 'avc' || c === 'hevc' || c === 'av1' || c === 'vp9')) {
      supportedFormats.push('mp4');
    }
    if (videoCodecs.some((c) => c === 'vp9' || c === 'vp8' || c === 'av1')) {
      supportedFormats.push('webm');
    }
    if (audioCodecs.includes('aac')) {
      supportedFormats.push('m4a');
    }
    supportedFormats.push('wav');

    // If WebCodecs encoders aren't detected, keep MP4 listed for lossless stream copy
    if (!supportedFormats.includes('mp4')) {
      supportedFormats.unshift('mp4');
    }

    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
    const isMobile = typeof window !== 'undefined' ? window.innerWidth < 768 : false;
    const maxRecommendedResolution: DeviceCapabilities['maxRecommendedResolution'] =
      isMobile || cores <= 4 ? '1080p' : '4k';

    const detected: DeviceCapabilities = {
      webCodecs,
      webAudio: typeof AudioContext !== 'undefined' || typeof OfflineAudioContext !== 'undefined',
      offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      opfs:
        typeof navigator !== 'undefined' &&
        'storage' in navigator &&
        typeof navigator.storage.getDirectory === 'function',
      fileSystemAccess: typeof window !== 'undefined' && 'showSaveFilePicker' in window,
      hardwareConcurrency: cores,
      supportedVideoEncoders: videoCodecs,
      supportedAudioEncoders: audioCodecs,
      supportedFormats,
      maxRecommendedResolution,
      isMobileViewport: isMobile,
    };

    this.capabilities.set(detected);
    this.initialized.set(true);
    return detected;
  }

  getAvailableResolutions(): Array<{ value: 'original' | '720p' | '1080p' | '1440p' | '4k'; label: string }> {
    const cap = this.capabilities();
    const list: Array<{ value: 'original' | '720p' | '1080p' | '1440p' | '4k'; label: string }> = [
      { value: 'original', label: 'Original' },
      { value: '720p', label: '720p HD' },
      { value: '1080p', label: '1080p Full HD' },
    ];
    if (cap.maxRecommendedResolution === '1440p' || cap.maxRecommendedResolution === '4k') {
      list.push({ value: '1440p', label: '1440p QHD' });
    }
    if (cap.maxRecommendedResolution === '4k') {
      list.push({ value: '4k', label: '4K UHD' });
    }
    return list;
  }
}
