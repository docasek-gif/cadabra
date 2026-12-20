// Cadabra Teen: sketch with typed sizes, extrude, sketch on a face, cut, revolve, edit an early
// sketch, the rollback bar, a broken feature, undo/redo, reload, and export.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(180_000);

type Hook = NonNullable<Window['__cadabraTeen']>;
const PI = Math.PI;
const BLOCK = 40 * 30 * 10;
const HOLE = PI * 25 * 10;

// Right after a reload the test hook may not exist yet: report "no model" until it does.
const volume = (page: Page) =>
  page.evaluate(() => {
    const s = window.__cadabraTeen?.snapshot();
    return s?.model ? s.model.volume : -1;
  });
const hookReady = (page: Page) => page.waitForFunction(() => !!window.__cadabraTeen);
const expectVolume = (page: Page, mm3: number) =>
  expect.poll(() => volume(page), { timeout: 90_000 }).toBeCloseTo(mm3, 0);
const items = async (page: Page) => {
  await hookReady(page);
  return page.evaluate(() => (window.__cadabraTeen as Hook).tree().teen ?? []);
};
const mode = async (page: Page) => {
  await hookReady(page);
  return page.evaluate(() => (window.__cadabraTeen as Hook).mode());
};

async function newTeenPart(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect(page.getByTestId('app-name')).toHaveText('Cadabra Teen');
  // Sizes in mm for these tests (inches are covered by the unit tests).
  await page.getByRole('group', { name: 'Units' }).getByRole('button', { name: 'mm' }).click();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status ?? null), {
      timeout: 90_000,
    })
    .toBe('ready');
}

/** Click a point (mm) of the open sketch's plane. */
async function clickSketch(page: Page, x: number, y: number) {
  const p = await page.evaluate(
    ([px, py]) => (window.__cadabraTeen as Hook).sketchPoint(px!, py!),
    [x, y],
  );
  expect(p).not.toBeNull();
  await page.mouse.click(p!.x, p!.y);
}

async function typeSize(input: Locator, value: string) {
  await input.fill(value);
  await input.press('Enter');
}

/** Type a size for an entity by clicking its orange "?" tag. */
async function sizeEntity(page: Page, entityId: string, field: 'len' | 'r', value: string) {
  await page.getByTestId(`missing-${entityId}`).dispatchEvent('pointerdown');
  await typeSize(page.getByTestId(`size-${field}`), value);
}

async function entities(page: Page, sketchIndex: number) {
  const list = await items(page);
  const sk = list[sketchIndex] as { entities: { id: string; t: string }[] };
  return sk.entities;
}

/** A 40 × 30 rectangle on the top plane, sized by typing, pulled up 10 mm. */
async function makeBlock(page: Page) {
  await page.getByTestId('tool-sketch').click();
  await page.getByTestId('plane-top').click();
  await expect.poll(() => mode(page)).toBe('sketch');
  await page.getByTestId('tool-rect').click();
  await clickSketch(page, 0, 0);
  await clickSketch(page, 37, 26);
  await expect(page.getByTestId('missing-pill')).toContainText('2 sizes missing');
  const [bottom, right] = await entities(page, 0);
  await sizeEntity(page, bottom!.id, 'len', '40');
  await expect(page.getByTestId('missing-pill')).toContainText('1 size missing');
  await sizeEntity(page, right!.id, 'len', '30');
  await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-extrude').click();
  await typeSize(page.getByTestId('depth'), '10');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK);
}

/** A Ø10 circle on the block's top face at (20, 15), cut through. */
async function cutHole(page: Page) {
  await page.getByTestId('tool-sketch').click();
  await expect(page.getByTestId('pick-panel')).toBeVisible();
  const top = await page.evaluate(() => (window.__cadabraTeen as Hook).screenPoint(20, 15, 10));
  await page.mouse.click(top!.x, top!.y);
  await expect(page.getByTestId('where-chip')).toContainText('on a top face');
  await page.keyboard.press('c');
  await clickSketch(page, 18, 13);
  await clickSketch(page, 22, 13);
  await expect(page.getByTestId('missing-pill')).toContainText('3 sizes missing');
  const [circle] = await entities(page, 2);
  await sizeEntity(page, circle!.id, 'r', '10'); // a circle's size is its diameter
  // Where it is: the origin, then the circle's center.
  await page.keyboard.press('d');
  await clickSketch(page, 0, 0);
  await clickSketch(page, 18, 13);
  await typeSize(page.getByTestId('size-dx'), '20');
  await typeSize(page.getByTestId('size-dy'), '15');
  await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');
  await page.keyboard.press('Enter'); // finish sketch
  await page.getByTestId('next-cut').click();
  await expect(page.getByTestId('choice-through')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK - HOLE);
}

test('sketch a sized rectangle, extrude it, sketch a circle on the top face and cut a hole', async ({
  page,
}) => {
  await newTeenPart(page);
  await makeBlock(page);
  await cutHole(page);
  const list = await items(page);
  expect(list.map((x) => x.kind)).toEqual(['sketch', 'extrude', 'sketch', 'cut']);
  const s2 = list[2] as { plane: { o: number[]; n: number[] }; on: unknown };
  expect(s2.plane.o).toEqual([0, 0, 10]);
  expect(s2.plane.n).toEqual([0, 0, 1]);
  expect(s2.on).toEqual({ face: 'top' });
  // The hole is really there: looking down through it, the model has a gap in the middle.
  await page.keyboard.press('1');
  const mid = await page.evaluate(() => (window.__cadabraTeen as Hook).screenPoint(20, 15, 10));
  const hits = (x: number, y: number) =>
    page.evaluate(([px, py]) => (window.__cadabraTeen as Hook).hitsModel(px!, py!), [x, y]);
  await expect.poll(() => hits(mid!.x, mid!.y)).toBe(false);
  const solid = await page.evaluate(() => (window.__cadabraTeen as Hook).screenPoint(5, 5, 10));
  expect(await hits(solid!.x, solid!.y)).toBe(true);
  await expect(page.getByTestId('tree-' + (list[3] as { id: string }).id)).toContainText('Cut 1');
});

test('revolve a profile around the sketch axis', async ({ page }) => {
  await newTeenPart(page);
  await page.keyboard.press('s');
  await page.getByTestId('plane-front').click();
  await page.keyboard.press('r');
  await clickSketch(page, 0, 0);
  await clickSketch(page, 9, 18);
  const [bottom, right] = await entities(page, 0);
  await sizeEntity(page, bottom!.id, 'len', '10');
  await sizeEntity(page, right!.id, 'len', '20');
  await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-revolve').click();
  await expect(page.getByTestId('axis')).toHaveValue('Y');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, PI * 100 * 20); // a solid cylinder r = 10, h = 20
  // Half a turn is half the volume.
  const rev = (await items(page))[1] as { id: string };
  await page.getByTestId(`tree-${rev.id}`).click();
  await typeSize(page.getByTestId('angle'), '180');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, (PI * 100 * 20) / 2);
});

test('editing the first sketch rebuilds everything after it', async ({ page }) => {
  await newTeenPart(page);
  await makeBlock(page);
  await cutHole(page);
  const [s1] = await items(page);
  await page.getByTestId(`tree-${s1!.id}`).click();
  await page.getByTestId('edit-sketch').click();
  await expect(page.getByTestId(`tree-${s1!.id}`)).toContainText('editing');
  // While the first sketch is open the part is rolled back to before it.
  await expectVolume(page, 0);
  const [bottom] = await entities(page, 0);
  const dim = (s1 as { dims: { id: string; t: string; e?: string }[] }).dims.find(
    (d) => d.t === 'len' && d.e === bottom!.id,
  )!;
  await page.getByTestId(`dim-${dim.id}`).dispatchEvent('pointerdown');
  await typeSize(page.getByTestId('size-len'), '60');
  await page.getByTestId('finish-sketch').click();
  await expectVolume(page, 60 * 30 * 10 - HOLE);
});

test('the rollback bar builds part of the part, and a new feature goes in at the bar', async ({
  page,
}) => {
  await newTeenPart(page);
  await makeBlock(page);
  await cutHole(page);
  const bar = page.getByTestId('rollback-bar');
  const rows = page.locator('[data-item-row]');
  await expect(bar).toHaveAttribute('aria-valuenow', '4');
  // Drag the bar up to just under Extrude 1.
  const b = (await bar.boundingBox())!;
  const ext = (await rows.nth(1).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, ext.y + ext.height * 0.9, { steps: 8 });
  await page.mouse.up();
  await expect(bar).toHaveAttribute('aria-valuenow', '2');
  await expectVolume(page, BLOCK);
  await expect(rows.nth(3)).toHaveClass(/rolled/);
  // A new extrude goes in at the bar: 5 mm the other way, under the block.
  await page.getByTestId('tool-extrude').click();
  await typeSize(page.getByTestId('depth'), '5');
  await page.getByTestId('choice-flip').click();
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK + 40 * 30 * 5);
  const kinds = (await items(page)).map((x) => `${x.kind}:${x.name}`);
  expect(kinds).toEqual([
    'sketch:Sketch 1',
    'extrude:Extrude 1',
    'extrude:Extrude 2',
    'sketch:Sketch 2',
    'cut:Cut 1',
  ]);
  await expect(bar).toHaveAttribute('aria-valuenow', '3');
  // Back to the end (keyboard this time): the hole now goes through both.
  await bar.focus();
  await page.keyboard.press('End');
  await expect(bar).toHaveAttribute('aria-valuenow', '5');
  await expectVolume(page, BLOCK + 40 * 30 * 5 - PI * 25 * 15);
});

test('a broken later feature is marked, explained, and the last good part stays', async ({
  page,
}) => {
  await newTeenPart(page);
  await makeBlock(page);
  await cutHole(page);
  const cut = (await items(page))[3]!;
  await page.getByTestId(`tree-${cut.id}`).click();
  await page.getByTestId('choice-up').click(); // cut up out of the part: it misses
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId('fail-banner')).toContainText("Cut 1 can't be built");
  await expect(page.getByTestId('fail-banner')).toContainText('Cut 1:');
  await expect(page.getByTestId('fail-banner')).toContainText('Showing the last part that worked');
  await expect(page.getByTestId(`tree-${cut.id}`)).toHaveClass(/failed/);
  expect(await volume(page)).toBeCloseTo(BLOCK - HOLE, 0);
  // Fixing it from the message.
  await page.getByTestId('fail-edit').click();
  await page.getByTestId('choice-through').click();
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId('fail-banner')).toHaveCount(0);
  await expectVolume(page, BLOCK - HOLE);
});

test('deleting a sketch that a feature uses asks first and takes both', async ({ page }) => {
  await newTeenPart(page);
  await makeBlock(page);
  await cutHole(page);
  const s2 = (await items(page))[2]!;
  await page.getByTestId(`tree-${s2.id}`).click();
  await page.getByTestId('delete-item').click();
  await expect(page.getByTestId('confirm-panel')).toContainText('Cut 1 is made from Sketch 2');
  await page.getByTestId('confirm-delete').click();
  expect((await items(page)).map((x) => x.name)).toEqual(['Sketch 1', 'Extrude 1']);
  await expectVolume(page, BLOCK);
});

test('undo, redo, and a reload brings everything back', async ({ page }) => {
  await newTeenPart(page);
  await makeBlock(page);
  await cutHole(page);
  await page.keyboard.press('Control+z');
  await expectVolume(page, BLOCK);
  await page.keyboard.press('Control+y');
  await expectVolume(page, BLOCK - HOLE);
  await expect(page.getByTestId('saved')).toContainText('Saved');
  await page.reload();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expectVolume(page, BLOCK - HOLE);
  expect((await items(page)).map((x) => x.name)).toEqual([
    'Sketch 1',
    'Extrude 1',
    'Sketch 2',
    'Cut 1',
  ]);
  // Undo still works after the reload.
  await page.keyboard.press('Control+z');
  await expectVolume(page, BLOCK);
});

test('a reload in the middle of a sketch comes back into the sketch', async ({ page }) => {
  await newTeenPart(page);
  await page.keyboard.press('s');
  await page.getByTestId('plane-top').click();
  await page.keyboard.press('l');
  await clickSketch(page, 0, 0);
  await clickSketch(page, 20, 0);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect.poll(() => mode(page)).toBe('sketch');
  await expect(page.getByTestId('missing-pill')).toContainText('1 size missing');
});

test('a teen part exports as an STL', async ({ page }) => {
  await newTeenPart(page);
  await makeBlock(page);
  await cutHole(page);
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-sheet')).toBeVisible();
  await expect(page.getByTestId('print-ready')).toBeVisible({ timeout: 60_000 });
  const download = page.waitForEvent('download');
  await page.getByTestId('save-stl').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.stl$/);
});

test('switching back to Kid shows the kid workspace with the same part', async ({ page }) => {
  await newTeenPart(page);
  await makeBlock(page);
  await page.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Kid' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const s = window.__cadabraWs?.snapshot();
          return s?.model?.volume ?? -1;
        }),
      { timeout: 90_000 },
    )
    .toBeCloseTo(BLOCK, 0);
});
