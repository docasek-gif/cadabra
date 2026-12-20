// Turning shapes (Polish 1b): the kid "Turn" rows and "Lay it down", one undo step per tap,
// saved through a reload, the printed file flat on the plate; a turned tube with a hole
// still cuts; teen mode's "Turn part" in the Check tab, and its export.
import type { Download, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { cylinder, type Feature } from '../../src/model/featureTree';
import { featureCenter } from '../../src/model/geometry';
import { newProject, projectToFile } from '../../src/project/project';
import { bounds, edgeCheck, parseStl } from '../helpers/printFiles';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(180_000);

const IN = 25.4;
type Teen = NonNullable<Window['__cadabraTeen']>;
type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
const fileOf = (name: string, text: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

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

const kidModel = (page: Page) =>
  page.evaluate(() => {
    const m = window.__cadabraWs?.snapshot().model;
    return m ? { volume: m.volume, bounds: m.bounds } : null;
  });
const kidRot = (page: Page) =>
  page.evaluate(() => {
    const f = window.__cadabraWs?.tree().features[0];
    return f ? (f.rot ?? null) : undefined;
  });
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

test('kid: turn a box, undo a tap, lay it down, reload, and print it flat', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('add-box').click();
  // Make it 2 in tall so turning it shows.
  for (let i = 0; i < 4; i++) await press(page, 'Tall bigger');
  await expect(page.getByTestId('value-tall')).toHaveText('2 in');
  await expect
    .poll(async () => (await kidModel(page))?.bounds?.max[2] ?? 0, { timeout: 90_000 })
    .toBeCloseTo(2 * IN, 3);
  await expect(page.getByTestId('handle-top').locator('.handle-dot')).toBeVisible();

  // Turn opens the rows in place of the sizes and colors.
  await page.getByTestId('turn-button').click();
  await expect(page.getByTestId('turn-box')).toBeVisible();
  await expect(page.getByTestId('row-tall')).toHaveCount(0);
  for (let i = 0; i < 3; i++) await press(page, 'Tip forward');
  await expect(page.getByTestId('turn-value-x')).toHaveText('45°');
  expect(await kidRot(page)).toEqual({ x: 45, y: 0, z: 0 });
  // The model changes: standing on an edge it is (1 + 2) in × cos 45° tall, same volume.
  const tipped = (1 + 2) * IN * Math.SQRT1_2;
  await expect
    .poll(async () => (await kidModel(page))?.bounds?.max[2] ?? 0, { timeout: 60_000 })
    .toBeCloseTo(tipped, 2);
  const m = await kidModel(page);
  expect(m!.volume).toBeCloseTo(IN * IN * 2 * IN, 0);
  expect(m!.bounds!.min[2]).toBeCloseTo(0, 3); // still on the floor
  // The top and side dots are hidden on a turned shape; the lift dot stays.
  await expect(page.getByTestId('handle-top')).toHaveCount(0);
  await expect(page.getByTestId('handle-side')).toHaveCount(0);
  await expect(page.getByTestId('handle-lift').locator('.handle-dot')).toBeVisible();

  // One tap = one undo step.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('turn-value-x')).toHaveText('30°');
  expect(await kidRot(page)).toEqual({ x: 30, y: 0, z: 0 });

  // Lay it down: the next quarter turn (90°), on its side on the floor.
  await expect(page.getByTestId('lay-down')).toHaveText('Lay it down');
  await page.getByTestId('lay-down').click();
  await expect(page.getByTestId('turn-value-x')).toHaveText('90°');
  await expect(page.getByTestId('lay-down')).toHaveText('Stand it up');
  await expect
    .poll(async () => (await kidModel(page))?.bounds?.max[2] ?? 0, { timeout: 60_000 })
    .toBeCloseTo(IN, 3);

  // Saved: it comes back turned after a reload.
  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect.poll(() => kidRot(page), { timeout: 30_000 }).toEqual({ x: 90, y: 0, z: 0 });
  await expect
    .poll(async () => (await kidModel(page))?.bounds?.max[2] ?? 0, { timeout: 90_000 })
    .toBeCloseTo(IN, 3);

  // The printed file: flat on the plate, the laid-down size.
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-sheet')).toBeVisible();
  await expect(page.getByTestId('print-ready')).toBeVisible({ timeout: 60_000 });
  const download = page.waitForEvent('download');
  await page.getByTestId('save-stl').click();
  const { mesh } = parseStl(await bytesOf(await download));
  const b = bounds(mesh);
  expect(b.min[2]).toBe(0);
  expect(b.max[2]).toBeCloseTo(IN, 3);
  expect(b.max[1]! - b.min[1]!).toBeCloseTo(2 * IN, 3);
  expect(b.center[0]).toBeCloseTo(128, 2);
  const e = edgeCheck(mesh, 1e-4);
  expect(e.open).toBe(0);
  expect(e.overused).toBe(0);
});

test('kid: a turned tube with a hole still cuts, and Straighten undoes the turn', async ({
  page,
}) => {
  const rot = { x: 30, y: 0, z: 45 };
  const solid = cylinder({ name: 'Tube', diameter: 2 * IN, height: 2 * IN, rot });
  const hole0 = cylinder({ name: 'Inside', diameter: IN, height: 2.5 * IN, mode: 'hole', rot });
  const dz = featureCenter(solid).z - featureCenter(hole0).z;
  const hole: Feature = { ...hole0, position: { ...hole0.position, z: hole0.position.z + dz } };
  await page.goto('./');
  const p = newProject({ name: 'Turned tube', tree: { version: 1, features: [solid, hole] } });
  await page.getByTestId('open-file').setInputFiles(fileOf('t.cadabra', projectToFile(p)));
  await expect(page.getByTestId('workspace')).toBeVisible();
  const want = Math.PI * (IN * IN - (IN / 2) ** 2) * 2 * IN;
  await expect
    .poll(async () => (await kidModel(page))?.volume ?? -1, { timeout: 90_000 })
    .toBeCloseTo(want, 0);

  // The hole's chip opens its panel; its turn shows in the Turn rows.
  await page.getByTestId('chip').filter({ hasText: 'Inside' }).click();
  await page.getByTestId('turn-button').click();
  await expect(page.getByTestId('turn-value-x')).toHaveText('30°');
  await expect(page.getByTestId('turn-value-z')).toHaveText('45°');
  // Straighten the hole: it stands up again, off the tube's axis, so it cuts differently.
  await page.getByTestId('straighten').click();
  await expect(page.getByTestId('turn-value-x')).toHaveText('0°');
  await expect(page.getByTestId('straighten')).toBeDisabled();
  await expect
    .poll(async () => (await kidModel(page))?.volume ?? -1, { timeout: 60_000 })
    .not.toBeCloseTo(want, 0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect
    .poll(async () => (await kidModel(page))?.volume ?? -1, { timeout: 60_000 })
    .toBeCloseTo(want, 0);
  // Done closes the rows: sizes and colors are back.
  await page.getByTestId('turn-done').click();
  await expect(page.getByTestId('row-wide')).toBeVisible();
  await expect(page.getByTestId('turn-box')).toHaveCount(0);
});

test('teen: turn the part in the Check tab and export it lying down', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await page.getByRole('group', { name: 'Units' }).getByRole('button', { name: 'mm' }).click();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status ?? null), {
      timeout: 90_000,
    })
    .toBe('ready');
  // A 40 × 30 × 10 mm block from the teen tools (sizes typed).
  await page.getByTestId('tool-sketch').click();
  await page.getByTestId('plane-top').click();
  await page.getByTestId('tool-rect').click();
  const at = async (x: number, y: number) => {
    const s = await page.evaluate(
      ([px, py]) => (window.__cadabraTeen as Teen).sketchPoint(px!, py!),
      [x, y],
    );
    await page.mouse.click(s!.x, s!.y);
  };
  await at(0, 0);
  await at(37, 26);
  const ents = await page.evaluate(
    () =>
      ((window.__cadabraTeen as Teen).tree().teen![0] as { entities: { id: string }[] }).entities,
  );
  for (const [id, v] of [
    [ents[0]!.id, '40'],
    [ents[1]!.id, '30'],
  ] as const) {
    await page.getByTestId(`missing-${id}`).dispatchEvent('pointerdown');
    await page.getByTestId('size-len').fill(v);
    await page.getByTestId('size-len').press('Enter');
  }
  await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-extrude').click();
  await page.getByTestId('depth').fill('10');
  await page.getByTestId('depth').press('Enter');
  await page.getByTestId('feature-ok').click();
  const teenModel = () =>
    page.evaluate(() => {
      const m = window.__cadabraTeen?.snapshot().model;
      return m ? { volume: m.volume, h: m.bounds ? m.bounds.max[2] - m.bounds.min[2] : 0 } : null;
    });
  await expect
    .poll(async () => (await teenModel())?.volume ?? -1, { timeout: 90_000 })
    .toBeCloseTo(12000, 0);

  // Check tab: Turn part, Lay it down → tipped forward 90°: 30 mm tall, same volume.
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByTestId('turn-part')).toBeVisible();
  await page.getByTestId('turn-part').getByTestId('lay-down').click();
  await expect(page.getByTestId('turn-value-x')).toHaveText('90°');
  await expect
    .poll(async () => (await teenModel())?.h ?? 0, { timeout: 60_000 })
    .toBeCloseTo(30, 2);
  expect((await teenModel())!.volume).toBeCloseTo(12000, 0);
  await expect(page.getByTestId('check-size')).toContainText('30 mm', { timeout: 60_000 });
  // Saved as part of the build (an undo step).
  expect(await page.evaluate(() => (window.__cadabraTeen as Teen).tree().turn)).toEqual({
    x: 90,
    y: 0,
    z: 0,
  });

  // The file lies the same way.
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-ready')).toBeVisible({ timeout: 60_000 });
  const download = page.waitForEvent('download');
  await page.getByTestId('save-stl').click();
  const { mesh } = parseStl(await bytesOf(await download));
  const b = bounds(mesh);
  expect(b.min[2]).toBe(0);
  expect(b.max[2]).toBeCloseTo(30, 3);
  expect(b.max[1]! - b.min[1]!).toBeCloseTo(10, 3);
  await page.getByRole('button', { name: 'Close' }).first().click();

  // Back on the Features tab the part is shown as built (its own frame, for sketching).
  await page.getByRole('button', { name: 'Features', exact: true }).click();
  await expect
    .poll(async () => (await teenModel())?.h ?? 0, { timeout: 60_000 })
    .toBeCloseTo(10, 2);
  // Undo takes the turn away.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect
    .poll(() => page.evaluate(() => (window.__cadabraTeen as Teen).tree().turn ?? null))
    .toBeNull();
});
