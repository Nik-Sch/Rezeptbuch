import path from 'path';
import { Page } from '@playwright/test';
import { test, expect } from './test';
import {
  AUTH_FILE,
  IMAGED_RECIPE_TITLE,
  createRecipe,
  deleteRecipe,
  getRecipeByTitle,
  getSeedCategoryId,
} from './fixtures';

test.use({ storageState: AUTH_FILE });

const fixture = (name: string) => path.join(__dirname, 'fixtures', name);

/** Image names in strip order, read from the thumbnails' src. */
async function stripImages(page: Page): Promise<string[]> {
  const srcs = await page
    .locator('.image-strip .strip-thumbnail img')
    .evaluateAll((imgs) => imgs.map((img) => img.getAttribute('src') ?? ''));
  return srcs.map((src) => src.replace(/^\/api\/images\/([^?]+).*$/, '$1'));
}

/** Drags the second thumbnail to the front (keyboard dragging of @hello-pangea/dnd). */
async function makeSecondMain(page: Page) {
  await page.locator('.image-strip .strip-thumbnail').nth(1).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
}

test.describe('recipe images', () => {
  // Reaches the new-recipe page by client-side navigation (a direct load of
  // /recipes/new is intercepted by the SSR server's meta-injection route, which
  // 404s on the non-existent "new" id). Never saves.
  test('uploads several images at once and drags one to be the main image', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[href="/recipes/new"]').click();
    await expect(page).toHaveURL(/\/recipes\/new$/);

    await page
      .locator('input[type="file"]')
      .setInputFiles([fixture('upload.png'), fixture('upload2.png')]);

    const thumbnails = page.locator('.image-strip .strip-thumbnail');
    await expect(thumbnails).toHaveCount(2, { timeout: 15_000 });
    await expect(thumbnails.first()).toHaveClass(/\bmain\b/);
    const [first, second] = await stripImages(page);

    await makeSecondMain(page);
    await expect.poll(() => stripImages(page)).toEqual([second, first]);
    await expect(page.locator('img.main-image')).toHaveAttribute('src', new RegExp(second));
  });

  test('crops and rotates an uploaded image into a new one', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[href="/recipes/new"]').click();
    await expect(page).toHaveURL(/\/recipes\/new$/);

    await page.locator('input[type="file"]').setInputFiles([fixture('upload.png')]);
    await expect(page.locator('.image-strip .strip-thumbnail')).toHaveCount(1, {
      timeout: 15_000,
    });
    const [original] = await stripImages(page);

    await page.locator('.strip-crop').click();
    const dialog = page.locator('.crop-dialog');
    const preview = dialog.locator('.ReactCrop canvas');
    await expect(preview).toBeVisible();
    await dialog.getByRole('button', { name: 'Rotate right' }).click();
    // drag the bottom-right corner up to half the (now portrait) image's height
    const box = (await preview.boundingBox())!;
    expect(box.height).toBeGreaterThan(box.width);
    const handle = (await dialog.locator('.ReactCrop__drag-handle.ord-se').boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeHidden();

    await expect.poll(async () => (await stripImages(page))[0]).not.toBe(original);
    const [cropped] = await stripImages(page);
    const [width, height] = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, `/api/images/${cropped}`);
    // upload.png is 240×160: turned to 160×240, then its top half
    expect(width).toBeCloseTo(160, -1);
    expect(height).toBeCloseTo(120, -1);
  });

  test('rejects non-image files with a toast', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[href="/recipes/new"]').click();
    await expect(page).toHaveURL(/\/recipes\/new$/);

    await page.locator('input[type="file"]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await expect(page.getByText('Only images can be added.')).toBeVisible();
    await expect(page.locator('.image-strip')).toHaveCount(0);
  });

  test('saves the image order', async ({ page }) => {
    const seeded = await getRecipeByTitle(page.request, IMAGED_RECIPE_TITLE);
    const images = seeded!.images;
    expect(images).toHaveLength(2);
    const title = 'E2E Image Order';
    const id = await createRecipe(page.request, {
      title,
      categoryId: await getSeedCategoryId(page.request),
      ingredients: '1 thing',
      images,
    });
    try {
      await page.goto(`/recipes/${id}`);
      await expect(page.locator('img.main-image')).toBeVisible();
      await expect(async () => {
        await page.getByRole('button', { name: 'Edit recipe' }).click();
        await expect(page.getByRole('button', { name: 'Cancel Editing' })).toBeVisible({
          timeout: 2000,
        });
      }).toPass({ timeout: 15000 });

      await makeSecondMain(page);
      await page.getByRole('button', { name: 'Save recipe' }).click();
      await expect(page.getByRole('button', { name: 'Edit recipe' })).toBeVisible();

      const saved = await getRecipeByTitle(page.request, title);
      expect(saved!.images).toEqual([images[1], images[0]]);
    } finally {
      await deleteRecipe(page.request, id);
    }
    // the images are still used by the seeded recipe, so deleting this one keeps them
    const after = await getRecipeByTitle(page.request, IMAGED_RECIPE_TITLE);
    for (const image of images) {
      expect((await page.request.get(`/api/images/${image}?w=10&h=10`)).ok()).toBe(true);
    }
    expect(after!.images).toEqual(images);
  });

  test('opens the gallery in a lightbox', async ({ page }) => {
    await page.goto('/');
    await page.getByText(IMAGED_RECIPE_TITLE).click();
    await expect(page).toHaveURL(/\/recipes\/\d+$/);

    const thumbnails = page.locator('.image-strip .strip-thumbnail img');
    await expect(thumbnails).toHaveCount(2);
    await thumbnails.nth(1).click();

    const dialog = page.getByRole('dialog', { name: 'Gallery' });
    const counter = dialog.locator('.mantine-Lightbox-counter');
    await expect(counter).toHaveText('2 / 2');
    await dialog.getByRole('button', { name: 'Previous image' }).click();
    await expect(counter).toHaveText('1 / 2');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await thumbnails.nth(0).click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();

    // next to the image
    await thumbnails.nth(0).click();
    await expect(counter).toHaveText('1 / 2');
    await dialog
      .locator('.mantine-Lightbox-slide')
      .first()
      .click({ position: { x: 20, y: 20 } });
    await expect(dialog).toBeHidden();
  });
});
