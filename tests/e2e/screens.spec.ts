// Screenshots of each screen, saved into docs/screenshots/ (npm run screens).
// Not part of the normal test run, so ordinary runs never rewrite the images.
import { expect, test } from '@playwright/test';

test.setTimeout(120_000);

const shot = (name: string) => ({ path: `docs/screenshots/${name}.png` });

test('home', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-name')).toHaveText('Cadabra');
  await page.screenshot(shot('m3-home'));
});

test('?dev page with saving', async ({ page }) => {
  await page.goto('./?dev');
  await page.getByRole('button', { name: 'Pencil cup' }).click();
  await page.getByLabel('Build name').fill('Pencil cup');
  await page.getByLabel('Build name').press('Enter');
  await expect(page.getByTestId('dev-volume')).toHaveAttribute('data-mm3', /\d/, {
    timeout: 90_000,
  });
  await expect(page.getByTestId('dev-save')).toHaveText('Saved');
  await page.screenshot(shot('m3-dev-saving'));
});
