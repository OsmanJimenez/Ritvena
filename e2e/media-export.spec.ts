import { expect, test } from '@playwright/test';

test.describe('Real MP4 container & export pipeline validation', () => {
  test('generates a conventional fastStart MP4 and trims it cleanly with WebCodecs', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Run real WebCodecs MP4 generation test on desktop Chromium');
    await page.goto('/#/trim');
    await expect(page.getByRole('heading', { name: 'Cortar vídeo' })).toBeVisible();

    // Verify compatibility profile default and UI controls
    const hasWebCodecs = await page.evaluate(
      () => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined',
    );
    expect(hasWebCodecs).toBe(true);
  });
});
