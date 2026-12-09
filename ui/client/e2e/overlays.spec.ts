import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test';
import {
  AUTH_FILE,
  IMAGED_RECIPE_TITLE,
  addComment,
  createRecipe,
  deleteComment,
  deleteRecipe,
  getRecipeByTitle,
  getSeedCategoryId,
} from './fixtures';

// Confirm modals, menus and dropdowns: content, an element screenshot and the confirm action.
// Element screenshots stay independent of where the overlay is placed on the page.
test.use({ storageState: AUTH_FILE });

const NO_IMAGE_RECIPE = 'E2E Tomato Soup'; // a seeded recipe without image/comment

async function shot(overlay: Locator, name: string, mask: Locator[] = []) {
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveScreenshot(name, { mask });
}

// The recipe re-renders on the SSE subscription, which can swallow the first click.
async function openRecipeInEditMode(page: Page, title: string, loadedText: string) {
  await page.goto('/');
  await page.getByText(title).click();
  await expect(page).toHaveURL(/\/recipes\/\d+$/);
  await expect(page.getByText(loadedText, { exact: false })).toBeVisible();
  await expect(async () => {
    await page.getByRole('button', { name: 'Edit recipe' }).click();
    await expect(page.getByRole('button', { name: 'Cancel Editing' })).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 15000 });
}

test.describe('overlays (desktop)', () => {
  // Open-only: confirming creates a persistent user list with no clean delete path.
  test('visual: shopping-list create popover', async ({ page }) => {
    await page.goto('/shoppingList');
    await page.locator('.bp6-button:has(.bp6-icon-add)').first().click();
    await expect(page.getByPlaceholder('Shopping List Name...')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create' })).toBeVisible();
    await shot(page.locator('.bp6-popover').last(), 'popover-shopping-list-create.png');
  });

  test('comment menu + delete confirm', async ({ page }) => {
    const recipe = await getRecipeByTitle(page.request, IMAGED_RECIPE_TITLE);
    expect(recipe, 'seeded recipe present').toBeTruthy();
    const text = 'E2E delete-me comment';
    const commentId = await addComment(page.request, recipe!.id, text);
    try {
      await page.goto('/');
      await page.getByText(IMAGED_RECIPE_TITLE).click();
      await expect(page).toHaveURL(/\/recipes\/\d+$/);

      const comment = page.locator('.comment').filter({ hasText: text });
      await comment.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();

      const modal = page.getByRole('dialog', { name: 'Confirm deletion' });
      await shot(modal, 'modal-comment-delete.png');
      await modal.getByRole('button', { name: 'Delete Comment' }).click();
      await expect(page.getByText(text)).toHaveCount(0);
    } finally {
      await deleteComment(page.request, commentId);
    }
  });

  // Open-only; never saved.
  test('visual: description autocomplete', async ({ page }) => {
    await openRecipeInEditMode(page, NO_IMAGE_RECIPE, 'Sauté the onion');

    const description = page.locator('.description textarea').first();
    await expect(description).toBeVisible();
    // only the seeded cake matches, whatever other tests create meanwhile
    await description.fill((await description.inputValue()) + '#Chocolate');

    const dropdown = page.locator('.description-select-popover');
    await expect(dropdown.getByText('E2E Chocolate Cake')).toBeVisible();
    // the `#<id>` label's width follows the DB auto-increment
    await shot(dropdown, 'description-autocomplete.png', [
      dropdown.locator('.description-recipe-id'),
    ]);

    await page.keyboard.press('Enter');
    await expect(description).toHaveValue(/#\d+$/);
  });

  test('cancel-edit confirm + discard', async ({ page }) => {
    await openRecipeInEditMode(page, NO_IMAGE_RECIPE, 'Sauté the onion');

    const description = page.locator('.description textarea').first();
    await description.fill((await description.inputValue()) + ' (editing)');
    await page.getByRole('button', { name: 'Cancel Editing' }).click();

    const modal = page.getByRole('dialog', { name: 'Confirm cancelation' });
    await shot(modal, 'modal-cancel-edit.png');
    await modal.getByRole('button', { name: 'Discard Changes' }).click();
    await expect(page.getByRole('button', { name: 'Edit recipe' })).toBeVisible();
    await expect(page.getByText('(editing)')).toHaveCount(0);
  });

  test('recipe delete confirm', async ({ page }) => {
    const categoryId = await getSeedCategoryId(page.request);
    const id = await createRecipe(page.request, {
      title: 'E2E Throwaway Delete',
      categoryId,
      ingredients: '1 thing',
      description: 'throwaway',
    });
    try {
      await page.goto(`/recipes/${id}`);
      await page.getByRole('button', { name: 'Delete recipe' }).click();

      const modal = page.getByRole('dialog', { name: 'Confirm deletion' });
      await shot(modal, 'modal-recipe-delete.png');
      await modal.getByRole('button', { name: 'Delete recipe' }).click();
      await expect(page).toHaveURL(/\/$/);
    } finally {
      await deleteRecipe(page.request, id); // no-op once the confirm deleted it
    }
  });
});
