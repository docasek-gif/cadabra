// Printing: the Ready badge, the print screen, the warnings, and the saved STL / 3MF files.
import type { Download, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { box, cylinder, sphere, type Feature } from '../../src/model/featureTree';
import { pencilCup } from '../../src/model/samples';
import { newProject, projectToFile } from '../../src/project/project';
import { bounds, edgeCheck, parse3mf, parseStl, readStoredZip } from '../helpers/printFiles';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(150_000);

type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
const fileOf = (name: string, text: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

async function openBuild(page: Page, name: string, features: Feature[]) {
  const p = newProject({ name, tree: { version: 1, features } });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('workspace')).toBeVisible();
}

async function bytesOf(d: Download): Promise<Uint8Array> {
  const stream = (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>;
  const chunks: Uint8Array[] = [];
  for await (const c of stream) chunks.push(c);
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

async function openPrint(page: Page) {
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-sheet')).toBeVisible();
}

async function saveAs(page: Page, which: 'stl' | '3mf') {
  const download = page.waitForEvent('download');
  await page.getByTestId(`save-${which}`).click();
  return download;
}

test('a good build shows Ready to print and saves an STL and a 3MF', async ({ page }) => {
  await page.goto('./');
  await openBuild(page, 'Pencil cup', pencilCup().features);
  await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('badge-ready')).toContainText('Fits Bambu P1S');

  await openPrint(page);
  await expect(page.getByTestId('print-ready')).toBeVisible();
  await expect(page.getByTestId('print-issue')).toHaveCount(0);
  await expect(page.getByTestId('plate-caption')).toContainText('Bambu P1S');

  const stlDownload = await saveAs(page, 'stl');
  expect(stlDownload.suggestedFilename()).toMatch(/^Pencil[ _]cup\.stl$/);
  const stl = await bytesOf(stlDownload);
  expect(stl.length).toBeGreaterThan(1000);
  const { triangleCount, mesh } = parseStl(stl);
  expect(triangleCount).toBeGreaterThan(100);
  const sb = bounds(mesh);
  expect(sb.min[2]).toBe(0);
  expect(sb.center[0]).toBeCloseTo(128, 2);
  expect(sb.center[1]).toBeCloseTo(128, 2);
  expect(edgeCheck(mesh)).toMatchObject({ open: 0, overused: 0 });
  await expect(page.getByTestId('print-saved')).toContainText('Pencil cup.stl');

  const mfDownload = await saveAs(page, '3mf');
  expect(mfDownload.suggestedFilename()).toMatch(/^Pencil[ _]cup\.3mf$/);
  const mf = await bytesOf(mfDownload);
  expect(mf.length).toBeGreaterThan(1000);
  const files = readStoredZip(mf);
  expect(files.has('[Content_Types].xml')).toBe(true);
  expect(files.has('3D/3dmodel.model')).toBe(true);
  const model = parse3mf(new TextDecoder().decode(files.get('3D/3dmodel.model')));
  expect(model.unit).toBe('millimeter');
  expect(model.mesh.triangles.length / 3).toBe(triangleCount);
  expect(bounds(model.mesh).min[2]).toBe(0);
});

test('a model that is too big shows a warning, and still can be saved', async ({ page }) => {
  await page.goto('./');
  await openBuild(page, 'Huge', [box({ id: 'big', size: { x: 300, y: 40, z: 40 } })]);
  await expect(page.getByTestId('badge-warn')).toBeVisible({ timeout: 90_000 });
  await openPrint(page);
  await expect(page.getByTestId('print-issue')).toHaveCount(1);
  await expect(page.getByTestId('print-issue')).toHaveAttribute('data-kind', 'too-big');
  await expect(page.getByTestId('print-ready')).toHaveCount(0);
  // "Show me" selects the shape and closes the sheet.
  await page.getByRole('button', { name: 'Show me' }).click();
  await expect(page.getByTestId('print-sheet')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__cadabraWs?.selectedId())).toBe('big');
  // Warnings do not block saving.
  await openPrint(page);
  const d = await saveAs(page, 'stl');
  expect((await bytesOf(d)).length).toBeGreaterThan(84);
});

test('a floating part shows a warning', async ({ page }) => {
  await page.goto('./');
  await openBuild(page, 'Floaty', [
    box({ id: 'base', size: { x: 30, y: 30, z: 10 } }),
    sphere({ id: 'ball', diameter: 10, position: { x: 0, y: 0, z: 40 } }),
  ]);
  await expect(page.getByTestId('badge-warn')).toBeVisible({ timeout: 90_000 });
  await openPrint(page);
  await expect(page.getByTestId('print-issue')).toHaveAttribute('data-kind', 'floating');
});

test('a very thin wall shows a warning', async ({ page }) => {
  await page.goto('./');
  await openBuild(page, 'Thin', [
    cylinder({ id: 'outer', diameter: 40, height: 40 }),
    cylinder({ mode: 'hole', diameter: 39, height: 40, position: { x: 0, y: 0, z: 3 } }),
  ]);
  await expect(page.getByTestId('badge-warn')).toBeVisible({ timeout: 90_000 });
  await openPrint(page);
  await expect(page.getByTestId('print-issue')).toHaveAttribute('data-kind', 'thin');
});

test('an empty build has nothing to print', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('badge-ready')).toHaveCount(0);
  await expect(page.getByTestId('badge-warn')).toHaveCount(0);
  await openPrint(page);
  await expect(page.getByTestId('print-issue')).toContainText('Nothing to print yet');
  await expect(page.getByTestId('save-stl')).toBeDisabled();
  await expect(page.getByTestId('save-3mf')).toBeDisabled();
});

test('the printer can be chosen in Settings and shows on the print screen', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('printer-bambu-p1s')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('printer-bambu-a1-mini').click();
  await page.getByRole('button', { name: 'Close' }).click();
  await openBuild(page, 'Cup', pencilCup().features);
  await expect(page.getByTestId('badge-ready')).toContainText('Bambu A1 mini', { timeout: 90_000 });
});

test('saving works offline after the first load', async ({ page, context }) => {
  await page.goto('./');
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
  await openBuild(page, 'Offline cup', pencilCup().features);
  await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 90_000 });
  await openPrint(page);
  const stl = await bytesOf(await saveAs(page, 'stl'));
  expect(parseStl(stl).triangleCount).toBeGreaterThan(100);
  const mf = await bytesOf(await saveAs(page, '3mf'));
  expect(readStoredZip(mf).has('3D/3dmodel.model')).toBe(true);
});
