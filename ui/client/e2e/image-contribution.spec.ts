import path from 'path';
import { request } from '@playwright/test';
import { test, expect } from './test';
import {
  AUTH_FILE,
  BASE_URL,
  TEST_PASSWORD,
  basicAuthHeader,
  createRecipe,
  deleteRecipe,
  getRecipeByTitle,
  getSeedCategoryId,
  uploadSeedImage,
} from './fixtures';

test.use({ storageState: AUTH_FILE });

async function secondUser() {
  const api = await request.newContext({
    baseURL: BASE_URL,
    storageState: { cookies: [], origins: [] },
  });
  const username = 'e2e_photos';
  await api.post('/api/users', { data: { username, password: TEST_PASSWORD } });
  const response = await api.get('/api/login', {
    headers: { Authorization: basicAuthHeader(username) },
  });
  expect(response.ok()).toBeTruthy();
  return api;
}

const fixture = (file: string) => path.join(__dirname, 'fixtures', file);

test('review, cancel and retry a photo contribution without editing saved photos', async ({
  page,
}) => {
  const owner = await secondUser();
  const title = 'E2E Photo contributions';
  const main = await uploadSeedImage(owner, 'upload.png');
  const id = await createRecipe(owner, {
    title,
    categoryId: await getSeedCategoryId(owner),
    images: [main],
  });
  try {
    await page.goto(`/recipes/${id}`);
    const open = page.getByRole('button', { name: 'Add images', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Add images', exact: true });
    const submit = dialog.getByRole('button', { name: 'Add images', exact: true });
    await expect(page.getByRole('button', { name: 'Edit recipe' })).toBeDisabled();
    await expect(open).toBeEnabled();
    await page
      .locator('.recipe img')
      .first()
      .evaluate((img: HTMLImageElement) => img.decode());
    await expect(page).toHaveScreenshot('contribution-action.png');
    await open.click();
    await expect(submit).toBeDisabled();
    await expect(dialog.locator('.strip-thumbnail')).toHaveCount(0);
    await expect(dialog).toHaveScreenshot('contribution-empty.png');
    await dialog.locator('input[type=file]').setInputFiles(fixture('upload2.png'));
    await expect(submit).toBeEnabled();
    const uploaded = page.getByText('Images uploaded', { exact: true });
    await page.locator('.mantine-Notification-closeButton').click();
    await expect(uploaded).toBeHidden();
    await expect(dialog).toHaveScreenshot('contribution-preview.png');
    await dialog.locator('.strip-remove').click();
    await expect(submit).toBeDisabled();
    await dialog.locator('input[type=file]').setInputFiles(fixture('upload2.png'));
    await expect(submit).toBeEnabled();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect((await getRecipeByTitle(owner, title))?.images).toEqual([main]);

    await open.click();
    await dialog.locator('input[type=file]').setInputFiles(fixture('upload2.png'));
    await dialog.locator('.strip-crop').click();
    const crop = page.locator('.crop-dialog');
    await crop.getByRole('button', { name: 'Rotate right' }).click();
    const cropResponse = page.waitForResponse('**/api/images/*/crop');
    await crop.getByRole('button', { name: 'Apply' }).click();
    const cropped = (await (await cropResponse).json()).name as string;
    await expect(crop).toBeHidden();
    await expect(dialog.locator('.strip-thumbnail img')).toHaveAttribute(
      'src',
      new RegExp(cropped),
    );
    await page.route(`**/api/recipes/${id}/images`, (route) => route.fulfill({ status: 503 }), {
      times: 1,
    });
    await submit.click();
    await expect(page.getByText('Could not add images. Please try again.')).toBeVisible();
    await submit.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.recipe img[src*="' + cropped + '"]')).toHaveCount(1);
    expect((await getRecipeByTitle(owner, title))?.images).toEqual([main, cropped]);
    await page.reload({ waitUntil: 'commit' });
    await expect(page.locator('.recipe img').first()).toHaveAttribute('src', new RegExp(main));
    await expect(page.locator('.strip-remove')).toHaveCount(0);
  } finally {
    await deleteRecipe(owner, id);
    await owner.dispose();
  }
});

test('two simultaneous contributions cannot take the same last slot', async ({ page }) => {
  const owner = await secondUser();
  const title = 'E2E Gallery capacity';
  const main = await uploadSeedImage(owner, 'upload.png');
  const images = [main];
  for (let i = 1; i <= 8; i++) {
    const crop = await owner.post(`/api/images/${main}/crop`, {
      data: { x: 0, y: 0, width: i / 10, height: 1, rotation: 0 },
    });
    expect(crop.ok()).toBeTruthy();
    images.push((await crop.json()).name);
  }
  const id = await createRecipe(owner, {
    title,
    categoryId: await getSeedCategoryId(owner),
    images,
  });
  try {
    const other = await uploadSeedImage(page.request, 'upload2.png');
    const rotated = await page.request.post(`/api/images/${other}/crop`, {
      data: { x: 0, y: 0, width: 1, height: 1, rotation: 90 },
    });
    const candidates = [other, (await rotated.json()).name];
    const responses = await Promise.all(
      candidates.map((name) =>
        page.request.post(`/api/recipes/${id}/images`, { data: { images: [name] } }),
      ),
    );
    expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
    const winner = candidates[responses.findIndex((r) => r.ok())];
    expect((await getRecipeByTitle(owner, title))?.images).toEqual([...images, winner]);
    await page.goto(`/recipes/${id}`);
    await expect(page.getByRole('button', { name: 'Add images', exact: true })).toBeDisabled();
    expect(
      (
        await page.request.put(`/api/recipes/${id}`, {
          data: {
            title,
            categoryId: await getSeedCategoryId(owner),
            ingredients: '',
            description: '',
            images: [],
          },
        })
      ).status(),
    ).toBe(404);
    expect((await page.request.delete(`/api/recipes/${id}`)).status()).toBe(404);
    await page.request.delete(`/api/images/${candidates.find((name) => name !== winner)}`);
  } finally {
    await deleteRecipe(owner, id);
    await owner.dispose();
  }
});

test('reorder and contribute the first images to an empty gallery', async ({ page }) => {
  const owner = await secondUser();
  const title = 'E2E First gallery images';
  const id = await createRecipe(owner, { title, categoryId: await getSeedCategoryId(owner) });
  try {
    await page.goto(`/recipes/${id}`);
    await page.getByRole('button', { name: 'Add images', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add images', exact: true });
    await dialog
      .locator('input[type=file]')
      .setInputFiles([fixture('upload.png'), fixture('upload2.png')]);
    await expect(dialog.locator('.strip-thumbnail')).toHaveCount(2);
    const images = await dialog
      .locator('.strip-thumbnail img')
      .evaluateAll((imgs) =>
        imgs.map((img) => new URL((img as HTMLImageElement).src).pathname.split('/').pop()),
      );
    const thumbnails = dialog.locator('.strip-thumbnail');
    const first = (await thumbnails.first().boundingBox())!;
    const second = (await thumbnails.last().boundingBox())!;
    // Grab below the crop and remove buttons.
    const x = first.x + first.width / 2;
    const y = second.y + second.height * 0.75;
    await page.mouse.move(second.x + second.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    const preview = page.locator('[data-dragging] img');
    await expect(preview).toHaveAttribute('src', new RegExp(images[1]!));
    await expect
      .poll(async () => {
        const box = (await preview.boundingBox())!;
        return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
      })
      .toBe(true);
    await page.mouse.up();
    images.reverse();
    await expect(thumbnails.first().locator('img')).toHaveAttribute('src', new RegExp(images[0]!));
    await dialog.getByRole('button', { name: 'Add images', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.recipe img').first()).toHaveAttribute(
      'src',
      new RegExp(images[0]!),
    );
    expect((await getRecipeByTitle(owner, title))?.images).toEqual(images);
  } finally {
    await deleteRecipe(owner, id);
    await owner.dispose();
  }
});
