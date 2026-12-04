import { Injectable, computed, signal } from '@angular/core';
import {
  ExportConfiguration,
  MediaAsset,
  ProcessingProgress,
} from '../../domain/media/media.models';

@Injectable({ providedIn: 'root' })
export class WorkspaceStateService {
  readonly videoAssets = signal<MediaAsset[]>([]);
  readonly audioAssets = signal<MediaAsset[]>([]);
  readonly activeVideoId = signal<string | null>(null);
  readonly activeAudioId = signal<string | null>(null);

  readonly exportConfig = signal<ExportConfiguration>({
    profile: 'compatibility',
    preset: 'high',
    format: 'mp4',
    precision: 'precise-reencode',
    resolution: 'original',
    fps: 'original',
    filenameBase: 'ritvena-export',
  });

  readonly progress = signal<ProcessingProgress | null>(null);
  readonly isProcessing = computed(() => {
    const p = this.progress();
    return (
      p !== null &&
      (p.phase === 'preparing' ||
        p.phase === 'processing' ||
        p.phase === 'validating' ||
        p.phase === 'recovering' ||
        p.phase === 'packaging')
    );
  });

  readonly activeVideo = computed<MediaAsset | null>(() => {
    const id = this.activeVideoId();
    const list = this.videoAssets();
    if (!list.length) {
      return null;
    }
    return list.find((a) => a.id === id) ?? list[0];
  });

  readonly activeAudio = computed<MediaAsset | null>(() => {
    const id = this.activeAudioId();
    const list = this.audioAssets();
    if (!list.length) {
      return null;
    }
    return list.find((a) => a.id === id) ?? list[0];
  });

  addAsset(asset: MediaAsset): void {
    if (asset.kind === 'video') {
      this.videoAssets.update((list) => [...list, asset]);
      if (!this.activeVideoId()) {
        this.activeVideoId.set(asset.id);
      }
      const cleanName = asset.name.replace(/\.[^.]+$/, '');
      this.exportConfig.update((c) => ({ ...c, filenameBase: `${cleanName}-ritvena` }));
    } else {
      this.audioAssets.update((list) => [...list, asset]);
      this.activeAudioId.set(asset.id);
    }
  }

  replaceActiveVideo(asset: MediaAsset): void {
    const current = this.activeVideo();
    if (current) {
      this.revokeAsset(current);
      this.videoAssets.update((list) => list.map((a) => (a.id === current.id ? asset : a)));
    } else {
      this.videoAssets.update((list) => [...list, asset]);
    }
    this.activeVideoId.set(asset.id);
    const cleanName = asset.name.replace(/\.[^.]+$/, '');
    this.exportConfig.update((c) => ({ ...c, filenameBase: `${cleanName}-ritvena` }));
  }

  /**
   * CA-12: Allows chaining a processed result (Blob -> File -> MediaAsset) directly into another tool
   * without forcing the user to download and re-import manually.
   */
  setActiveVideoFromProcessed(asset: MediaAsset): void {
    this.videoAssets.update((list) => [asset, ...list]);
    this.activeVideoId.set(asset.id);
  }

  removeAsset(id: string, kind: 'video' | 'audio'): void {
    if (kind === 'video') {
      const target = this.videoAssets().find((a) => a.id === id);
      if (target) {
        this.revokeAsset(target);
      }
      this.videoAssets.update((list) => list.filter((a) => a.id !== id));
      if (this.activeVideoId() === id) {
        const remaining = this.videoAssets();
        this.activeVideoId.set(remaining[0]?.id ?? null);
      }
    } else {
      const target = this.audioAssets().find((a) => a.id === id);
      if (target) {
        this.revokeAsset(target);
      }
      this.audioAssets.update((list) => list.filter((a) => a.id !== id));
      if (this.activeAudioId() === id) {
        const remaining = this.audioAssets();
        this.activeAudioId.set(remaining[0]?.id ?? null);
      }
    }
  }

  reorderVideos(fromIndex: number, toIndex: number): void {
    this.videoAssets.update((list) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= list.length ||
        toIndex >= list.length ||
        fromIndex === toIndex
      ) {
        return list;
      }
      const next = [...list];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }

  updateExportConfig(patch: Partial<ExportConfiguration>): void {
    this.exportConfig.update((c) => ({ ...c, ...patch }));
  }

  setProgress(progress: ProcessingProgress | null): void {
    this.progress.set(progress);
  }

  clearAll(): void {
    for (const a of [...this.videoAssets(), ...this.audioAssets()]) {
      this.revokeAsset(a);
    }
    this.videoAssets.set([]);
    this.audioAssets.set([]);
    this.activeVideoId.set(null);
    this.activeAudioId.set(null);
  }

  private revokeAsset(asset: MediaAsset): void {
    try {
      if (asset.objectUrl.startsWith('blob:')) {
        URL.revokeObjectURL(asset.objectUrl);
      }
    } catch {
      // ignore
    }
  }
}
