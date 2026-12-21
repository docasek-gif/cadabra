// Milestone 9a: fillet, chamfer and shell in Cadabra Teen: picking edges and faces on the part,
// live preview, typed sizes, sizes that don't fit, picks that follow earlier edits or say they
// are gone, turning the view while picking, touch, undo/redo, reload and export.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.setTimeout(180_000);

type Hook = NonNullable<Window['__cadabraTeen']>;
const FIL = 1 - Math.PI / 4;
const BLOCK = 12_000;

const volume = (page: Page) =>
  page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? -1);
const expectVolume = (page: Page, mm3: number) =>
  expect.poll(() => volume(page), { timeout: 90_000 }).toBeCloseTo(mm3, 0);
const items = async (page: Page) => {
  await page.waitForFunction(() => !!window.__cadabraTeen);
  return page.evaluate(() => (window.__cadabraTeen as Hook).tree().teen ?? []);
};

async function screenPoint(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(
    ([a, b, c]) => (window.__cadabraTeen as Hook).screenPoint(a!, b!, c!),
    [x, y, z],
  );
  expect(p).not.toBeNull();
  return p!;
}
/** Tap the part at a point (mm). */
async function tapPart(page: Page, x: number, y: number, z: number) {
  const p = await screenPoint(page, x, y, z);
  await page.mouse.click(p.x, p.y);
}

/** A 40 × 30 × 10 mm block, made with the screen's own tools. */
async function newBlock(page: Page) {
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
  await page.getByTestId('tool-rect').click();
  for (const [x, y] of [
    [0, 0],
    [37, 26],
  ]) {
    const p = await page.evaluate(
      ([a, b]) => (window.__cadabraTeen as Hook).sketchPoint(a!, b!),
      [x, y],
    );
    await page.mouse.click(p!.x, p!.y);
  }
  const sk = (await items(page))[0] as { entities: { id: string }[] };
  for (const [i, v] of [
    [0, '40'],
    [1, '30'],
  ] as const) {
    await page.getByTestId(`missing-${sk.entities[i]!.id}`).dispatchEvent('pointerdown');
    await page.getByTestId('size-len').fill(v);
    await page.getByTestId('size-len').press('Enter');
  }
  await expect(page.getByTestId('missing-pill')).toContainText('Fully sized');
  await page.getByTestId('finish-sketch').click();
  await page.getByTestId('next-extrude').click();
  await page.getByTestId('depth').fill('10');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK);
  await page.getByRole('button', { name: '3D', exact: true }).click();
}

const count = (page: Page) => page.getByTestId('picks-count');

test('fillet: pick edges, live preview, unpick, typed size, undo, reload', async ({ page }) => {
  await newBlock(page);
  await page.getByTestId('tool-fillet').click();
  await expect(count(page)).toHaveText('Tap the edges on the part');
  await expect(page.getByTestId('feature-ok')).toBeDisabled();
  await page.getByTestId('edit-size').fill('4');

  await tapPart(page, 20, 0, 10); // the front top edge
  await expect(count(page)).toHaveText('1 edge picked');
  await expectVolume(page, BLOCK - FIL * 16 * 40);
  await tapPart(page, 40, 15, 10); // and the right one
  await expect(count(page)).toHaveText('2 edges picked');
  await tapPart(page, 20, 0, 10); // out again
  await expect(count(page)).toHaveText('1 edge picked');
  await expectVolume(page, BLOCK - FIL * 16 * 30);

  // Inches typed in a mm part.
  await page.getByTestId('edit-size').fill('0.1 in');
  await expectVolume(page, BLOCK - FIL * 2.54 ** 2 * 30);
  await page.getByTestId('edit-size').fill('4');
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId('feature-tree')).toContainText('Fillet 1');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expectVolume(page, BLOCK);
  await expect(page.getByTestId('feature-tree')).not.toContainText('Fillet 1');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expectVolume(page, BLOCK - FIL * 16 * 30);

  await expect(page.getByTestId('saved')).toHaveText('✓ Saved');
  await page.reload();
  await expectVolume(page, BLOCK - FIL * 16 * 30);
  // Opened again: the picked edge is still known, and Cancel changes nothing.
  await page.getByTestId('feature-tree').getByText('Fillet 1').click();
  await expect(count(page)).toHaveText('1 edge picked');
  await page.getByTestId('edit-size').fill('2');
  await expectVolume(page, BLOCK - FIL * 4 * 30);
  await page.getByTestId('feature-cancel').click();
  await expectVolume(page, BLOCK - FIL * 16 * 30);
});

test('chamfer: a tap on a face picks all its edges; turning the view picks nothing', async ({
  page,
}) => {
  await newBlock(page);
  await page.keyboard.press('c');
  await expect(page.getByTestId('feature-chip')).toHaveText('Tap the edges to cut at a slant');

  // Drag across the part: the view turns, nothing is picked.
  const from = await screenPoint(page, 20, 15, 10);
  const corner = await screenPoint(page, 40, 0, 10);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 5, { steps: 5 });
  await page.mouse.up();
  const turned = await screenPoint(page, 40, 0, 10);
  expect(Math.hypot(turned.x - corner.x, turned.y - corner.y)).toBeGreaterThan(10);
  await expect(count(page)).toHaveText('Tap the edges on the part');

  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.getByTestId('edit-size').fill('1');
  await tapPart(page, 20, 15, 10);
  await expect(count(page)).toHaveText('4 edges picked');
  // Four slanted sides that meet in mitred corners.
  await expectVolume(page, 40 * 30 * 9 + (40 * 30 + 38 * 28 + Math.sqrt(1200 * 1064)) / 3);
  await tapPart(page, 20, 15, 10);
  await expect(count(page)).toHaveText('Tap the edges on the part');
  await expectVolume(page, BLOCK);
  await tapPart(page, 20, 15, 10);
  await page.getByTestId('picks-clear').click();
  await expect(count(page)).toHaveText('Tap the edges on the part');
  // Escape leaves without adding anything.
  await page.getByTestId('feature-chip').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('part-panel')).toBeVisible();
  expect(await items(page)).toHaveLength(2);
});

test('shell: open the top, too-thick walls are refused, export works', async ({ page }) => {
  await newBlock(page);
  await page.getByTestId('tool-shell').click();
  await tapPart(page, 20, 15, 10);
  await expect(count(page)).toHaveText('1 face picked');
  const open = BLOCK - 36 * 26 * 8;
  await expectVolume(page, open);
  await page.getByTestId('edit-size').fill('12');
  await expect(page.getByTestId('feature-error')).toContainText(
    "Shell 1: walls this thick don't fit in the part.",
  );
  await expectVolume(page, open); // the last good part stays
  await page.getByTestId('edit-size').fill('3');
  await expect(page.getByTestId('feature-error')).toHaveCount(0);
  await expectVolume(page, BLOCK - 34 * 24 * 7);
  await page.getByTestId('feature-ok').click();

  await page.getByTestId('print-button').click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: /STL/ }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.stl$/);
});

test('picks follow an earlier edit; when their edge is gone it says so and can be fixed', async ({
  page,
}) => {
  await newBlock(page);
  await page.getByTestId('tool-fillet').click();
  await page.getByTestId('edit-size').fill('4');
  await tapPart(page, 40, 15, 10);
  await expect(count(page)).toHaveText('1 edge picked');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK - FIL * 16 * 30);

  // The block gets taller: the same edge, now higher up, is rounded.
  await page.getByTestId('feature-tree').getByText('Extrude 1').click();
  await page.getByTestId('depth').fill('20');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, 2 * BLOCK - FIL * 16 * 30);

  // A chamfer put in before the fillet takes that edge away.
  const bar = page.getByTestId('rollback-bar');
  await bar.focus();
  await page.keyboard.press('ArrowUp');
  await expectVolume(page, 2 * BLOCK);
  await page.getByTestId('tool-chamfer').click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await tapPart(page, 40, 15, 20);
  await expect(count(page)).toHaveText('1 edge picked');
  await page.getByTestId('edit-size').fill('5');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, 2 * BLOCK - 12.5 * 30);
  await bar.focus();
  await page.keyboard.press('End');
  const banner = page.getByTestId('fail-banner');
  await expect(banner).toContainText("Fillet 1 can't be built");
  await expect(banner).toContainText("an edge it rounds isn't there any more");
  await expectVolume(page, 2 * BLOCK - 12.5 * 30); // the last good part stays

  // Fix it: pick another edge, drop the old one.
  await page.getByTestId('fail-edit').click();
  await expect(page.getByTestId('picks-lost')).toContainText("1 picked edge isn't there any more");
  await expect(count(page)).toHaveText('Tap the edges on the part');
  await tapPart(page, 20, 0, 20);
  await expect(count(page)).toHaveText('1 edge picked');
  await page.getByTestId('picks-drop').click();
  await expect(count(page)).toHaveText('1 edge picked');
  await expect(page.getByTestId('picks-lost')).toHaveCount(0);
  await expect(page.getByTestId('feature-error')).toHaveCount(0);
  await page.getByTestId('feature-ok').click();
  await expect(banner).toHaveCount(0);
  expect(await volume(page)).toBeLessThan(2 * BLOCK - 12.5 * 30 - 100);
});

test('in the tree: switch off, rename, delete; no part yet gives a plain note', async ({
  page,
}) => {
  await newBlock(page);
  await page.getByTestId('tool-fillet').click();
  await page.getByTestId('edit-size').fill('4');
  await tapPart(page, 40, 15, 10);
  await expect(count(page)).toHaveText('1 edge picked');
  await page.getByTestId('feature-ok').click();
  const row = page.getByTestId('feature-tree').getByText('Fillet 1');
  await row.click();
  await page.getByTestId('suppress').click();
  await expectVolume(page, BLOCK);
  await page.getByTestId('suppress').click();
  await expectVolume(page, BLOCK - FIL * 16 * 30);
  await page.getByTestId('item-name').fill('Soft edge');
  await page.getByTestId('item-name').press('Enter');
  await expect(page.getByTestId('feature-tree')).toContainText('Soft edge');
  await page.getByTestId('delete-item').click();
  await expectVolume(page, BLOCK);

  await page.getByTestId('rollback-bar').focus();
  await page.keyboard.press('Home');
  await page.getByTestId('tool-shell').click();
  await expect(page.getByTestId('part-panel')).toContainText('Make an Extrude first.');
});

test('touch: a finger near an edge picks it', async ({ page }) => {
  await newBlock(page);
  await page.getByTestId('tool-fillet').click();
  await expect(page.getByTestId('pick-overlay')).toBeVisible();
  const p = await screenPoint(page, 20, 0, 10);
  // 15 px beside the edge: too far for a mouse on an edge, close enough for a finger.
  await page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector('.viewer-host canvas')!;
      for (const type of ['pointerdown', 'pointerup'])
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 7,
            pointerType: 'touch',
            isPrimary: true,
            button: 0,
            clientX: x!,
            clientY: y! + 15,
            bubbles: true,
          }),
        );
    },
    [p.x, p.y],
  );
  await expect(count(page)).toHaveText('1 edge picked');
});
