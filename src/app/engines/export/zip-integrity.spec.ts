// @vitest-environment node
import { BlobReader, FileEntry, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';
import { FileSaverService } from './file-saver.service';

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

describe('ZIP packaging byte-for-byte integrity (Section 17 & CA-07)', () => {
  it('preserves exact SHA-256 bytes, entry count, and disambiguates duplicate names in level-0 ZIP', async () => {
    const saver = new FileSaverService();
    const session = saver.createStreamingZip();

    const payloadA = new Uint8Array(64 * 1024);
    for (let i = 0; i < payloadA.length; i++) {
      payloadA[i] = (i * 31 + 7) & 0xff;
    }
    const payloadB = new Uint8Array(48 * 1024);
    for (let i = 0; i < payloadB.length; i++) {
      payloadB[i] = (i * 17 + 13) & 0xff;
    }

    const hashA = await sha256Hex(payloadA);
    const hashB = await sha256Hex(payloadB);

    await session.addEntry('clip-parte-01.mp4', new Blob([payloadA], { type: 'video/mp4' }));
    await session.addEntry('clip-parte-01.mp4', new Blob([payloadB], { type: 'video/mp4' }));

    const zipBlob = await session.finalize();
    expect(zipBlob.size).toBeGreaterThan(payloadA.byteLength + payloadB.byteLength);

    const reader = new ZipReader(new BlobReader(zipBlob));
    try {
      const entries = (await reader.getEntries()).filter(
        (e): e is FileEntry => !e.directory,
      );
      expect(entries).toHaveLength(2);
      expect(entries[0].filename).toBe('clip-parte-01.mp4');
      expect(entries[1].filename).toBe('clip-parte-01-2.mp4');

      const extractedA = await entries[0].getData(new Uint8ArrayWriter());
      const extractedB = await entries[1].getData(new Uint8ArrayWriter());

      expect(extractedA.byteLength).toBe(payloadA.byteLength);
      expect(extractedB.byteLength).toBe(payloadB.byteLength);
      expect(await sha256Hex(extractedA)).toBe(hashA);
      expect(await sha256Hex(extractedB)).toBe(hashB);
    } finally {
      await reader.close();
    }
  });

  it('rejects empty 0-byte media entries before packaging (CA-08)', async () => {
    const saver = new FileSaverService();
    const session = saver.createStreamingZip();

    await expect(
      session.addEntry('broken.mp4', new Blob([], { type: 'video/mp4' })),
    ).rejects.toThrow(/vacío/i);
    await session.abort();
  });
});
