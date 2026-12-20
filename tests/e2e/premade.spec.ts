// Polish 1a: ready-made flat shapes (kid Draw and the teen sketch).
import type { Page } from '@playwright/test';
import { expect, test, unlockDraw } from './fixtures';
import type { Feature, OutlineFeature } from '../../src/model/featureTree';
import { bounds2, flatten } from '../../src/model/outline';

test.setTimeout(150_000);

type Hook = NonNullable<Window['__cadabraWs']>;
const hookReady = (page: Page) => page.waitForFunction(() => !!window.__cadabraWs);
const features = async (page: Page) => {
  await hookReady(page);
  return (await page.evaluate(() => (window.__cadabraWs as Hook).tree().features)) as Feature[];
};
const outlines = async (page: Page) =>
  (await features(page)).filter((f): f is OutlineFeature => f.kind === 'outline');
const volume = (page: Page) =>
  page.evaluate(() => {
    const m = (window.__cadabraWs as Hook | undefined)?.snapshot();
    return m?.model ? m.model.volume : -1;
  });
const widthOf = (f: OutlineFeature) => {
  const b = bounds2(flatten(f.shape));
  return b.maxX - b.minX;
};

async function newBuild(page: Page) {
  await unlockDraw(page);
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
}
async function openDraw(page: Page) {
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('draw-mode')).toBeVisible();
  await expect(page.getByTestId('draw-canvas')).toBeVisible();
}
async function mmToPage(page: Page, x: number, y: number) {
  const r = (await page.getByTestId('draw-canvas').boundingBox())!;
  const scale = Math.min(r.width, r.height) / (8 * 25.4);
  return { x: r.x + r.width / 2 + x * scale, y: r.y + r.height / 2 - y * scale };
}
async function tap(page: Page, x: number, y: number) {
  const p = await mmToPage(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.up();
}

const IN = 25.4;

test.describe('kid Draw: ready-made shapes', () => {
  test('place a hexagon, drag it bigger, pull it up, undo, reload: it is still there', async ({
    page,
  }) => {
    await newBuild(page);
    await openDraw(page);
    await page.getByTestId('tool-shapes').click();
    // Six big icons, each at least 48 px.
    for (const k of ['triangle', 'square', 'rectangle', 'pentagon', 'hexagon', 'octagon']) {
      const box = (await page.getByTestId(`shape-${k}`).boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(48);
      expect(box.height).toBeGreaterThanOrEqual(48);
    }
    await page.getByTestId('shape-hexagon').click();
    await expect.poll(async () => (await outlines(page)).length).toBe(1);
    const placed = (await outlines(page))[0]!;
    expect(widthOf(placed)).toBeCloseTo(2 * IN, 1); // 2 in across
    expect(placed.shape.type).toBe('path');
    await expect(page.getByTestId('draw-note')).toContainText('Shape placed');
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(5000);
    // hexagon: area = 3√3/2 · R², R = 1 in; pulled up ½ in
    const v0 = await volume(page);
    expect(v0).toBeCloseTo(((3 * Math.sqrt(3)) / 2) * IN * IN * (IN / 2), -2);

    // Drag the size dot to 50 mm right of the middle: 100 mm across, snaps to 4 in (101.6 mm).
    const handle = (await page.locator('.size-handle').boundingBox())!;
    const a = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    const to = await mmToPage(page, 50, 0);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + to.x) / 2, a.y, { steps: 4 });
    await page.mouse.move(to.x, a.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => widthOf((await outlines(page))[0]!)).toBeCloseTo(4 * IN, 0);
    const w = widthOf((await outlines(page))[0]!);
    expect(Math.round((w / (IN / 4)) * 100) / 100).toBe(16); // a whole number of quarter inches
    await expect.poll(() => volume(page), { timeout: 30_000 }).toBeGreaterThan(v0 * 3.5);

    // Pull it up: thicker.
    await page.getByTestId('pull-plus').click();
    expect(((await outlines(page))[0] as OutlineFeature).height).toBeCloseTo(IN * 0.75, 3);
    await expect.poll(() => volume(page)).toBeGreaterThan(v0 * 5);

    // Undo goes back one step at a time: thickness, then the whole drag in ONE step, then placing.
    await page.getByTestId('draw-undo').click();
    expect(((await outlines(page))[0] as OutlineFeature).height).toBeCloseTo(IN / 2, 3);
    expect(widthOf((await outlines(page))[0]!)).toBeCloseTo(4 * IN, 0);
    await page.getByTestId('draw-undo').click();
    expect(widthOf((await outlines(page))[0]!)).toBeCloseTo(2 * IN, 1);
    await page.getByTestId('draw-undo').click();
    expect(await outlines(page)).toHaveLength(0);
    // Redo-free check: place again, resize, reload.
    await page.getByTestId('shape-hexagon').click();
    await expect.poll(async () => (await outlines(page)).length).toBe(1);
    const h2 = (await page.locator('.size-handle').boundingBox())!;
    const b = { x: h2.x + h2.width / 2, y: h2.y + h2.height / 2 };
    const to2 = await mmToPage(page, 38.1, 0);
    await page.mouse.move(b.x, b.y);
    await page.mouse.down();
    await page.mouse.move(to2.x, b.y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => widthOf((await outlines(page))[0]!)).toBeCloseTo(3 * IN, 0);
    await page.waitForTimeout(400);
    await page.reload();
    await expect(page.getByTestId('draw-mode')).toBeVisible();
    await expect.poll(async () => (await outlines(page)).length).toBe(1);
    expect(widthOf((await outlines(page))[0]!)).toBeCloseTo(3 * IN, 0);
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(5000);
  });

  test('each shape can be placed and swapped for another', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await page.getByTestId('tool-shapes').click();
    await page.getByTestId('shape-triangle').click();
    await expect.poll(async () => (await outlines(page)).length).toBe(1);
    const id = (await outlines(page))[0]!.id;
    for (const [k, corners] of [
      ['square', 4],
      ['rectangle', 4],
      ['pentagon', 5],
      ['octagon', 8],
      ['triangle', 3],
    ] as const) {
      await page.getByTestId(`shape-${k}`).click();
      await expect
        .poll(async () => {
          const o = (await outlines(page))[0]!;
          return o.shape.type === 'path' ? o.shape.segs.length : -1;
        })
        .toBe(corners);
      expect((await outlines(page))[0]!.id).toBe(id); // the same shape, swapped
      expect(await outlines(page)).toHaveLength(1);
    }
  });

  test('a shape is refused kindly while a drawing is in progress', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await tap(page, -30, -30);
    await tap(page, 30, -30);
    await expect(page.getByTestId('node-1')).toBeVisible();
    await page.getByTestId('tool-shapes').click();
    await page.getByTestId('shape-hexagon').click();
    await expect(page.getByTestId('draw-note')).toContainText('Tap Start over');
    expect(await outlines(page)).toHaveLength(0);
    // the drawing is still there
    await expect(page.getByTestId('node-0')).toBeVisible();
    await expect(page.getByTestId('node-1')).toBeVisible();
    const d = await page.evaluate(() => (window.__cadabraWs as Hook).tree().draft ?? null);
    expect(d?.segs).toHaveLength(1);
  });
});

// --- Teen sketch ---------------------------------------------------------------------------

type TeenHook = NonNullable<Window['__cadabraTeen']>;
const teenVolume = (page: Page) =>
  page.evaluate(() => {
    const s = window.__cadabraTeen?.snapshot();
    return s?.model ? s.model.volume : -1;
  });
const expectTeenVolume = (page: Page, mm3: number) =>
  expect.poll(() => teenVolume(page), { timeout: 90_000 }).toBeCloseTo(mm3, 0);
const teenItems = async (page: Page) => {
  await page.waitForFunction(() => !!window.__cadabraTeen);
  return page.evaluate(() => (window.__cadabraTeen as TeenHook).tree().teen ?? []);
};
async function clickSketch(page: Page, x: number, y: number) {
  const p = await page.evaluate(
    ([px, py]) => (window.__cadabraTeen as TeenHook).sketchPoint(px!, py!),
    [x, y],
  );
  expect(p).not.toBeNull();
  await page.mouse.click(p!.x, p!.y);
}

test.describe('teen sketch: ready-made shapes', () => {
  test('a rectangle sized by dragging, extruded, then a pentagon cut through it, and undo', async ({
    page,
  }) => {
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

    await page.getByTestId('tool-sketch').click();
    await page.getByTestId('plane-top').click();
    await page.getByTestId('tool-shapes').click();
    await expect(page.getByTestId('shape-bar')).toBeVisible();
    for (const k of ['triangle', 'square', 'rectangle', 'pentagon', 'hexagon', 'octagon']) {
      const box = (await page.getByTestId(`shape-${k}`).boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByTestId('shape-rectangle').click();
    // Press in the middle (20, 15), drag to the corner (40, 30): 40 × 30 across.
    const a = (await page.evaluate(() => (window.__cadabraTeen as TeenHook).sketchPoint(20, 15)))!;
    const b = (await page.evaluate(() => (window.__cadabraTeen as TeenHook).sketchPoint(40, 30)))!;
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.up();
    let sk = (await teenItems(page))[0] as {
      entities: { t: string }[];
      dims: { t: string; v: number }[];
      points: { x: number; y: number }[];
    };
    expect(sk.entities).toHaveLength(4);
    expect(sk.dims.map((d) => d.v).sort()).toEqual([30, 40]);
    const xs = sk.points.map((p) => p.x);
    const ys = sk.points.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(0, 1);
    expect(Math.max(...xs)).toBeCloseTo(40, 1);
    expect(Math.min(...ys)).toBeCloseTo(0, 1);
    expect(Math.max(...ys)).toBeCloseTo(30, 1);
    // Its corner landed on the origin, so the sizes and the place are all set.
    await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');

    await page.getByTestId('finish-sketch').click();
    await page.getByTestId('next-extrude').click();
    await page.getByTestId('depth').fill('10');
    await page.getByTestId('depth').press('Enter');
    await page.getByTestId('feature-ok').click();
    await expectTeenVolume(page, 40 * 30 * 10);

    // A pentagon on the top face, placed with one tap (default size), cut through.
    await page.getByTestId('tool-sketch').click();
    await expect(page.getByTestId('pick-panel')).toBeVisible();
    const top = await page.evaluate(() =>
      (window.__cadabraTeen as TeenHook).screenPoint(20, 15, 10),
    );
    await page.mouse.click(top!.x, top!.y);
    await expect(page.getByTestId('where-chip')).toContainText('on a top face');
    await page.getByTestId('tool-shapes').click();
    await page.getByTestId('shape-pentagon').click();
    await clickSketch(page, 20, 15);
    sk = (await teenItems(page))[2] as typeof sk;
    expect(sk.entities).toHaveLength(5);
    const side = (sk.dims[0] as { v: number }).v;
    expect(sk.dims.every((d) => d.v === side)).toBe(true);
    expect(side).toBe(14); // 12 mm from the middle to a corner, as 1 mm steps
    // The sizes are set; only where it sits is still missing.
    await expect(page.getByTestId('missing-pill')).toContainText('2 sizes missing');
    await expect(page.getByTestId('missing-pill')).toContainText('how far it is from the origin');
    await page.getByTestId('finish-sketch').click();
    await page.getByTestId('next-cut').click();
    await expect(page.getByTestId('choice-through')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('feature-ok').click();
    const pentagon = (1 / 4) * Math.sqrt(5 * (5 + 2 * Math.sqrt(5))) * side * side;
    await expectTeenVolume(page, 40 * 30 * 10 - pentagon * 10);
    expect((await teenItems(page)).map((x) => x.kind)).toEqual([
      'sketch',
      'extrude',
      'sketch',
      'cut',
    ]);

    // Undo takes the cut away (and the shape is still ordinary lines when it comes back).
    await page.keyboard.press('Control+z');
    await expectTeenVolume(page, 40 * 30 * 10);
    await page.keyboard.press('Control+y');
    await expectTeenVolume(page, 40 * 30 * 10 - pentagon * 10);
    await expect(page.getByTestId('saved')).toContainText('Saved');
    await page.reload();
    await expect(page.getByTestId('teen-workspace')).toBeVisible();
    await expectTeenVolume(page, 40 * 30 * 10 - pentagon * 10);
  });
});
