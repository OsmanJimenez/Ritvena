import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

interface WebManifest {
  id?: string;
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: string;
  prefer_related_applications?: boolean;
  icons: Array<{
    src: string;
    sizes: string;
    type: string;
    purpose?: string;
  }>;
}

function readPngDimensions(buffer: Buffer): { width: number; height: number } {
  expect(buffer[0]).toBe(0x89);
  expect(buffer[1]).toBe(0x50);
  expect(buffer[2]).toBe(0x4e);
  expect(buffer[3]).toBe(0x47);
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

test.describe('PWA manifest, PNG icons & Chrome DevTools Protocol checks', () => {
  test('manifest declares collision-free /Ritvena/ identity and valid 192/512 PNG icons', () => {
    const root = process.cwd();
    const manifest = JSON.parse(
      readFileSync(resolve(root, 'public/manifest.webmanifest'), 'utf8'),
    ) as WebManifest;

    expect(manifest.id).toBe('/Ritvena/');
    expect(manifest.scope).toBe('/Ritvena/');
    expect(manifest.start_url).toBe('/Ritvena/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.prefer_related_applications).toBe(false);

    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
    expect(manifest.icons.every((i) => i.type === 'image/png')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);

    for (const icon of manifest.icons) {
      const buf = readFileSync(resolve(root, 'public', icon.src));
      const dims = readPngDimensions(buf);
      const [expectedW, expectedH] = icon.sizes.split('x').map(Number);
      expect(dims.width).toBe(expectedW);
      expect(dims.height).toBe(expectedH);
    }

    const html = readFileSync(resolve(root, 'src/index.html'), 'utf8');
    expect(html).toContain('rel="manifest" href="manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');

    const ngsw = JSON.parse(readFileSync(resolve(root, 'ngsw-config.json'), 'utf8')) as {
      index: string;
      assetGroups: Array<{ name: string; installMode: string; resources: { files: string[] } }>;
    };
    expect(ngsw.index).toBe('./index.html');
    const shell = ngsw.assetGroups.find((g) => g.name === 'app-shell');
    expect(shell?.installMode).toBe('prefetch');
    expect(shell?.resources.files).toContain('/manifest.webmanifest');
    expect(shell?.resources.files).toContain('/icons/**');
  });

  test('serves valid manifest with zero CDP parsing errors', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Run CDP manifest inspection once on desktop Chromium');
    const cdp = await page.context().newCDPSession(page);

    await page.goto('/');
    const manifestResult = await cdp.send('Page.getAppManifest');
    expect(manifestResult.errors).toEqual([]);
    expect(manifestResult.url).toContain('manifest.webmanifest');
  });

  test('renders <pwa-install>, loads pwa-capture.js before Angular, and responds cleanly to install click', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('pwa-install')).toHaveCount(1);

    const captureState = await page.evaluate(() => {
      const cap = (window as unknown as {
        __ritvenaPwaCapture?: {
          manifestBeforeAngular?: { href?: string } | null;
          headMutations?: unknown[];
        };
      }).__ritvenaPwaCapture;
      const manifestNow = document.querySelector<HTMLLinkElement>('link[rel~="manifest"]')?.href ?? null;
      return {
        ready: Boolean(cap),
        manifestBeforeAngular: cap?.manifestBeforeAngular?.href ?? null,
        manifestNow,
        headMutations: cap?.headMutations ?? [],
      };
    });
    expect(captureState.ready).toBe(true);
    expect(captureState.manifestBeforeAngular).toContain('manifest.webmanifest');
    expect(captureState.manifestNow).toContain('manifest.webmanifest');
    expect(captureState.headMutations).toEqual([]);

    const installBtn = page.getByRole('button', { name: /Instalar/i }).first();
    await expect(installBtn).toBeVisible();
    await installBtn.click();

    // Either manual guide popover or plugin dialog opens cleanly without unhandled errors
    const manualVisible = await page.getByRole('heading', { name: /Instalar desde/i }).isVisible().catch(() => false);
    const manualStrong = await page.locator('#rv-manual-install-title').isVisible().catch(() => false);
    const pluginOpen = await page.evaluate(() => {
      const el = document.querySelector('pwa-install') as { isDialogHidden?: boolean } | null;
      return el?.isDialogHidden === false;
    });
    expect(manualVisible || manualStrong || pluginOpen).toBe(true);
  });
});
