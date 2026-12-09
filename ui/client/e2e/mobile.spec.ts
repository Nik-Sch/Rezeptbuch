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
    await expect(page.getByText('Milk')).toBeVisible();
    await expect(page.getByText('Eggs')).toBeVisible();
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

  // Site 3 — comment more-menu popover (mobile only): the seeded comment is
  // owned by the test user, so the rotated "more" button is shown.
  test('visual: comment more-menu popover', async ({ page }) => {
    await page.goto('/');
    await page.getByText(IMAGED_RECIPE_TITLE).click();
    await expect(page).toHaveURL(/\/recipes\/\d+$/);

    await page.locator('.comment .more').getByRole('button').first().click();
    const popover = page.locator('.bp6-popover').last();
    await expect(popover.getByRole('button', { name: 'Edit' })).toBeVisible();
    // Element-level screenshot of the popover (content + lack of arrow) — a full-page
    // shot renders the portaled popover at the origin in headless Chromium.
    await expect(popover).toHaveScreenshot('mobile-popover-comment-more.png');
  });

  // Note: the description autocomplete popover is covered by the desktop spec
  // (same PopoverNext component); no separate mobile case to avoid duplicating it.

  test('menu drawer opens and dark-mode toggle works', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/dark/);

    await page.locator('.menu-burger').click();
    await page.locator('.settings .color-scheme-control label', { hasText: 'Dark' }).click();
    await expect(page.locator('body')).toHaveClass(/dark/);

    await expect(page).toHaveScreenshot('mobile-menu-dark.png', {
      mask: [page.locator('.recipe-date')],
    });
  });
});
