// Milestone 11 (teen mode): constraints on sketch lines, made with the screen's own tools.
import type { Page } from '@playwright/test';
import type { SketchItem } from '../../src/model/teenTypes';
import { angleNowOf } from '../../src/model/sketchCons';
import { between, broken, len, pos } from '../helpers/sketchRulesCheck';
import { expect, test } from './fixtures';

test.setTimeout(180_000);
type Hook = NonNullable<Window['__cadabraTeen']>;

const sketch = async (page: Page) => {
  await page.waitForFunction(() => !!window.__cadabraTeen);
  const s = (await page.evaluate(
    () => (window.__cadabraTeen as Hook).tree().teen?.[0],
  )) as unknown as SketchItem;
  expect(broken(s)).toEqual([]);
  return s;
};
const at = async (page: Page, x: number, y: number) => {
  const p = await page.evaluate(
    ([a, b]) => (window.__cadabraTeen as Hook).sketchPoint(a!, b!),
    [x, y],
  );
  expect(p).not.toBeNull();
  return p!;
};
const click = async (page: Page, x: number, y: number) => {
  const p = await at(page, x, y);
  await page.mouse.click(p.x, p.y);
};
/** Tap a line a third of the way along (its size tag is in the middle). */
const tapLine = async (page: Page, id: string) => {
  const s = await sketch(page);
  const e = s.entities.find((q) => q.id === id)!;
  if (e.t === 'circle') throw new Error('not a line');
  const [a, b] = [pos(s, e.a), pos(s, e.b)];
  await click(page, a[0] + 0.22 * (b[0] - a[0]), a[1] + 0.22 * (b[1] - a[1]));
};
const cons = async (page: Page) => (await sketch(page)).cons.map((c) => c.t);

async function start(page: Page) {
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
  await expect(page.getByTestId('tool-con')).toBeVisible();
}
/** The owner's uneven 4-sided shape. */
async function uneven(page: Page) {
  for (const [x, y] of [
    [5, 5],
    [45, 10],
    [38, 33],
    [9, 27],
    [5, 5],
  ] as const)
    await click(page, x, y);
  expect((await sketch(page)).entities).toHaveLength(4);
}

test('an uneven shape gets a flat side, a square corner, parallel and equal sides; then it is built', async ({
  page,
}) => {
  await start(page);
  await uneven(page);
  await page.keyboard.press('k');
  await expect(page.getByTestId('con-start')).toBeVisible();
  await tapLine(page, 'e1');
  await page.getByTestId('con-h').click();
  await expect.poll(() => cons(page)).toEqual(['h']);
  // One line picked, then the button, then the other line.
  await page.getByTestId('con-perp').click();
  await expect(page.getByTestId('where-chip')).toContainText('tap the other line');
  await tapLine(page, 'e2');
  await expect.poll(() => cons(page)).toEqual(['h', 'perp']);
  // Or two lines first, then the button.
  await tapLine(page, 'e3');
  await tapLine(page, 'e1');
  await page.getByTestId('con-par').click();
  await expect.poll(() => cons(page)).toEqual(['h', 'perp', 'par']);
  await tapLine(page, 'e2');
  await page.getByTestId('con-eq').click();
  await tapLine(page, 'e1');
  await expect.poll(() => cons(page)).toEqual(['h', 'perp', 'par', 'eq']);
  // Every constraint has its marks, and the sizes still missing are right.
  await expect(page.locator('.sk-badge')).toHaveCount(7);
  await tapLine(page, 'e1');
  await expect(page.getByTestId('con-list').locator('li')).toHaveCount(4);

  await page.keyboard.press('v');
  await tapLine(page, 'e4');
  await expect(page.getByTestId('size-len')).toBeEnabled();
  await tapLine(page, 'e1');
  await page.getByTestId('size-len').fill('30');
  await page.getByTestId('size-len').press('Enter');
  const s = await sketch(page);
  expect(len(s, 'e1')).toBeCloseTo(30, 5);
  expect(len(s, 'e2')).toBeCloseTo(30, 5);
  expect(between(s, 'e1', 'e2')).toBeCloseTo(90, 5);
  // Undo takes back one thing at a time.
  await page.keyboard.press('Control+z');
  expect((await sketch(page)).dims).toHaveLength(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cons(page)).toEqual(['h', 'perp', 'par']);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  await tapLine(page, 'e4');
  await page.getByTestId('size-len').fill('32');
  await page.getByTestId('size-len').press('Enter');
  await expect(page.getByTestId('missing-pill')).toContainText('2 sizes missing');
  // It survives a reload and builds.
  await expect(page.getByTestId('saved')).toBeVisible();
  const before = JSON.stringify(await sketch(page));
  await page.reload();
  await expect(page.getByTestId('tool-con')).toBeVisible();
  expect(JSON.stringify(await sketch(page))).toBe(before);
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-extrude').click();
  await page.getByTestId('depth').fill('10');
  await page.getByTestId('feature-ok').click();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? 0), {
      timeout: 60_000,
    })
    .toBeGreaterThan(1000);
});

test("the owner's shape with four lengths and an angle; a clash says what to remove", async ({
  page,
}) => {
  await start(page);
  await uneven(page);
  for (const [id, v] of [
    ['e1', '40'],
    ['e2', '25'],
    ['e3', '30'],
    ['e4', '25'],
  ] as const) {
    await page
      .locator(`[data-testid="missing-${id}"], [data-testid="soft-${id}"]`)
      .dispatchEvent('pointerdown');
    await page.getByTestId('size-len').fill(v);
    await page.getByTestId('size-len').press('Enter');
  }
  await page.getByTestId('tool-con').click();
  await tapLine(page, 'e1');
  await page.getByTestId('con-ang').click();
  await tapLine(page, 'e2');
  // The cursor is in the angle box already.
  await expect(page.getByTestId('con-angle')).toBeFocused();
  await page.keyboard.type('80');
  await page.keyboard.press('Enter');
  await expect.poll(async () => angleNowOf(await sketch(page), 'e1', 'e2')).toBeCloseTo(80, 4);
  await expect(page.locator('[data-testid^="angle-"]')).toContainText('80°');
  const before = JSON.stringify(await sketch(page));
  // Equal can't work with two different typed lengths: it says so, and nothing changes.
  await page.getByTestId('con-eq').click();
  await expect(page.getByTestId('sketch-note')).toContainText(
    "Equal on Line 1 and Line 2 doesn't fit with the length of Line 1 and the length of Line 2",
  );
  expect(JSON.stringify(await sketch(page))).toBe(before);
  // Do what it says: take a length away, then Equal works.
  await page.keyboard.press('v');
  await tapLine(page, 'e2');
  await page.getByRole('button', { name: 'Remove Length' }).click();
  await page.getByTestId('con-eq').click();
  await tapLine(page, 'e1');
  await expect.poll(() => cons(page)).toEqual(['ang', 'eq']);
  expect(len(await sketch(page), 'e2')).toBeCloseTo(40, 5);
  // A line the rules decide says why it can't be typed.
  await page.keyboard.press('v');
  await tapLine(page, 'e2');
  await expect(page.getByTestId('size-len')).toBeDisabled();
  await expect(page.getByTestId('size-why')).toContainText('Equal on Line 2 and Line 1');
  // Remove both from the list; nothing moves.
  const points = (await sketch(page)).points;
  await page.getByRole('button', { name: 'Remove Equal on Line 2 and Line 1' }).click();
  await page.getByRole('button', { name: 'Remove 80° on Line 1 and Line 2' }).click();
  await expect.poll(() => cons(page)).toEqual([]);
  expect((await sketch(page)).points).toEqual(points);
});

test('dragging a corner keeps the constraints; a rectangle says what it knows already', async ({
  page,
}) => {
  await start(page);
  await uneven(page);
  await page.getByTestId('tool-con').click();
  await tapLine(page, 'e1');
  await tapLine(page, 'e2');
  await page.getByTestId('con-perp').click();
  await page.keyboard.press('v');
  const p = pos(await sketch(page), 'p3');
  const from = await at(page, p[0], p[1]);
  const to = await at(page, p[0] - 6, p[1] + 8);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  const s = await sketch(page);
  expect(between(s, 'e1', 'e2')).toBeCloseTo(90, 5);
  expect(Math.hypot(pos(s, 'p3')[0] - p[0], pos(s, 'p3')[1] - p[1])).toBeGreaterThan(5);
  // One drag is one undo step.
  await page.keyboard.press('Control+z');
  expect(pos(await sketch(page), 'p3')).toEqual(p);
  // Deleting a line takes its constraints with it.
  await tapLine(page, 'e2');
  await page.getByTestId('delete-entity').click();
  await expect.poll(() => cons(page)).toEqual([]);

  await page.keyboard.press('r');
  await click(page, -40, -5);
  await click(page, -10, 20);
  const r = (await sketch(page)).entities.slice(3).map((e) => e.id);
  await page.keyboard.press('k');
  await tapLine(page, r[0]!);
  await tapLine(page, r[2]!);
  await page.getByTestId('con-par').click();
  await expect(page.getByTestId('sketch-note')).toContainText('already so, because of Horizontal');
});

test('every button and row for constraints is at least 48 px, and the keys list has it', async ({
  page,
}) => {
  await start(page);
  await uneven(page);
  await page.getByTestId('tool-con').click();
  await tapLine(page, 'e1');
  await page.getByTestId('con-angle').fill('10');
  await page.locator('.con-act button').first().click();
  await expect.poll(() => cons(page)).toEqual(['ang']);
  for (const b of await page.locator('.con-card button, .con-list button').all()) {
    const box = (await b.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(48);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await expect(page.getByTestId('keys-sheet')).toContainText('Constrain');
});
