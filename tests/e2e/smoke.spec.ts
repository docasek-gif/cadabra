import { expect, test } from './fixtures';

const name = (page: import('@playwright/test').Page) => page.getByTestId('app-name');

test('app loads and says Cadabra', async ({ page }) => {
  await page.goto('/');
  await expect(name(page)).toHaveText('Cadabra');
});

test('Teen switch renames the app', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Teen' }).click();
  await expect(name(page)).toHaveText('Cadabra Teen');
  await page.getByRole('button', { name: 'Kid' }).click();
  await expect(name(page)).toHaveText('Cadabra');
});

test('works offline after the first load', async ({ page, context }) => {
  await page.goto('/');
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
  await expect(name(page)).toHaveText('Cadabra');
  // The self-hosted font must come from the cache too. Wait for it to finish
  // loading first: it loads a moment after the text appears.
  const fontLoaded = await page.evaluate(async () => {
    await document.fonts.load('700 20px Fredoka').catch(() => []);
    return document.fonts.check('700 20px Fredoka');
  });
  expect(fontLoaded).toBe(true);
});

test('a thrown error shows up in the exported log', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('smoke test boom');
    });
  });
  await page.evaluate(() => {
    Promise.reject(new Error('smoke test rejection'));
  });
  // Wait until both entries are saved in IndexedDB.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('cadabra-log');
            open.onsuccess = () => {
              const req = open.result.transaction('errors').objectStore('errors').count();
              req.onsuccess = () => resolve(req.result);
            };
          }),
      ),
    )
    .toBeGreaterThanOrEqual(2);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export error log' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('cadabra-error-log.txt');
  const stream = await download.createReadStream();
  let text = '';
  for await (const chunk of stream) text += String(chunk);
  expect(text).toContain('smoke test boom');
  expect(text).toContain('smoke test rejection');
  expect(text).toContain('open settings'); // breadcrumb
});

test('unit setting persists after reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'in', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'mm', exact: true }).click();
  // Reload only once the setting is really in storage (no fixed delay).
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('cadabra.settings.v1')))
    .toContain('"unit":"mm"');
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'mm', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('a setting is saved the instant it is tapped', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  // Tap and read storage in the same instant: nothing is allowed to be pending.
  const saved = await page.evaluate(() => {
    const mm = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'mm');
    mm?.click();
    return localStorage.getItem('cadabra.settings.v1');
  });
  expect(saved).toContain('"unit":"mm"');
});
