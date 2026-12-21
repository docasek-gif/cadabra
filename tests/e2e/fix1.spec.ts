// Fix pass 1 (teen mode): (a) a finished sketch stays visible and can be tapped until a
// feature uses it; (b) every line of a sketch can be sized: the owner's uneven 4-sided shape,
// and typing a length while drawing a line (the closing line too).
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.setTimeout(180_000);

type Hook = NonNullable<Window['__cadabraTeen']>;
type Item = {
  id: string;
  kind: string;
  name: string;
  entities?: { id: string; t: string; a?: string; b?: string }[];
  points?: { id: string; x: number; y: number }[];
  dims?: { t: string; e?: string; v: number }[];
  cons?: { t: string; e?: string }[];
};

const hookReady = (page: Page) => page.waitForFunction(() => !!window.__cadabraTeen);
const items = async (page: Page): Promise<Item[]> => {
  await hookReady(page);
  return page.evaluate(() => (window.__cadabraTeen as Hook).tree().teen ?? []) as Promise<Item[]>;
};
const mode = async (page: Page) => {
  await hookReady(page);
  return page.evaluate(() => (window.__cadabraTeen as Hook).mode());
};
const volume = (page: Page) =>
  page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? -1);
const sketchPoint = (page: Page, x: number, y: number) =>
  page.evaluate(([a, b]) => (window.__cadabraTeen as Hook).sketchPoint(a!, b!), [x, y]);
const screenPoint = (page: Page, x: number, y: number, z: number) =>
  page.evaluate(([a, b, c]) => (window.__cadabraTeen as Hook).screenPoint(a!, b!, c!), [x, y, z]);

async function newTeenPart(page: Page) {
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
}

async function topSketch(page: Page) {
  await page.getByTestId('tool-sketch').click();
  await page.getByTestId('plane-top').click();
  await expect.poll(() => mode(page)).toBe('sketch');
}

async function clickSketch(page: Page, x: number, y: number) {
  const p = await sketchPoint(page, x, y);
  expect(p).not.toBeNull();
  await page.mouse.click(p!.x, p!.y);
}

async function moveSketch(page: Page, x: number, y: number) {
  const p = await sketchPoint(page, x, y);
  expect(p).not.toBeNull();
  await page.mouse.move(p!.x, p!.y, { steps: 3 });
}

async function typeSize(input: Locator, value: string) {
  await input.fill(value);
  await input.press('Enter');
}

const lineLength = (sk: Item, id: string) => {
  const e = sk.entities!.find((x) => x.id === id)!;
  const at = (p: string) =>
    p === 'O' ? { x: 0, y: 0 } : (sk.points!.find((q) => q.id === p) ?? { x: NaN, y: NaN });
  const a = at(e.a!);
  const b = at(e.b!);
  return Math.hypot(b.x - a.x, b.y - a.y);
};
const lenDim = (sk: Item, id: string) => sk.dims!.find((d) => d.t === 'len' && d.e === id)?.v;

test("Fix 1: the owner's uneven 4-sided shape: after 3 sides, the 4th can still be sized", async ({
  page,
}) => {
  await newTeenPart(page);
  await topSketch(page);
  // Line tool: four slanted sides, closed on the first point.
  for (const [x, y] of [
    [5, 5],
    [45, 10],
    [38, 33],
    [9, 27],
    [5, 5],
  ] as const)
    await clickSketch(page, x, y);
  let [sk] = await items(page);
  expect(sk!.entities!.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4']);
  expect(sk!.cons).toEqual([]);
  // Three sides sized from their "length ?" tags.
  for (const [id, v] of [
    ['e1', '40'],
    ['e2', '25'],
    ['e3', '30'],
  ] as const) {
    await page.getByTestId(`missing-${id}`).dispatchEvent('pointerdown');
    await typeSize(page.getByTestId('size-len'), v);
  }
  // The bug: the 4th side's box disappeared and it could not be sized. Now it shows its
  // length in a box that can be tapped.
  const fourth = page.locator('[data-testid="missing-e4"], [data-testid="soft-e4"]');
  await expect(fourth).toBeVisible();
  await fourth.dispatchEvent('pointerdown');
  await expect(page.getByTestId('size-len')).toBeEnabled();
  await expect(page.getByTestId('size-why')).toContainText('bends at one corner');
  await typeSize(page.getByTestId('size-len'), '25');
  [sk] = await items(page);
  for (const [id, v] of [
    ['e1', 40],
    ['e2', 25],
    ['e3', 30],
    ['e4', 25],
  ] as const) {
    expect(lenDim(sk!, id)).toBeCloseTo(v, 6);
    expect(lineLength(sk!, id)).toBeCloseTo(v, 4);
  }
  // Only its place is missing now: the orange shape has a "position ?" tag to tap.
  await expect(page.getByTestId('missing-pill')).toContainText('2 sizes missing');
  await page.getByTestId('place-pt-p1').dispatchEvent('pointerdown');
  await typeSize(page.getByTestId('size-dx'), '5');
  await typeSize(page.getByTestId('size-dy'), '5');
  await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');
  // One undo step takes back only the last size.
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('missing-pill')).toContainText('1 size missing');
  await page.keyboard.press('Control+y');
  await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');
  // It builds.
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-extrude').click();
  await page.getByTestId('feature-ok').click();
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(1000);
  await expect(page.getByTestId('fail-banner')).toHaveCount(0);
});

test('Fix 1: a line that truly cannot be sized says why', async ({ page }) => {
  await newTeenPart(page);
  await topSketch(page);
  await page.keyboard.press('r');
  await clickSketch(page, 0, 0);
  await clickSketch(page, 30, 20);
  const [sk] = await items(page);
  const [bottom, , top] = sk!.entities!;
  await page.getByTestId(`missing-${bottom!.id}`).dispatchEvent('pointerdown');
  await typeSize(page.getByTestId('size-len'), '40');
  // The top follows the bottom: picked, its box is greyed with a plain reason.
  await page.getByTestId('tool-select').click();
  const mid = (await sketchPoint(page, 20, 20))!;
  await page.mouse.click(mid.x, mid.y);
  await expect(page.getByTestId('size-len')).toBeDisabled();
  await expect(page.getByTestId('size-why')).toContainText('kept flat');
  await expect(page.getByTestId('size-why')).toContainText('already set by the other sizes');
  expect(top!.id).toBeTruthy();
});

test('Fix 1: typing a length while drawing each line, the closing line too', async ({ page }) => {
  await newTeenPart(page);
  await topSketch(page);
  await expect(page.getByTestId('draw-length-card')).toHaveCount(0);
  await clickSketch(page, 0, 0); // the first point: on the origin
  await expect(page.getByTestId('draw-length-card')).toBeVisible();
  // Point the way, type the length (the first digit jumps into the box), Enter.
  await moveSketch(page, 34, 0);
  await page.keyboard.type('30');
  await expect(page.getByTestId('draw-length')).toHaveValue('30');
  await expect(page.getByTestId('live-length')).toHaveText('30 mm');
  await page.keyboard.press('Enter');
  let [sk] = await items(page);
  expect(sk!.entities).toHaveLength(1);
  expect(lenDim(sk!, 'e1')).toBe(30);
  expect(sk!.points![0]).toMatchObject({ x: 30, y: 0 });
  expect(sk!.cons!.map((c) => c.t)).toEqual(['h']); // flat, as aimed
  await expect(page.getByTestId('draw-length')).toHaveValue('');
  // Typed in the box, then a click gives the direction (how a tablet does it).
  await page.getByTestId('draw-length').fill('22');
  await clickSketch(page, 40, 20);
  // A plain click still just places the end where it is clicked (as before).
  await clickSketch(page, 12, 25);
  [sk] = await items(page);
  expect(sk!.entities).toHaveLength(3);
  expect(lenDim(sk!, 'e2')).toBe(22);
  expect(lineLength(sk!, 'e2')).toBeCloseTo(22, 6);
  expect(lenDim(sk!, 'e3')).toBeUndefined();
  // The closing line: type its length, then click the first point. The shape bends at a
  // corner so that every typed length holds.
  await page.keyboard.type('20');
  await clickSketch(page, 0, 0);
  [sk] = await items(page);
  expect(sk!.entities).toHaveLength(4);
  expect(sk!.entities![3]).toMatchObject({ b: 'O' });
  expect(lenDim(sk!, 'e4')).toBe(20);
  for (const [id, v] of [
    ['e1', 30],
    ['e2', 22],
    ['e4', 20],
  ] as const)
    expect(lineLength(sk!, id)).toBeCloseTo(v, 4);
  // The shape is closed: the length box goes away, and the part builds.
  await expect(page.getByTestId('draw-length-card')).toHaveCount(0);
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-extrude').click();
  await page.getByTestId('feature-ok').click();
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(1000);
  await expect(page.getByTestId('fail-banner')).toHaveCount(0);
});

/** A 40 × 30 rectangle from the origin on the Top plane, sized, finished, "Not now". */
async function finishedRectangle(page: Page): Promise<string> {
  await topSketch(page);
  await page.keyboard.press('r');
  await clickSketch(page, 0, 0);
  await clickSketch(page, 37, 26);
  const [sk] = await items(page);
  const [bottom, right] = sk!.entities!;
  await page.getByTestId(`missing-${bottom!.id}`).dispatchEvent('pointerdown');
  await typeSize(page.getByTestId('size-len'), '40');
  await page.getByTestId(`missing-${right!.id}`).dispatchEvent('pointerdown');
  await typeSize(page.getByTestId('size-len'), '30');
  await page.getByTestId('finish-sketch').click();
  await expect(page.getByTestId('next-panel')).toBeVisible();
  return sk!.id;
}

/** Page point of a spot on the Top plane (world z = 0), once the view is there and still. */
async function onTop(page: Page, x: number, y: number) {
  let last = '';
  await expect
    .poll(async () => {
      const p = JSON.stringify(await screenPoint(page, x, y, 0));
      const still = p !== 'null' && p === last;
      last = p;
      return still;
    })
    .toBe(true);
  return JSON.parse(last) as { x: number; y: number };
}

test('Fix 1: a finished sketch stays visible, can be tapped, edited, and hides once used', async ({
  page,
}) => {
  await newTeenPart(page);
  const id = await finishedRectangle(page);
  // Right after finishing ("Next step") it is still drawn, picked.
  const drawn = page.getByTestId(`done-${id}`);
  await expect(drawn).toBeVisible();
  await expect(drawn).toHaveClass(/active/);
  await expect(drawn).toContainText('Sketch 1');
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect.poll(() => mode(page)).toBe('part');
  await expect(drawn).toBeVisible();
  await expect(drawn).not.toHaveClass(/active/);
  const before = JSON.stringify(await items(page));
  // A tap on its line picks it (nothing changes in the part, no undo step).
  const edge = await onTop(page, 20, 0);
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(() => mode(page)).toBe('item');
  await expect(page.getByTestId('item-panel')).toContainText('Sketch 1');
  await expect(drawn).toHaveClass(/active/);
  await expect(page.getByTestId('item-make')).toBeVisible();
  expect(JSON.stringify(await items(page))).toBe(before);
  // A tap away from its lines (inside the rectangle) still turns the view, and keeps the pick.
  const away = await onTop(page, 20, 15);
  await page.mouse.click(away.x, away.y);
  await expect.poll(() => mode(page)).toBe('item');
  // A double-click opens it for editing.
  await page.mouse.dblclick(edge.x, edge.y);
  await expect.poll(() => mode(page)).toBe('sketch');
  await expect(page.getByTestId(`done-${id}`)).toHaveCount(0); // drawn by the editor now
  await page.getByTestId('finish-sketch').click();
  await page.getByRole('button', { name: 'Not now' }).click();
  // A reload keeps it visible.
  await expect(page.getByTestId('saved')).toContainText('Saved');
  await page.reload();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect(page.getByTestId(`done-${id}`)).toBeVisible();
  // Taps reach the view once the engine has started ("Getting ready…" covers it until then).
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status ?? null), {
      timeout: 90_000,
    })
    .toBe('ready');
  // Picked again, it can be made into a feature from its panel.
  const edge2 = await onTop(page, 40, 15);
  await page.mouse.click(edge2.x, edge2.y);
  await page.getByTestId('item-extrude').click();
  await expect(page.getByTestId('feature-sketch')).toHaveValue(id);
  await page.getByTestId('feature-ok').click();
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeCloseTo(40 * 30 * 10, 0);
  // Used by Extrude 1: the part shows it now, so the sketch hides (like real CAD).
  await expect(page.getByTestId(`done-${id}`)).toHaveCount(0);
  // Switched off, the extrude doesn't use it: the sketch shows again.
  const ext = (await items(page))[1]!;
  await page.getByTestId(`tree-${ext.id}`).click();
  await page.getByTestId('suppress').click();
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId(`done-${id}`)).toBeVisible();
  await page.keyboard.press('Control+z'); // switched on again
  await expect(page.getByTestId(`done-${id}`)).toHaveCount(0);
  // Rolled back above the extrude: shown again; and never in the Check tab.
  const bar = page.getByTestId('rollback-bar');
  await bar.focus();
  await page.keyboard.press('ArrowUp');
  await expect(bar).toHaveAttribute('aria-valuenow', '1');
  await expect(page.getByTestId(`done-${id}`)).toBeVisible();
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByTestId(`done-${id}`)).toHaveCount(0);
});

test('Fix 1: with a finished sketch on a face, tapping that face still starts a new sketch', async ({
  page,
}) => {
  await newTeenPart(page);
  await finishedRectangle(page);
  await page.getByTestId('next-extrude').click();
  await page.getByTestId('feature-ok').click();
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeCloseTo(12000, 0);
  // A circle on the top face, finished but not used yet.
  await page.getByTestId('tool-sketch').click();
  const top = (await screenPoint(page, 20, 15, 10))!;
  await page.mouse.click(top.x, top.y);
  await expect(page.getByTestId('where-chip')).toContainText('on a top face');
  await page.keyboard.press('c');
  await clickSketch(page, 20, 15);
  await clickSketch(page, 28, 15);
  await page.getByTestId('finish-sketch').click();
  await page.getByRole('button', { name: 'Not now' }).click();
  const circle = (await items(page))[2]!;
  await expect(page.getByTestId(`done-${circle.id}`)).toBeVisible();
  // New sketch: tap the top face right on the circle's line: the face is picked.
  await page.getByTestId('tool-sketch').click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const onLine = (await screenPoint(page, 28, 15, 10))!;
  await page.mouse.click(onLine.x, onLine.y);
  await expect.poll(() => mode(page)).toBe('sketch');
  await expect(page.getByTestId('where-chip')).toContainText('on a top face');
  expect((await items(page)).map((x) => x.kind)).toEqual(['sketch', 'extrude', 'sketch', 'sketch']);
});
