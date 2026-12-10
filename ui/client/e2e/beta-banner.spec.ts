import { test, expect } from './test';
import { AUTH_FILE } from './fixtures';

test.use({ storageState: AUTH_FILE });

test('beta banner links to the beta and stays dismissed', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('betaBannerDismissed'));
  await page.reload();

  const banner = page.locator('.beta-banner');
  await expect(banner).toBeVisible();
  const { protocol, host } = new URL(page.url());
  await expect(banner.locator('a')).toHaveAttribute('href', `${protocol}//beta.${host}`);

  await banner.getByRole('button', { name: /dismiss|ausblenden/i }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
  await expect(banner).toHaveCount(0);
});
