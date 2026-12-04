import { Injectable } from '@angular/core';
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { ExportResultItem, ProcessingProgress } from '../../domain/media/media.models';

@Injectable({ providedIn: 'root' })
export class FileSaverService {
  /**
   * Saves a Blob directly to the user's device using File System Access API when available,
   * falling back to an automatic anchor download in unsupported browsers (including mobile).
   */
  async saveBlob(blob: Blob, filename: string): Promise<void> {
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

    if (typeof w.showSaveFilePicker === 'function') {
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
        // Fallback to standard download
      }
    }

    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 5000);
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
