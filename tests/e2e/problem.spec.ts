// The "Something went wrong" button: kid, teen and Home, and when things are really broken.
import type { Download, Locator, Page } from '@playwright/test';
import { expect, test, unlockDraw } from './fixtures';

test.setTimeout(150_000);

const button = (page: Page) => page.getByTestId('problem-button');
const card = (page: Page) => page.getByTestId('problem-card');
const save = (page: Page) => card(page).getByRole('button', { name: 'Save report' });

async function saveReport(page: Page) {
  const waiting: Promise<Download> = page.waitForEvent('download');
  await save(page).click();
  const d = await waiting;
  expect(d.suggestedFilename()).toMatch(/^cadabra-report-\d{4}-\d\d-\d\d-\d{4}\.txt$/);
  const stream = (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>;
  let out = '';
  const decoder = new TextDecoder();
  for await (const c of stream) out += decoder.decode(c, { stream: true });
  await expect(card(page)).toContainText('Report saved');
  return out;
}

async function bigEnough(l: Locator, page: Page) {
  const b = (await l.boundingBox())!;
  const view = page.viewportSize()!;
  expect(b.width).toBeGreaterThanOrEqual(48);
  expect(b.height).toBeGreaterThanOrEqual(48);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(view.width);
  expect(b.y + b.height).toBeLessThanOrEqual(view.height);
}

test('Home: the button opens the card and saves a report, offline too', async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  await page.goto('./');
  await bigEnough(button(page), page);
  await context.setOffline(true);
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await button(page).click();
  await expect(card(page)).toContainText('Your work is saved');
  await expect(card(page)).toContainText('Tell a grown-up something broke.');
  await expect(card(page).locator('textarea')).toHaveCount(0);
  const report = await saveReport(page);
  expect(report).toContain('Screen: Home');
  expect(report).toContain('Mode: Kid');
  expect(report).toContain('Open build: none');
  await card(page).getByRole('button', { name: 'Close' }).click();
  await expect(card(page)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('kid workspace: the report knows the build, and keys stay with the card', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await page.getByRole('button', { name: 'Add box' }).click();
  await expect(page.getByTestId('chip')).toHaveCount(1);
  await bigEnough(button(page), page);
  await button(page).click();
  // The box is still selected behind the card; Delete must not reach it.
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  const report = await saveReport(page);
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId('chip')).toHaveCount(1);
  expect(report).toContain('Screen: Kid workspace');
  expect(report).toContain('Open build: "My build"');
  expect(report).toContain('Shapes: 1 (box 1; holes 0)');
  expect(report).toContain('add box');
});

test('drawing screen: the button is there', async ({ page }) => {
  await unlockDraw(page);
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('draw-mode')).toBeVisible();
  await bigEnough(button(page), page);
  await button(page).click();
  expect(await saveReport(page)).toContain('Screen: Drawing screen');
  await card(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('draw-mode')).toBeVisible();
});

test('teen: an optional note goes into the report', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await bigEnough(button(page), page);
  await button(page).click();
  // Letters that are tool shortcuts behind the card are just typing here.
  await card(page).locator('textarea').pressSequentially('cut a slot, sxr');
  const report = await saveReport(page);
  expect(report).toContain('Mode: Teen');
  expect(report).toContain('Screen: Cadabra Teen workspace');
  expect(report).toContain('What I was trying to do:\ncut a slot, sxr');
  await card(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('pick-panel')).toHaveCount(0);
});

test('narrower tablets: nothing is pushed off the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('./');
  await page.getByTestId('lesson-pencil-cup').click();
  await expect(page.getByTestId('step-card')).toBeVisible();
  await bigEnough(button(page), page);
  await bigEnough(page.getByTestId('print-button'), page);
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await bigEnough(button(page), page);
  await bigEnough(page.getByTestId('print-button'), page);
  await page.setViewportSize({ width: 834, height: 700 }); // a tablet held upright
  await bigEnough(button(page), page);
  await bigEnough(page.getByTestId('print-button'), page);
});

test.describe('broken things', () => {
  // No service worker, so a blocked file really is missing.
  test.use({ serviceWorkers: 'block' });

  test('the 3D engine will not start: tell a grown-up from there', async ({ page }) => {
    await page.route('**/*.wasm', (r) => r.abort());
    await page.goto('./');
    await page.getByTestId('build-new').click();
    await page.getByTestId('engine-report').click({ timeout: 60_000 });
    const report = await saveReport(page);
    expect(report).toContain('Screen: The 3D engine would not start');
    expect(report).toContain('the 3D engine reported');
    await card(page).getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  test('a screen that breaks never leaves a blank page', async ({ page }) => {
    await page.route('**/assets/Workspace-*.js', (r) => r.abort());
    await page.goto('./');
    await page.getByTestId('build-new').click();
    await expect(page.getByTestId('broken-screen')).toBeVisible();
    await button(page).click();
    const report = await saveReport(page);
    expect(report).toContain('Screen: A screen stopped working');
    expect(report).toMatch(/Errors on record: [1-9]/);
    await card(page).getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Go to start' }).click();
    await expect(page.getByTestId('build-new')).toBeVisible();
    await expect(page.getByTestId('build-tile')).toHaveCount(1);
  });

  test('no database on the device: there is still a report', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
    });
    await page.goto('./');
    await button(page).click();
    expect(await saveReport(page)).toContain("The error log on this device couldn't be read");
  });
});
