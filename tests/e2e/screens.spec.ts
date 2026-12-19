// Screenshots of each screen, saved into docs/screenshots/ (npm run screens).
// Not part of the normal test run, so ordinary runs never rewrite the images.
import { expect, test } from '@playwright/test';
import { box, emptyTree, sphere } from '../../src/model/featureTree';
import { pencilCup } from '../../src/model/samples';
import { newProject, projectToFile } from '../../src/project/project';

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

// ---- Milestone 4: kid workspace ----

type FilePayload = Exclude<
  Parameters<import('@playwright/test').Page['setInputFiles']>[1],
  string | string[]
>;
const fileOf = (name: string, text: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

async function openFile(
  page: import('@playwright/test').Page,
  name: string,
  tree: ReturnType<typeof emptyTree>,
) {
  const p = newProject({ name, tree });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('workspace')).toBeVisible();
}

test('M4 home with builds', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await openFile(page, 'Robot box', {
    version: 1,
    features: [box({ name: 'Body', color: 'orange' })],
  });
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('build-tile')).toHaveCount(2);
  await page.screenshot(shot('m4-home'));
});

test('M4 workspace: pencil cup, inner tube selected as a hole', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.getByTestId('chip').filter({ hasText: 'Inside' }).click();
  await page.waitForTimeout(500);
  await page.screenshot(shot('m4-workspace-hole-selected'));
});

test('M4 workspace: nothing selected', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot(shot('m4-workspace-nothing-selected'));
});

test('M4 settings and About', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('about')).toBeVisible();
  await page.screenshot(shot('m4-settings-about'));
});

// ---- Milestone 5: printing ----

async function openPencilCup(page: import('@playwright/test').Page) {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(500);
}

test('M5 workspace: Ready to print badge', async ({ page }) => {
  await openPencilCup(page);
  await page.screenshot(shot('m5-workspace-ready'));
});

test('M5 print screen: good model', async ({ page }) => {
  await openPencilCup(page);
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-ready')).toBeVisible();
  await page.screenshot(shot('m5-print-good'));
});

test('M5 workspace and print screen: floating ball warning', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Floating ball', {
    version: 1,
    features: [
      box({ id: 'base', name: 'Base', size: { x: 50.8, y: 50.8, z: 12.7 } }),
      sphere({
        id: 'ball',
        name: 'Ball',
        diameter: 25.4,
        color: 'orange',
        position: { x: 0, y: 0, z: 50.8 },
      }),
    ],
  });
  await expect(page.getByTestId('badge-warn')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot(shot('m5-workspace-warning'));
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-issue')).toBeVisible();
  await page.screenshot(shot('m5-print-warning'));
});

test('M5 settings: printer', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('printer-bambu-p1s')).toBeVisible();
  await page.screenshot(shot('m5-settings-printer'));
});
