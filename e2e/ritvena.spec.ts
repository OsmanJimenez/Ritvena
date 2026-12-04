import { expect, test } from '@playwright/test';

test.describe('Ritvena responsive & local-first flows', () => {
  test('renders home screen cleanly with zero horizontal overflow', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Simplifica la edición/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test('navigates across all Phase 1 tools without errors', async ({ page }) => {
    const routes = [
      { path: '/#/trim', heading: 'Cortar vídeo' },
      { path: '/#/split', heading: 'Dividir automáticamente' },
      { path: '/#/music', heading: 'Agregar música' },
      { path: '/#/merge', heading: 'Unir vídeos' },
      { path: '/#/audio', heading: 'Editar audio' },
      { path: '/#/resize', heading: 'Adaptar formato y encuadre' },
    ];

    for (const r of routes) {
      await page.goto(r.path);
      await expect(page.getByRole('heading', { name: r.heading })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
  });

  test('shows mobile bottom navigation bar on small viewports', async ({ page, isMobile }) => {
    await page.goto('/');
    const mobileNav = page.locator('.rv-mobile-nav');
    if (isMobile) {
      await expect(mobileNav).toBeVisible();
    } else {
      await expect(mobileNav).toBeHidden();
    }
  });
});
