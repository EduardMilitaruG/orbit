// Phone-sized screens: the sidebar becomes a drawer and nothing overflows.
import { test, expect } from '@playwright/test';

test('the menu opens the sidebar drawer and a bot can be opened from it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('aside')).not.toBeInViewport();
  await page.locator('#menuBtn').click();
  await expect(page.locator('aside')).toBeInViewport();
  await page.locator('#list .row').filter({ hasText: 'Assistant' }).first().click();
  await expect(page.locator('.head .title')).toHaveText('Assistant');
  await expect(page.locator('aside')).not.toBeInViewport();
});

test('no horizontal overflow on Today', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.today h1')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
