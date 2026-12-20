// "Stick to a face" (Polish 1d), kid mode: select a box, press Stick, tap the side of a tube:
// the box goes onto it (turned to face out), joins it (Ready to print), Undo puts it back and
// a reload keeps it; a word stuck to a tube reads around it; tapping empty space stops
// sticking; with only one shape a kind note says why nothing happens.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { box, cylinder, text, type Feature } from '../../src/model/featureTree';
import { newProject, projectToFile } from '../../src/project/project';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(180_000);

const IN = 25.4;
type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
const fileOf = (name: string, body: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(body),
  }) as FilePayload;

async function openBuild(page: Page, name: string, features: Feature[]) {
  await page.goto('./');
  const p = newProject({ name, tree: { version: 1, features } });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('workspace')).toBeVisible();
  await waitForModel(page);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(400);
}

const modelVolume = (page: Page) =>
  page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0);

async function waitForModel(page: Page) {
  await expect.poll(() => modelVolume(page), { timeout: 90_000 }).toBeGreaterThan(0);
}

const featureOf = (page: Page, id: string) =>
  page.evaluate((i) => window.__cadabraWs?.tree().features.find((f) => f.id === i) ?? null, id);

/** Page coordinates of a point on a tube's round side (standing at the origin). */
async function tubeSide(page: Page, radius: number, deg: number, z: number) {
  const a = (deg * Math.PI) / 180;
  const p = await page.evaluate(
    ([x, y, h]) => window.__cadabraWs?.screenPoint(x!, y!, h!) ?? null,
    [radius * Math.cos(a), radius * Math.sin(a), z],
  );
  if (!p) throw new Error('no screen point');
  return p;
}

const tube = (diameter: number) =>
  cylinder({ id: 'tube', name: 'Tube', color: 'green', diameter, height: 2 * IN });

test('kid: stick a box to the side of a tube, undo it, and keep it after a reload', async ({
  page,
}) => {
  const cube = box({
    id: 'cube',
    name: 'Box',
    color: 'orange',
    position: { x: 2 * IN, y: 0, z: 0 },
  });
  await openBuild(page, 'Sticky', [tube(1.5 * IN), cube]);
  const before = await modelVolume(page);

  await page.getByTestId('chip').filter({ hasText: 'Box' }).click();
  await expect(page.getByTestId('stick-hint')).toHaveCount(0);
  await page.getByTestId('stick-button').click();
  await expect(page.getByTestId('stick-button')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('stick-hint')).toHaveText('Tap where it should stick');

  // The tube's side that faces us, halfway up.
  const spot = await tubeSide(page, 0.75 * IN, -60, IN);
  await page.mouse.click(spot.x, spot.y);

  // The box went onto the tube: turned to face out at -60° (15° steps), its middle half an
  // inch further out (less the small sink), still the selected shape, Stick finished.
  await expect.poll(async () => (await featureOf(page, 'cube'))?.rot ?? null).not.toBeNull();
  const stuck = (await featureOf(page, 'cube'))!;
  expect(stuck.rot).toEqual({ x: 90, y: 0, z: 30 });
  await expect(page.getByTestId('stick-hint')).toHaveCount(0);
  await expect(page.getByTestId('stick-button')).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__cadabraWs?.selectedId())).toBe('cube');
  // It joins the tube: one piece, ready to print.
  await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 60_000 });
  // The joined model is a little smaller than the two apart (the box sinks in a hair).
  await expect.poll(() => modelVolume(page), { timeout: 60_000 }).toBeLessThan(before - 1);

  // Undo puts the box back where it was; Redo sticks it again.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => featureOf(page, 'cube')).toEqual(cube);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect.poll(() => featureOf(page, 'cube')).toEqual(stuck);

  // A reload keeps it (saved and journaled like every change).
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__cadabraWs !== undefined)).toBe(true);
  await expect.poll(() => featureOf(page, 'cube'), { timeout: 30_000 }).toEqual(stuck);
  await waitForModel(page);
});

test('kid: a word stuck to the side of a big tube reads around it', async ({ page }) => {
  const word = text({ id: 'word', color: 'pink', text: 'Hi', position: { x: 4 * IN, y: 0, z: 0 } });
  await openBuild(page, 'Word on a tube', [tube(3 * IN), word]);
  await page.getByTestId('chip').filter({ hasText: 'Hi' }).click();
  await page.getByTestId('stick-button').click();
  const spot = await tubeSide(page, 1.5 * IN, -60, IN);
  await page.mouse.click(spot.x, spot.y);
  await expect.poll(async () => (await featureOf(page, 'word'))?.rot ?? null).not.toBeNull();
  // Standing up on the tube's side, facing out at -60°, letters upright.
  expect((await featureOf(page, 'word'))!.rot).toEqual({ x: 90, y: 0, z: 30 });
  await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('badge-warn')).toHaveCount(0);
});

test('kid: tapping empty space stops sticking; one shape alone gets a kind note', async ({
  page,
}) => {
  const cube = box({
    id: 'cube',
    name: 'Box',
    color: 'orange',
    position: { x: 2 * IN, y: 0, z: 0 },
  });
  await openBuild(page, 'Not sticky', [tube(IN), cube]);
  await page.getByTestId('chip').filter({ hasText: 'Box' }).click();

  // Pressing Stick again stops it.
  await page.getByTestId('stick-button').click();
  await expect(page.getByTestId('stick-hint')).toBeVisible();
  await page.getByTestId('stick-button').click();
  await expect(page.getByTestId('stick-hint')).toHaveCount(0);

  // Tapping empty space stops it; nothing moves and the box stays selected.
  await page.getByTestId('stick-button').click();
  await expect(page.getByTestId('stick-hint')).toBeVisible();
  const stage = (await page.locator('.ws-stage').boundingBox())!;
  await page.mouse.click(stage.x + 40, stage.y + 40);
  await expect(page.getByTestId('stick-hint')).toHaveCount(0);
  expect(await featureOf(page, 'cube')).toEqual(cube);
  expect(await page.evaluate(() => window.__cadabraWs?.selectedId())).toBe('cube');
  await expect(page.getByTestId('props-name')).toHaveText('Box');

  // Tapping the box itself: a note, and it keeps waiting for another shape.
  await page.getByTestId('stick-button').click();
  const c = await page.evaluate(() => window.__cadabraWs?.shapeCenter('cube') ?? null);
  await page.mouse.click(c!.x, c!.y);
  await expect(page.getByTestId('stick-hint')).toHaveText(/a different shape/);
  expect(await featureOf(page, 'cube')).toEqual(cube);

  // Only one shape: nothing to stick to.
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByTestId('chip').filter({ hasText: 'Tube' }).click();
  await page.getByTestId('stick-button').click();
  await expect(page.getByTestId('stick-hint')).toHaveText(/Add another shape first/);
  await expect(page.getByTestId('stick-button')).toHaveAttribute('aria-pressed', 'false');
});
