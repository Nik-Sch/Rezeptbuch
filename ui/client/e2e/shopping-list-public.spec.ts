import { test, expect } from './test';
import { SEED_LIST_KEY, SEED_LIST_NAME } from './fixtures';

// Public shared route — no authentication.
test.use({ storageState: { cookies: [], origins: [] } });

const listPath = `/shoppingLists/${SEED_LIST_KEY}/${encodeURIComponent(SEED_LIST_NAME)}`;

test.describe('public shopping list', () => {
  test('renders shared items without login', async ({ page }) => {
    await page.goto(listPath);
    await expect(page.getByRole('checkbox', { name: 'Milk' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Eggs' })).toBeVisible();
  });

  test('visual: public shopping list', async ({ page }) => {
    await page.goto(listPath);
    await expect(page.getByRole('checkbox', { name: 'Milk' })).toBeVisible();
    await expect(page).toHaveScreenshot('shopping-list-public.png');
  });

  test('adds, checks and removes an item, synced across reloads', async ({ page }) => {
    const text = 'E2E Bread';
    const item = page.getByRole('checkbox', { name: text });
    await page.goto(listPath);
    await expect(page.getByRole('checkbox', { name: 'Milk' })).toBeVisible();
    try {
      await page.locator('.line-add input').fill(text);
      await page.keyboard.press('Enter');
      await expect(item).toBeVisible();
      await expect(page.getByText('Saved to server')).toBeVisible();

      await page.reload();
      await expect(item).not.toBeChecked();
      await item.check();
      await expect(page.getByRole('button', { name: '1 completed item' })).toBeVisible();

      await page.reload();
      await expect(item).toBeChecked();
    } finally {
      const row = page.locator('.checked-item, [data-rfd-draggable-id]', { has: item });
      if (await item.isVisible()) {
        await row.getByRole('button', { name: 'Remove line' }).click();
      }
    }
    await expect(item).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Milk' })).toBeVisible();
    await expect(item).toHaveCount(0);
  });
});
