import { Injectable } from '@angular/core';
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { ExportResultItem, ProcessingProgress } from '../../domain/media/media.models';

@Injectable({ providedIn: 'root' })
export class FileSaverService {
  private readonly activeDownloadUrls = new Set<string>();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        for (const url of this.activeDownloadUrls) {
          URL.revokeObjectURL(url);
        }
        this.activeDownloadUrls.clear();
      });
    }
  }

  /**
   * Saves a Blob to the user's device.
   * On mobile browsers (Android Chrome / iOS Safari), avoids revoking the blob URL too early
   * (revoking after 5s causes "Network error" in Android Download Manager).
   */
  async saveBlob(blob: Blob, filename: string): Promise<void> {
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;

    const w = window as unknown as {
      showSaveFilePicker?: (opts: {
        suggestedName: string;
        types?: Array<{ description: string; accept: Record<string, string[]> }>;
      }) => Promise<{
        createWritable: () => Promise<{
          write: (data: Blob) => Promise<void>;
          close: () => Promise<void>;
        }>;
      }>;
    };

    // Only use File System Access API on desktop where it's stable
    if (!isCoarsePointer && typeof w.showSaveFilePicker === 'function') {
      try {
        const ext = filename.includes('.') ? `.${filename.split('.').pop()}` : '.mp4';
        const mime = blob.type || 'application/octet-stream';
        const handle = await w.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'Archivo multimedia Ritvena', accept: { [mime]: [ext] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') {
          return;
        }
        // Fall back to standard blob download
      }
    }

    const url = URL.createObjectURL(blob);
    this.activeDownloadUrls.add(url);

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    // Keep URL alive for 5 minutes so slow mobile download managers never hit NetworkError
    setTimeout(() => {
      if (this.activeDownloadUrls.has(url)) {
        URL.revokeObjectURL(url);
        this.activeDownloadUrls.delete(url);
      }
    }, 300_000);
  }

  /**
   * Optional native share sheet on mobile devices (saves directly to Photos/Files on iOS & Android).
   */
  canShareFile(blob: Blob, filename: string): boolean {
    if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') {
      return false;
    }
    try {
      const file = new File([blob], filename, { type: blob.type || 'video/mp4' });
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }

  async shareBlob(blob: Blob, filename: string): Promise<boolean> {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return false;
    }
    try {
      const file = new File([blob], filename, { type: blob.type || 'video/mp4' });
      await navigator.share({ files: [file], title: filename });
      return true;
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        return true;
      }
      return false;
    }
  }

  /**
   * Packages multiple exported media blobs into a level-0 (uncompressed store) ZIP
   * using @zip.js/zip.js streams to avoid wasting CPU/memory recompressing video/audio (CA-09).
   */
  async packageAsZip(
    items: ExportResultItem[],
    onProgress?: (progress: ProcessingProgress) => void,
    signal?: AbortSignal,
  ): Promise<Blob> {
    const zipWriter = new ZipWriter(new BlobWriter('application/zip'), {
      bufferedWrite: false,
    });

    for (let i = 0; i < items.length; i++) {
      if (signal?.aborted) {
        await zipWriter.close().catch(() => undefined);
        throw new DOMException('Empaquetado ZIP cancelado.', 'AbortError');
      }

      const item = items[i];
      onProgress?.({
        phase: 'packaging',
        determinate: true,
        ratio: i / items.length,
        currentItemIndex: i + 1,
        totalItems: items.length,
        message: `Empaquetando en ZIP (${i + 1}/${items.length}): ${item.filename}`,
      });

      await zipWriter.add(item.filename, new BlobReader(item.blob), {
        level: 0, // Store without recompression
      });
    }

    onProgress?.({
      phase: 'packaging',
      determinate: true,
      ratio: 1,
      message: 'Finalizando archivo ZIP…',
    });

    return zipWriter.close();
  }
}
