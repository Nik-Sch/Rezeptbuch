import { test, expect } from './test';
import { AUTH_FILE } from './fixtures';

test.use({ storageState: AUTH_FILE });

test.describe('recipe list', () => {
  test('renders the seeded recipes', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('E2E Chocolate Cake')).toBeVisible();
    await expect(page.getByText('E2E Tomato Soup')).toBeVisible();
  });

  test('allows multiple users and categories while counting matches across filters', async ({
    page,
  }) => {
    const users = [
      { id: 1, user: 'Ada' },
      { id: 2, user: 'Ben' },
    ];
    const categories = [
      { id: 1, name: 'Soups' },
      { id: 2, name: 'Cakes' },
    ];
    const recipes = [
      { id: 1, userId: 1, categoryId: 1, title: 'Tomato soup' },
      { id: 2, userId: 2, categoryId: 1, title: 'Bean soup' },
      { id: 3, userId: 2, categoryId: 2, title: 'Lemon cake' },
    ].map((recipe) => ({ ...recipe, ingredients: '', images: [], date: '2026-01-01' }));
    await page.route('**/api/users', (route) => route.fulfill({ json: { users } }));
    await page.route('**/api/categories', (route) => route.fulfill({ json: { categories } }));
    await page.route('**/api/recipes', (route) => route.fulfill({ json: { recipes } }));
    await page.goto('/');
    const titles = page.locator('.recipe-list-item h3');
    await expect(titles).toHaveCount(3);
    await page.locator('.filter-categories input').click();
    await page.getByRole('option', { name: /Soups/ }).click();
    await expect(titles).toHaveCount(2);
    await page.keyboard.press('Escape');
    await page.locator('.filter-users input').click();
    await page.getByRole('option', { name: /Ada/ }).click();
    await expect(titles).toHaveText(['Tomato soup']);
    const ben = page.getByRole('option', { name: /Ben/ });
    await expect(ben).toHaveText(/Ben\s*1/);
    await ben.click();
    await expect(titles).toHaveCount(2);
    await page.keyboard.press('Escape');
    await page.locator('.filter-categories input').click();
    await page.getByRole('option', { name: /Cakes/ }).click();
    await expect(titles).toHaveCount(3);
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

    await page.locator('.sort-recipes').getByText('Title', { exact: true }).click();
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
