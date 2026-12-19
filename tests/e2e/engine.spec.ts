import { expect, test, type Page } from '@playwright/test';
import { pencilCupVolume } from '../../src/model/samples';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(120_000);

const volume = (page: Page) => page.getByTestId('dev-volume');

async function buildPencilCup(page: Page) {
  await page.getByRole('button', { name: 'Pencil cup' }).click();
  // data-mm3 is only filled in once a model has really been built.
  await expect(volume(page)).toHaveAttribute('data-mm3', /\d/, { timeout: 90_000 });
  await expect(page.getByTestId('dev-status')).toHaveText('ready');
}

async function expectVolume(page: Page, expected: number) {
  const mm3 = Number(await volume(page).getAttribute('data-mm3'));
  expect(Math.abs(mm3 - expected) / expected).toBeLessThan(1e-4);
}

const modelPixels = (page: Page) =>
  page.evaluate(() => window.__cadabraDev?.countModelPixels() ?? 0);

test('?dev builds the pencil cup and draws it', async ({ page }) => {
  await page.goto('./?dev');
  await expect(page.getByText('Getting ready…')).toBeVisible();
  await buildPencilCup(page);
  await expectVolume(page, pencilCupVolume());
  await expect(page.getByText('Getting ready…')).toBeHidden();
  // The canvas really shows the model: thousands of pixels are covered by it.
  await expect.poll(() => modelPixels(page)).toBeGreaterThan(5000);
});

test('a broken shape shows a friendly message and keeps the last good model', async ({ page }) => {
  await page.goto('./?dev');
  await buildPencilCup(page);
  const before = await modelPixels(page);

  await page.getByRole('button', { name: 'Break it' }).click();
  await expect(page.getByTestId('build-error')).toHaveText(/too small/);
  await expect(page.getByTestId('dev-status')).toHaveText('ready');
  await expectVolume(page, pencilCupVolume()); // still the cup
  expect(await modelPixels(page)).toBe(before); // still drawn, unchanged

  // Adding more after the broken shape still doesn't break anything.
  await page.getByRole('button', { name: 'Add box' }).click();
  await expect(page.getByTestId('build-error')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByTestId('build-error')).toBeHidden();
});

test('solids join and holes cut in the browser too', async ({ page }) => {
  await page.goto('./?dev');
  await page.getByRole('button', { name: 'Add box' }).click();
  await expect(volume(page)).toHaveAttribute('data-mm3', /\d/, { timeout: 90_000 });
  await expectVolume(page, 25.4 ** 3);
  await page.getByRole('button', { name: 'Add hole' }).click();
  // A ½ in round hole straight through a 1 in cube.
  await expect
    .poll(async () => Number(await volume(page).getAttribute('data-mm3')))
    .toBeCloseTo(25.4 ** 3 - Math.PI * 6.35 ** 2 * 25.4, 0);
});

test('the engine still builds offline after the first load', async ({ page, context }) => {
  await page.goto('./?dev');
  // Wait until the service worker has saved everything (including the engine) and is in charge.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((r) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true }),
      );
    }
  });
  await context.setOffline(true);
  await page.reload();
  await buildPencilCup(page);
  await expectVolume(page, pencilCupVolume());
  await expect.poll(() => modelPixels(page)).toBeGreaterThan(5000);
});

test.describe('engine download fails', () => {
  // Without a service worker, as on a first visit. Otherwise, on a slow or busy
  // machine the service worker can finish saving the engine and answer the
  // download itself, so the blocked download this test needs never happens.
  test.use({ serviceWorkers: 'block' });

  test('"Something went wrong", then Try again works', async ({ page }) => {
    let failedDownloads = 0;
    page.on('requestfailed', (r) => {
      if (r.url().endsWith('.wasm')) failedDownloads++;
    });
    await page.route('**/*.wasm', (r) => r.abort());
    await page.goto('./?dev');
    await page.getByRole('button', { name: 'Pencil cup' }).click();
    await expect(page.getByText('Something went wrong')).toBeVisible({ timeout: 30_000 });
    expect(failedDownloads).toBeGreaterThan(0);

    await page.unroute('**/*.wasm');
    await page.getByRole('button', { name: 'Try again' }).click();
    // The pencil cup asked for before the failure builds once the engine is up.
    await expect(volume(page)).toHaveAttribute('data-mm3', /\d/, { timeout: 90_000 });
    await expectVolume(page, pencilCupVolume());
  });
});

test('the engine is downloaded only once per page visit', async ({ page }) => {
  const byPage: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('.wasm')) byPage.push(r.url());
  });
  await page.goto('./?dev');
  await buildPencilCup(page);
  expect(byPage).toHaveLength(1);
});

test('the home screen does not load the engine or the 3D view', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.goto('./');
  await expect(page.getByTestId('app-name')).toHaveText('Cadabra');
  await page.waitForLoadState('networkidle');
  expect(urls.filter((u) => /\.wasm|engine\.worker|DevPage/.test(u))).toEqual([]);
});
