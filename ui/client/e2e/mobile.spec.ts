import { test, expect } from './test';
import { AUTH_FILE, IMAGED_RECIPE_TITLE, SEED_LIST_KEY, SEED_LIST_NAME } from './fixtures';

// Runs under the `mobile` Playwright project (390x1100): the header + drawer layout.

test.describe('mobile - public', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('login page renders', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('#username')).toBeVisible();
    await expect(page).toHaveScreenshot('mobile-login.png');
  });

  test('public shopping list renders', async ({ page }) => {
    await page.goto(`/shoppingLists/${SEED_LIST_KEY}/${encodeURIComponent(SEED_LIST_NAME)}`);
    await expect(page.getByRole('checkbox', { name: 'Milk' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Eggs' })).toBeVisible();
    await expect(page).toHaveScreenshot('mobile-shopping-list-public.png');
  });
});

test.describe('mobile - authed', () => {
  test.use({ storageState: AUTH_FILE });

  test('recipe list renders', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
    await expect(page.getByText('E2E Tomato Soup')).toBeVisible();
    await expect(page).toHaveScreenshot('mobile-recipe-list.png', {
      mask: [page.locator('.recipe-date')],
    });
  });

  test('filter drawer opens from the header', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();

    await page.locator('.open-filter').click();
    const drawer = page.getByRole('dialog', { name: 'Filter and Sort' });
    await expect(drawer.locator('.filter-categories')).toBeVisible();
    await expect(drawer.locator('.sort-recipes')).toBeVisible();
    await expect(page).toHaveScreenshot('mobile-filter-drawer.png', {
      mask: [page.locator('.recipe-date')],
    });

    await drawer.getByRole('button', { name: 'Ok' }).click();
    await expect(drawer).toBeHidden();
  });

  test('opens a recipe from the list', async ({ page }) => {
    await page.goto('/');
    await page.getByText('E2E Chocolate Cake').click();
    await expect(page).toHaveURL(/\/recipes\/\d+$/);
    await expect(page.getByText('200g flour')).toBeVisible();
    await expect(page).toHaveScreenshot('mobile-recipe-detail.png', {
      mask: [page.locator('.recipe-date'), page.locator('.comment .date')],
    });
  });

  // the seeded comment belongs to the test user, so it has the actions menu
  test('visual: comment actions menu', async ({ page }) => {
    await page.goto('/');
    await page.getByText(IMAGED_RECIPE_TITLE).click();
    await expect(page).toHaveURL(/\/recipes\/\d+$/);

    await page.locator('.comment .more').first().click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Edit' })).toBeVisible();
    await expect(menu).toHaveScreenshot('mobile-comment-menu.png');
  });

  test('line editor: Enter splits, Backspace removes, paste adds lines', async ({ page }) => {
    await page.goto('/');
    await page.getByText('E2E Tomato Soup').click();
    await expect(page).toHaveURL(/\/recipes\/\d+$/);
    await expect(async () => {
      await page.getByRole('button', { name: 'Edit recipe' }).click();
      await expect(page.locator('.ingredients-edit')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });

    const editor = page.locator('.ingredients-edit');
    const lines = editor.locator('input:not(.line-add input)');
    const values = () => lines.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    const before = await values();

    await lines.first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Sauce:');
    await expect.poll(values).toEqual([before[0], 'Sauce:', ...before.slice(1)]);
    await page.keyboard.press('Enter');
    await page.keyboard.type('salt');

    await expect(page).toHaveScreenshot('mobile-line-editor.png', {
      mask: [page.locator('.recipe-date')],
    });

    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect.poll(values).toEqual([before[0], 'Sauce:', ...before.slice(1)]);
    await expect(lines.nth(1)).toBeFocused();

    await editor.locator('.line-add input').click();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text', 'pepper\nbasil\n');
      document.activeElement?.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await expect.poll(values).toEqual([before[0], 'Sauce:', ...before.slice(1), 'pepper', 'basil']);
  });

  // the description autocomplete is covered by the desktop overlays spec

  test('menu drawer opens and dark-mode toggle works', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light');

    await expect(page.locator('.fab-add')).toBeVisible();
    await page.locator('.menu-burger').click();
    await expect(page.locator('.fab-add')).toHaveCount(0);
    await page.locator('.settings .color-scheme-control label', { hasText: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');

    await expect(page).toHaveScreenshot('mobile-menu-dark.png', {
      mask: [page.locator('.recipe-date')],
    });
  });
});
