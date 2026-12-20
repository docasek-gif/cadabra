// Polish 1c: sketch planes in Cadabra Teen. Starting a sketch offers Top, Front, Right and
// "On a face…"; a sketch on each base plane is extruded and the part grows the right way;
// a sketch on a flat face of a block cuts through it; a curved face gets a friendly note;
// and a face sketch made after "Turn part" lands where the part was drawn.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { emptyTree } from '../../src/model/featureTree';
import { newProject, projectToFile } from '../../src/project/project';
import { circleSketch, extrude, rectSketch, teenTree } from '../helpers/teen';

test.setTimeout(180_000);

type Hook = NonNullable<Window['__cadabraTeen']>;
type Bounds = { min: number[]; max: number[] };
type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
const PI = Math.PI;

const hookReady = (page: Page) => page.waitForFunction(() => !!window.__cadabraTeen);
const volume = (page: Page) =>
  page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? -1);
const bounds = (page: Page) =>
  page.evaluate(() => (window.__cadabraTeen?.snapshot().model?.bounds ?? null) as Bounds | null);
const items = async (page: Page) => {
  await hookReady(page);
  return page.evaluate(() => (window.__cadabraTeen as Hook).tree().teen ?? []);
};
const mode = async (page: Page) => {
  await hookReady(page);
  return page.evaluate(() => (window.__cadabraTeen as Hook).mode());
};
const screenPoint = (page: Page, x: number, y: number, z: number) =>
  page.evaluate(([a, b, c]) => (window.__cadabraTeen as Hook).screenPoint(a!, b!, c!), [x, y, z]);
const sketchPoint = (page: Page, x: number, y: number) =>
  page.evaluate(([a, b]) => (window.__cadabraTeen as Hook).sketchPoint(a!, b!), [x, y]);

async function clickSketch(page: Page, x: number, y: number) {
  const p = await sketchPoint(page, x, y);
  expect(p).not.toBeNull();
  await page.mouse.click(p!.x, p!.y);
}

async function waitReady(page: Page) {
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status ?? null), {
      timeout: 90_000,
    })
    .toBe('ready');
}

/** An empty teen part, sizes in mm. */
async function newTeenPart(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await page.getByRole('group', { name: 'Units' }).getByRole('button', { name: 'mm' }).click();
  await waitReady(page);
}

/** Open a teen part from a file (teen mode, mm), and wait until it is shown. */
async function openPart(page: Page, tree: ReturnType<typeof emptyTree>) {
  await page.addInitScript(() =>
    localStorage.setItem(
      'cadabra.settings.v1',
      JSON.stringify({ mode: 'teen', unit: 'mm', printer: 'bambu-p1s', drawUnlocked: false }),
    ),
  );
  await page.goto('./');
  const text = projectToFile(newProject({ name: 'Planes', tree }));
  const file = {
    name: 'planes.cadabra',
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  } as FilePayload;
  await page.getByTestId('open-file').setInputFiles(file);
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
}

const BLOCK = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10));

const PLANES = [
  {
    plane: 'top',
    where: 'on the Top plane',
    // A 20 × 10 rectangle from (5, 5), pulled 7 mm out of the plane.
    box: { min: [5, 5, 0], max: [25, 15, 7] },
  },
  { plane: 'front', where: 'on the Front plane', box: { min: [5, -7, 5], max: [25, 0, 15] } },
  { plane: 'right', where: 'on the Right plane', box: { min: [0, 5, 5], max: [7, 25, 15] } },
] as const;

for (const p of PLANES) {
  test(`a sketch on the ${p.plane} plane, extruded, grows the right way`, async ({ page }) => {
    await newTeenPart(page);
    await page.getByTestId('tool-sketch').click();
    const panel = page.getByTestId('pick-panel');
    await expect(panel).toBeVisible();
    // The four choices, with plain hints; "On a face…" needs a part first.
    await expect(page.getByTestId('plane-top')).toContainText('Top');
    await expect(page.getByTestId('plane-front')).toContainText('Front');
    await expect(page.getByTestId('plane-right')).toContainText('Right');
    await expect(page.getByTestId('plane-face')).toContainText('On a face');
    await expect(page.getByTestId('plane-face')).toBeDisabled();
    await expect(page.getByTestId('plane-face')).toContainText('make a part first');

    await page.getByTestId(`plane-${p.plane}`).click();
    await expect.poll(() => mode(page)).toBe('sketch');
    await expect(page.getByTestId('where-chip')).toContainText(p.where);
    // The view looks straight at the plane: sketch x goes right, sketch y goes up, and both
    // are the same length on screen (seen square on).
    const o = (await sketchPoint(page, 0, 0))!;
    const x = (await sketchPoint(page, 10, 0))!;
    const y = (await sketchPoint(page, 0, 10))!;
    expect(x.x - o.x).toBeGreaterThan(5);
    expect(Math.abs(x.y - o.y)).toBeLessThan(0.5);
    expect(o.y - y.y).toBeGreaterThan(5);
    expect(Math.abs(y.x - o.x)).toBeLessThan(0.5);
    expect(x.x - o.x).toBeCloseTo(o.y - y.y, 0);

    await page.keyboard.press('r');
    await clickSketch(page, 5, 5);
    await clickSketch(page, 25, 15);
    await page.getByTestId('finish-sketch').click();
    await page.getByTestId('next-extrude').click();
    await page.getByTestId('depth').fill('7');
    await page.getByTestId('depth').press('Enter');
    await page.getByTestId('feature-ok').click();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeCloseTo(20 * 10 * 7, 0);
    const b = (await bounds(page))!;
    for (let i = 0; i < 3; i++) {
      expect(b.min[i]).toBeCloseTo(p.box.min[i]!, 3);
      expect(b.max[i]).toBeCloseTo(p.box.max[i]!, 3);
    }
    // The tree names the sketch's plane.
    const [sk] = await items(page);
    const tag = p.plane[0]!.toUpperCase() + p.plane.slice(1);
    await expect(page.getByTestId(`plane-tag-${sk!.id}`)).toHaveText(`· ${tag}`);
  });
}

test('"On a face…": a sketch on the front face of a block, cut through', async ({ page }) => {
  await openPart(page, BLOCK);
  await page.getByTestId('tool-sketch').click();
  await expect(page.getByTestId('plane-face')).toBeEnabled();
  await expect(page.getByTestId('plane-face')).toContainText('tap a flat face of the part');
  await page.getByTestId('plane-face').click();
  await expect(page.getByTestId('plane-face')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pick-chip')).toHaveText('Tap a flat face of the part');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const front = (await screenPoint(page, 20, 0, 5))!;
  await page.mouse.click(front.x, front.y);
  await expect.poll(() => mode(page)).toBe('sketch');
  await expect(page.getByTestId('where-chip')).toContainText('on a front face');
  // The face it sits on is shown.
  await expect(page.getByTestId('sketch-face')).toHaveCount(1);
  const list = await items(page);
  const sk = list[2] as { id: string; plane: { o: number[]; n: number[]; x: number[] } };
  expect(sk.plane.n).toEqual([0, -1, 0]);
  expect(sk.plane.x).toEqual([1, 0, 0]);
  expect(sk.plane.o).toEqual([0, 0, 0]);
  // Same axes as the Front plane: x = world X, up = world Z.
  const o = (await sketchPoint(page, 0, 0))!;
  const up = (await sketchPoint(page, 0, 10))!;
  expect(o.y - up.y).toBeGreaterThan(5);

  // A circle at (20, 5) on the face: x = 20 along the block, 5 mm up.
  await page.keyboard.press('c');
  await clickSketch(page, 20, 5);
  await clickSketch(page, 23, 5);
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-cut').click();
  await expect(page.getByTestId('choice-through')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('feature-ok').click();
  const circle = ((await items(page))[2] as { entities: { r: number }[] }).entities[0]!;
  expect(circle.r).toBeGreaterThan(1);
  // Through all: the hole runs the whole 30 mm depth of the block, front to back.
  await expect
    .poll(() => volume(page), { timeout: 90_000 })
    .toBeCloseTo(40 * 30 * 10 - PI * circle.r * circle.r * 30, 0);
  await expect(page.getByTestId(`plane-tag-${sk.id}`)).toHaveText('· front face');
  // Looking from the front, the hole is a gap; beside it is solid.
  await page.getByRole('button', { name: 'Front', exact: true }).click();
  const hits = (q: { x: number; y: number }) =>
    page.evaluate(([px, py]) => (window.__cadabraTeen as Hook).hitsModel(px!, py!), [q.x, q.y]);
  const hole = (await screenPoint(page, 20, 0, 5))!;
  await expect.poll(() => hits(hole)).toBe(false);
  expect(await hits((await screenPoint(page, 5, 0, 5))!)).toBe(true);
});

test('tapping a curved face says so, and nothing is added', async ({ page }) => {
  await openPart(page, teenTree(circleSketch('s1', 0, 0, 10), extrude('x1', 's1', 20)));
  await page.getByTestId('tool-sketch').click();
  await page.getByTestId('plane-face').click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  // The side of the tube, turned a little toward the camera (front right).
  const a = -PI / 3;
  const side = (await screenPoint(page, 9.95 * Math.cos(a), 9.95 * Math.sin(a), 10))!;
  expect(
    await page.evaluate(
      ([px, py]) => (window.__cadabraTeen as Hook).hitsModel(px!, py!),
      [side.x, side.y],
    ),
  ).toBe(true);
  await page.mouse.click(side.x, side.y);
  await expect(page.getByTestId('pick-panel').getByRole('alert')).toContainText(
    'That face is curved',
  );
  await expect(page.getByTestId('pick-panel').getByRole('alert')).toContainText(
    'Tap a flat face, or pick Top, Front or Right',
  );
  expect(await mode(page)).toBe('pick');
  expect(await items(page)).toHaveLength(2);
  // The flat top of the tube still works.
  const top = (await screenPoint(page, 0, 0, 20))!;
  await page.mouse.click(top.x, top.y);
  await expect.poll(() => mode(page)).toBe('sketch');
  await expect(page.getByTestId('where-chip')).toContainText('on a top face');
});

test('after Turn part, a sketch on a face lands where the part was drawn', async ({ page }) => {
  await openPart(page, BLOCK);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.getByTestId('turn-part').getByTestId('lay-down').click();
  await expect(page.getByTestId('turn-value-x')).toHaveText('90°');
  // Check tab: the part is shown turned (30 mm tall).
  await expect
    .poll(async () => {
      const b = await bounds(page);
      return b ? b.max[2]! - b.min[2]! : 0;
    })
    .toBeCloseTo(30, 2);
  // Features tab: shown as drawn again (10 mm tall), and its top face holds the sketch.
  await page.getByRole('button', { name: 'Features', exact: true }).click();
  await expect
    .poll(async () => {
      const b = await bounds(page);
      return b ? b.max[2]! - b.min[2]! : 0;
    })
    .toBeCloseTo(10, 2);
  await page.getByTestId('tool-sketch').click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const top = (await screenPoint(page, 20, 15, 10))!;
  await page.mouse.click(top.x, top.y);
  await expect.poll(() => mode(page)).toBe('sketch');
  const sk = (await items(page))[2] as { plane: { o: number[]; n: number[] } };
  expect(sk.plane.o).toEqual([0, 0, 10]);
  expect(sk.plane.n).toEqual([0, 0, 1]);
  // A circle cut through the top, then the part turned in the files: same volume as unturned.
  await page.keyboard.press('c');
  await clickSketch(page, 20, 15);
  await clickSketch(page, 24, 15);
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-cut').click();
  await page.getByTestId('feature-ok').click();
  const circle = ((await items(page))[2] as { entities: { r: number }[] }).entities[0]!;
  const want = 40 * 30 * 10 - PI * circle.r * circle.r * 10;
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeCloseTo(want, 0);
  expect(await page.evaluate(() => (window.__cadabraTeen as Hook).tree().turn)).toEqual({
    x: 90,
    y: 0,
    z: 0,
  });
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect
    .poll(async () => {
      const b = await bounds(page);
      return b ? b.max[2]! - b.min[2]! : 0;
    })
    .toBeCloseTo(30, 2);
  expect(await volume(page)).toBeCloseTo(want, 0);
});
