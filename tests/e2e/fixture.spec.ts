import { expect, test } from '@playwright/test';

test('fixture exposes deterministic browser defects', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#duplicate')).toHaveCount(2);
  await expect(page.locator('img')).toHaveAttribute('src', '/missing.png');
  await expect
    .poll(() => errors.some((message) => message.includes('fixture rejection')))
    .toBe(true);
});
