import { test, expect } from './test';
import { AUTH_FILE } from './fixtures';

test.use({ storageState: AUTH_FILE });

test.describe('recipe list', () => {
  test('renders the seeded recipes', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
    await expect(page.getByText('E2E Tomato Soup')).toBeVisible();
  });

  test('search filters the list', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();

    await page.locator('.search-recipe input').fill('Tomato');

    await expect(page.getByText('E2E Tomato Soup')).toBeVisible();
    await expect(page.getByText('E2E Chocolate Cake')).toHaveCount(0);
  });

  for (const [query, expected, absent] of [
    ['soup tomato', 'E2E Tomato Soup', 'E2E Chocolate Cake'], // terms in any order
    ['tomatto', 'E2E Tomato Soup', 'E2E Chocolate Cake'], // one typo
    ['colate', 'E2E Chocolate Cake', 'E2E Tomato Soup'], // inside a word
    ['garlic', 'E2E Tomato Soup', 'E2E Chocolate Cake'], // ingredient
  ]) {
    test(`search '${query}' finds ${expected}`, async ({ page }) => {
      await page.goto('/');
      await expect(page.getByText(absent)).toBeVisible();

      await page.locator('.search-recipe input').fill(query);

      await expect(page.getByText(expected)).toBeVisible();
      await expect(page.getByText(absent)).toHaveCount(0);
    });
  }

  test('search ignores ingredients when toggled off', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Tomato Soup')).toBeVisible();

    await page.locator('.search-recipe button').click();
    await page.locator('.search-recipe input').fill('garlic');

    await expect(page.getByText('E2E Tomato Soup')).toHaveCount(0);
  });

  test('sorts by title and reverses the order', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();

    await page.locator('.sort-recipes input:not([type="hidden"])').click();
    await page.getByRole('option', { name: 'Sort by title' }).click();
    const titles = page.locator('.recipe-list-item h3');
    const sorted = (await titles.allTextContents()).toSorted((a, b) =>
      a.toLowerCase().localeCompare(b.toLowerCase()),
    );
    await expect(titles).toHaveText(sorted);

    await page.getByRole('button', { name: 'Reverse order' }).click();
    await expect(titles).toHaveText(sorted.toReversed());
  });

  test('visual: recipe list', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
    await expect(page).toHaveScreenshot('recipe-list.png', {
      mask: [page.locator('.recipe-date')], // creation dates vary per seed run
    });
  });
});
