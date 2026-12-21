// Milestone 9c: fix-it hints in Cadabra Teen. A step that can't be built says why and offers
// buttons that were tried first, or that open the right place; each one is one undo step.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { BLOCK, bore, expectVolume, items, newBlock, tapPart, tree, volume } from './teenUi';

test.setTimeout(180_000);

const error = (page: Page) => page.getByTestId('feature-error');
const fix = (page: Page, key: string) => page.getByTestId(`fix-${key}`);
const undo = (page: Page) => page.keyboard.press('Control+z');

/** A hole in the block, 5 mm unless said otherwise. */
async function hole(page: Page, x: number, y: number) {
  await page.getByTestId('tool-hole').click();
  await tapPart(page, x, y, 10);
  await page.getByTestId('hole-d').fill('5');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK - bore(5));
}

test('in the panel: a fillet that is too big gets a radius that fits', async ({ page }) => {
  await newBlock(page);
  await page.getByTestId('tool-fillet').click();
  await tapPart(page, 40, 15, 10);
  await expect(page.getByTestId('picks-count')).toHaveText('1 edge picked');
  await page.getByTestId('edit-size').fill('60');
  await expect(error(page)).toBeVisible();
  await expect(fix(page, 'smaller')).toHaveText(/^Use a smaller radius: \d+ mm$/);
  // The message, the fix and OK are all in reach.
  for (const l of [error(page), fix(page, 'smaller'), page.getByTestId('feature-ok')])
    await expect(l).toBeInViewport({ ratio: 1 });
  const r = Number(/\d+/.exec(await fix(page, 'smaller').innerText())![0]);
  await fix(page, 'smaller').click();
  await expect(page.getByTestId('edit-size')).toHaveValue(String(r));
  await expect(error(page)).toHaveCount(0);
  await expectVolume(page, BLOCK - (1 - Math.PI / 4) * r * r * 30);
  await page.getByTestId('feature-ok').click();
  await expect(tree(page)).toContainText('Fillet 1');
  await expect(page.getByTestId('fail-banner')).toHaveCount(0);
  await undo(page); // the whole fillet, fix and all, is one step
  await expect(tree(page)).not.toContainText('Fillet 1');
});

test('in the banner: a hole that misses is moved; undo brings it back', async ({ page }) => {
  await newBlock(page);
  await hole(page, 20, 15);
  const h = (await items(page))[2]!;
  await page.getByTestId(`tree-${h.id}`).click();
  await page.getByTestId('hole-x').fill('90');
  await expect(error(page)).toBeVisible();
  await page.getByTestId('feature-ok').click();
  const banner = page.getByTestId('fail-banner');
  await expect(banner).toContainText("Hole 1 can't be built");
  await expect(banner).toContainText('Showing the last part that worked');
  await expect(page.getByTestId('fail-edit')).toHaveText('Edit Hole 1');
  // "Edit Hole 1" doesn't move under a finger when the hints arrive.
  const before = await page.getByTestId('fail-edit').boundingBox();
  await expect(fix(page, 'middle')).toHaveText('Move it to the middle of the face');
  await expect(fix(page, 'off')).toHaveText('Switch off Hole 1');
  expect((await page.getByTestId('fail-edit').boundingBox())!.y).toBeCloseTo(before!.y, 0);
  await expect(fix(page, 'off')).toBeInViewport({ ratio: 1 });

  await fix(page, 'middle').click();
  await expect(banner).toHaveCount(0);
  await expectVolume(page, BLOCK - bore(5));
  expect((await items(page))[2]).toMatchObject({ at: [{ x: 20, y: 15 }] });
  await undo(page);
  await expect(banner).toBeVisible();
  await fix(page, 'off').click();
  await expect(banner).toHaveCount(0);
  await expectVolume(page, BLOCK);
  expect((await items(page))[2]).toMatchObject({ suppressed: true });
});

test('the sketch is open: "Edit Sketch 1" goes there', async ({ page }) => {
  await newBlock(page);
  const sk = (await items(page))[0]!;
  await page.getByTestId(`tree-${sk.id}`).click();
  await page.getByTestId('edit-sketch').click();
  // Rub out one side.
  await expect(async () => {
    // The view may still be turning to the sketch.
    const p = await page.evaluate(() => window.__cadabraTeen!.sketchPoint(20, 30));
    await page.mouse.click(p!.x, p!.y);
    await expect(page.getByTestId('delete-entity')).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.getByTestId('delete-entity').click(); // (the keys belong to the size box now)
  await expect
    .poll(
      async () => ((await items(page))[0] as unknown as { entities: unknown[] }).entities.length,
    )
    .toBe(3);
  await page.getByTestId('finish-sketch').click();
  const banner = page.getByTestId('fail-banner');
  await expect(banner).toContainText("Extrude 1 can't be built");
  await expect(fix(page, 'off')).toHaveText('Switch off Extrude 1');
  await expect(fix(page, 'sketch')).toHaveText('Edit Sketch 1');
  await fix(page, 'sketch').click();
  await expect(page.getByTestId('finish-sketch')).toBeVisible();
  await undo(page);
  await page.getByTestId('finish-sketch').click();
  await expect(banner).toHaveCount(0);
  await expectVolume(page, BLOCK);
});

test('a pattern that runs off, and switching off a hole with its pattern', async ({ page }) => {
  await newBlock(page);
  await hole(page, 5, 15);
  await page.getByTestId('tool-pattern').click();
  await page.getByTestId('row1-n').fill('3');
  await page.getByTestId('row1-gap').fill('30');
  await expect(error(page)).toBeVisible();
  await expect(fix(page, 'gap-a')).toHaveText('Put them closer together: 15 mm');
  await fix(page, 'gap-a').click();
  await expect(page.getByTestId('row1-gap')).toHaveValue('15');
  await expectVolume(page, BLOCK - 3 * bore(5));
  await page.getByTestId('feature-ok').click();

  await page.getByTestId(`tree-${(await items(page))[2]!.id}`).click();
  await page.getByTestId('hole-x').fill('90');
  await expect(error(page)).toBeVisible();
  await page.getByTestId('feature-ok').click();
  await expect(fix(page, 'off')).toHaveText('Switch off Hole 1 and Pattern 1');
  await fix(page, 'off').click();
  await expect(page.getByTestId('fail-banner')).toHaveCount(0);
  await expectVolume(page, BLOCK);
  await undo(page); // both at once
  expect((await items(page)).filter((x) => 'suppressed' in x && x.suppressed)).toEqual([]);
});

test('text that hangs off its face, by touch-sized buttons; editing goes on meanwhile', async ({
  page,
}) => {
  await newBlock(page);
  await page.getByTestId('tool-text').click();
  await tapPart(page, 20, 15, 10);
  await page.getByTestId('text-word').fill('Hi');
  await expect.poll(() => volume(page), { timeout: 60_000 }).toBeGreaterThan(BLOCK + 5);
  await page.getByTestId('text-x').fill('39');
  await expect(error(page)).toBeVisible();
  await expect(fix(page, 'middle')).toBeVisible();
  expect((await fix(page, 'middle').boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // Typing something good while it is still looking simply wins.
  await page.getByTestId('text-x').fill('38');
  await page.getByTestId('text-x').fill('20');
  await expect(error(page)).toHaveCount(0);
  await expect(page.getByTestId('fix-box')).toHaveCount(0);
  await expect.poll(() => volume(page), { timeout: 60_000 }).toBeGreaterThan(BLOCK + 5);
});
