import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { pencilCupVolume } from '../../src/model/samples';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(120_000);

const shapes = (page: Page) => page.getByTestId('dev-shapes').locator('> li');
const saveStatus = (page: Page) => page.getByTestId('dev-save');
const volume = (page: Page) => page.getByTestId('dev-volume');
// Node's Buffer, without needing Node's type definitions in this project.
type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
const fileOf = (name: string, mimeType: string, text: string) =>
  ({
    name,
    mimeType,
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

const undoBtn = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const redoBtn = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true });

async function openDev(page: Page) {
  await page.goto('./?dev');
  await expect(saveStatus(page)).toHaveText('Saved');
}

async function expectVolume(page: Page, expected: number) {
  await expect
    .poll(async () => Number(await volume(page).getAttribute('data-mm3')), { timeout: 90_000 })
    .toBeCloseTo(expected, 0);
}

test('changes, undo and redo all survive closing the app', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: 'Add box' }).click();
  await page.getByRole('button', { name: 'Add tube' }).click();
  await page.getByRole('button', { name: 'Add ball' }).click();
  await expect(shapes(page)).toHaveCount(3);
  await undoBtn(page).click();
  await expect(shapes(page)).toHaveCount(2);
  await expect(saveStatus(page)).toHaveText('Saved');

  await page.reload();
  await expect(shapes(page)).toHaveCount(2);
  await expect(redoBtn(page)).toBeEnabled();
  await redoBtn(page).click();
  await expect(shapes(page)).toHaveCount(3);
  await undoBtn(page).click();
  await undoBtn(page).click();
  await undoBtn(page).click();
  await expect(page.getByText('None yet. Add one!')).toBeVisible();
  await expect(undoBtn(page)).toBeDisabled();
});

test('keyboard undo and redo', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: 'Add box' }).click();
  await expect(shapes(page)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByText('None yet. Add one!')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(shapes(page)).toHaveCount(1);
});

test('a change is kept even if the app is closed before saving finishes', async ({
  page,
  context,
}) => {
  // Make every database save in this tab fail, as if the app were killed first.
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('simulated crash before save', 'AbortError');
    };
  });
  await page.goto('./?dev');
  await page.getByRole('button', { name: 'Add box' }).click();
  await page.getByRole('button', { name: 'Add cone' }).click();
  await expect(shapes(page)).toHaveCount(2);
  await expect(saveStatus(page)).toHaveText(/Not saved yet/);
  await page.close();

  // Open the app again in a fresh tab (same device storage, saving works again).
  const again = await context.newPage();
  await again.goto('./?dev');
  await expect(shapes(again)).toHaveCount(2);
  await expect(saveStatus(again)).toHaveText('Saved');
  await expect(undoBtn(again)).toBeEnabled();
});

test('the app reopens the build that was open', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: 'Add box' }).click();
  await page.getByLabel('Build name').fill('Robot box');
  await page.getByLabel('Build name').press('Enter');
  await page.getByRole('button', { name: 'New build' }).click();
  await expect(page.getByText('None yet. Add one!')).toBeVisible();
  await page.getByRole('button', { name: 'Add ball' }).click();
  await expect(saveStatus(page)).toHaveText('Saved');

  const list = page.getByTestId('dev-builds');
  await expect(list.getByRole('button')).toHaveCount(2);
  await list.getByRole('button', { name: /Robot box/ }).click();
  await expect(page.getByLabel('Build name')).toHaveValue('Robot box');
  await expect(shapes(page)).toHaveText([/Box/]);

  await page.reload();
  await expect(page.getByLabel('Build name')).toHaveValue('Robot box');
  await expect(shapes(page)).toHaveText([/Box/]);
});

test('save a build as a file and open it again', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: 'Pencil cup' }).click();
  await page.getByLabel('Build name').fill('Pencil cup');
  await page.getByLabel('Build name').press('Enter');
  await expectVolume(page, pencilCupVolume());

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save as file' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Pencil[ _]cup\.cadabra$/);
  const path = await file.path();
  let text = '';
  for await (const chunk of await file.createReadStream()) text += String(chunk);
  expect(JSON.parse(text)).toMatchObject({ app: 'Cadabra', format: 1, name: 'Pencil cup' });

  await page.getByRole('button', { name: 'New build' }).click();
  await expect(page.getByText('None yet. Add one!')).toBeVisible();

  await page.getByTestId('open-file').setInputFiles(path);
  await expect(page.getByLabel('Build name')).toHaveValue('Pencil cup');
  await expect(shapes(page)).toHaveCount(2);
  await expectVolume(page, pencilCupVolume());
  // The file brings its undo history with it.
  await expect(undoBtn(page)).toBeEnabled();
  // ...and it is now a separate build on this device.
  await expect(page.getByTestId('dev-builds').getByRole('button')).toHaveCount(3);
});

test('a file that is not a build gets a friendly message and changes nothing', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: 'Add box' }).click();
  await page
    .getByTestId('open-file')
    .setInputFiles(fileOf('homework.txt', 'text/plain', 'not a build'));
  await expect(page.getByTestId('dev-notice')).toHaveText("This isn't a Cadabra file.");
  await expect(shapes(page)).toHaveCount(1);

  const future = JSON.stringify({ app: 'Cadabra', format: 99, tree: {} });
  await page
    .getByTestId('open-file')
    .setInputFiles(fileOf('future.cadabra', 'application/json', future));
  await expect(page.getByTestId('dev-notice')).toHaveText(/newer Cadabra/);
  await expect(shapes(page)).toHaveCount(1);
});

test('a build that crashed the app twice while opening is not reopened', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: 'Add box' }).click();
  await expect(saveStatus(page)).toHaveText('Saved');
  // Wait until the build has shown (that is when the app marks the open as fine)...
  await expectVolume(page, 25.4 ** 3);
  // ...then pretend the last two launches crashed while opening this build.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('cadabra.session.v1') ?? '{}');
    localStorage.setItem('cadabra.session.v1', JSON.stringify({ ...s, failedOpens: 2 }));
  });
  await page.reload();
  await expect(page.getByText('None yet. Add one!')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel('Build name')).toHaveValue('Engine test');
  // The old build is still there to open by hand.
  await expect(page.getByTestId('dev-builds').getByRole('button')).toHaveCount(2);
});
