import { randomUUID } from 'node:crypto';
import { test, expect } from './test';
import { AUTH_FILE } from './fixtures';

// Joining a shared list by pasting its link (iOS home-screen apps don't receive
// opened links, so this is how a shared list gets into the installed app).
test.describe('join shared shopping list', () => {
  test.use({ storageState: AUTH_FILE });

  test('pasting a share link adds and activates the list', async ({ page, baseURL }) => {
    const key = randomUUID();
    const name = 'E2E Joined List';
    try {
      await page.goto('/shoppingList');
      await page.getByRole('button', { name: 'Add shared shopping list' }).click();
      const input = page.getByPlaceholder('https://…/shoppingLists/…');

      await input.fill('not a link');
      await expect(page.getByText('This is not a shopping list link.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();

      await input.fill(`${baseURL}/shoppingLists/${key}/${encodeURIComponent(name)}`);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('button', { name: `${name} Shopping List` })).toBeVisible();

      await expect
        .poll(async () => {
          const res = await page.request.get('/api/shoppingLists');
          return ((await res.json()) as { id: string }[]).map((l) => l.id);
        })
        .toContain(key);
    } finally {
      await page.request.delete('/api/shoppingLists', { data: { id: key, name } });
    }
  });
});
