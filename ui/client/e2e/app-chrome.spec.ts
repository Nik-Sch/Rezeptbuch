import { test, expect } from './test';
import { AUTH_FILE } from './fixtures';

test.use({ storageState: AUTH_FILE });

test.describe('app chrome', () => {
  test('colour-scheme control switches dark and light', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light');

    await page.locator('.settings .color-scheme-control label', { hasText: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');

    await page.locator('.settings .color-scheme-control label', { hasText: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light');
  });

  test('language switch updates the persisted language', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();

    await page.locator('.settings .language-select').click();
    await page.getByRole('menuitem', { name: 'Deutsch' }).click();

    await expect.poll(() => page.evaluate(() => localStorage.getItem('i18nextLng'))).toBe('de');
  });

  // The light recipe list is already captured by recipe-list.spec; here we only
  // snapshot the dark theme to avoid a duplicate light-mode baseline.
  test('visual: recipe list (dark theme)', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();

    await page.locator('.settings .color-scheme-control label', { hasText: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
    await expect(page).toHaveScreenshot('recipe-list-dark.png', {
      mask: [page.locator('.recipe-date')],
    });
  });
});
