// Milestone 9c: 3D text in Cadabra Teen: tapping where it goes, typed place and sizes, raised
// and cut, letters that can't be made, starting a part with text, copies, the print check, a
// finger instead of a mouse, and the tool within reach.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { BLOCK, expectVolume, items, newBlock, screenPoint, tapPart, volume } from './teenUi';

test.setTimeout(180_000);

/** The part's volume once it differs from `from` and has come to rest. */
async function changed(page: Page, from: number): Promise<number> {
  await expect
    .poll(async () => Math.abs((await volume(page)) - from), { timeout: 90_000 })
    .toBeGreaterThan(0.5);
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status), { timeout: 90_000 })
    .toBe('ready');
  return volume(page);
}
const text = async (page: Page) =>
  (await items(page)).find((x) => x.kind === 'text') as unknown as Record<string, unknown>;

test('text: tap, type, move, cut in, undo, reload, edit', async ({ page }) => {
  await newBlock(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('text-status')).toHaveText('Tap a flat face where the text goes');
  await expect(page.getByTestId('feature-ok')).toBeDisabled();
  await tapPart(page, 20, 15, 10);
  await expect(page.getByTestId('text-x')).toHaveValue('20');
  await expect(page.getByTestId('text-y')).toHaveValue('15');
  const hello = (await changed(page, BLOCK)) - BLOCK;
  expect(hello).toBeGreaterThan(20);
  await expect(page.getByTestId('text-box')).toBeVisible();

  // Twice as thick is twice as much.
  await page.getByTestId('text-depth').fill('3');
  await expectVolume(page, BLOCK + 2 * hello);
  await page.getByRole('button', { name: 'Cut in', exact: true }).click();
  await expectVolume(page, BLOCK - 2 * hello);

  // Typing: an empty box keeps the last word, odd symbols are left out.
  const word = page.getByTestId('text-word');
  await word.fill('');
  await expect(page.getByTestId('text-note')).toContainText('it stays "Hello"');
  await word.fill('Hi 😀');
  await expect(page.getByTestId('text-note')).toContainText('left out');
  await word.press('Enter');
  await expect(word).toHaveValue('Hi');
  const hi = BLOCK - (await changed(page, BLOCK - 2 * hello));
  expect(hi).toBeGreaterThan(10);

  // Another face: up is up, and it is measured on that face.
  await tapPart(page, 20, 0, 5);
  await expect(page.getByTestId('text-y')).toHaveValue('5');
  await page.getByTestId('text-size').fill('6');
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId('feature-tree')).toContainText('Text 1');
  const cut = await changed(page, BLOCK - hi);
  expect(await text(page)).toMatchObject({ text: 'Hi', cut: true, size: 6, depth: 3, x: 20, y: 5 });

  await page.getByRole('button', { name: 'Undo' }).click();
  await expectVolume(page, BLOCK);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expectVolume(page, cut);
  await expect(page.getByTestId('saved')).toHaveText('✓ Saved');
  await page.reload();
  await expectVolume(page, cut);
  await page.getByTestId('feature-tree').getByText('Text 1').click();
  await expect(word).toHaveValue('Hi');
  await page.getByTestId('choice-raised').click();
  await expectVolume(page, 2 * BLOCK - cut);
  await page.getByRole('button', { name: '90° left' }).click();
  await expect(page.getByTestId('feature-error')).toHaveCount(0);
  await page.getByTestId('feature-ok').click();
  expect(await text(page)).toMatchObject({ turn: 90 });
});

test('a part can start with text, and text can sit on a plane', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await page.getByTestId('tool-text').click();
  // Nothing to tap yet: it starts on the Top plane.
  await expect(page.getByRole('button', { name: 'Top plane' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('place-failed')).toHaveCount(0);
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(20);
  // A tap beside it moves it there.
  await tapPart(page, 0, -25.4, 0);
  await expect(page.getByTestId('text-y')).toHaveValue('-1');
  await page.getByTestId('feature-ok').click();
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByTestId('check-ok')).toBeVisible({ timeout: 60_000 });
});

test('text is copied by a pattern, and never reads backwards in a mirror', async ({ page }) => {
  await newBlock(page);
  await page.getByTestId('tool-text').click();
  await tapPart(page, 8, 8, 10);
  await page.getByTestId('text-word').fill('A');
  await page.getByTestId('text-size').fill('8');
  await page.getByTestId('feature-ok').click();
  const one = (await changed(page, BLOCK)) - BLOCK;
  await page.getByTestId('tool-pattern').click();
  await page.getByTestId('row1-gap').fill('12');
  await expectVolume(page, BLOCK + 2 * one);
  await page.getByTestId('feature-ok').click();
  // A new mirror starts with steps here, because a flipped whole part would flip the text.
  await page.getByTestId('tool-mirror').click();
  await expect(page.getByRole('button', { name: 'Some steps' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Whole part' }).click();
  // The engine first finishes the mirror with letters that it is building.
  await expect(page.getByTestId('feature-error')).toContainText('would read backwards', {
    timeout: 60_000,
  });
  await page.getByTestId('feature-cancel').click();
  await expectVolume(page, BLOCK + 2 * one);
});

test('small letters get a print warning that leads to the text', async ({ page }) => {
  await newBlock(page);
  await page.getByTestId('tool-text').click();
  await tapPart(page, 20, 15, 10);
  await page.getByTestId('text-size').fill('4');
  await page.getByTestId('feature-ok').click();
  expect(await text(page)).toMatchObject({ size: 4 });
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByTestId('check-panel')).toContainText('A wall is very thin', {
    timeout: 60_000,
  });
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });
  test('text is placed with a finger', async ({ page }) => {
    await newBlock(page);
    await page.getByTestId('tool-text').tap();
    const p = await screenPoint(page, 20, 15, 10);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.getByTestId('text-x')).toHaveValue('20');
    await changed(page, BLOCK);
  });
});

test('the Text tool is in reach on a tablet, beside the others', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  for (const [width, height] of [
    [1194, 834],
    [1024, 768],
    [820, 1180],
  ] as const) {
    await page.setViewportSize({ width, height });
    const b = page.getByTestId('tool-text');
    const box = (await b.boundingBox())!;
    const other = (await page.getByTestId('tool-sketch').boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(Math.abs(box.y - other.y)).toBeLessThan(2);
    const cut = await b.evaluate((e) =>
      [...e.querySelectorAll('span, small')].some((x) => x.scrollWidth > x.clientWidth + 1),
    );
    expect(cut).toBe(false);
  }
});

test('a size typed while the engine still looks for the tapped face is kept', async ({ page }) => {
  await newBlock(page);
  const at = await screenPoint(page, 20, 15, 10);
  for (let round = 0; round < 6; round++) {
    await page.getByTestId('tool-text').click();
    await expect(page.getByTestId('text-size')).toBeVisible();
    await page.mouse.click(at.x, at.y);
    // Keep typing, faster than the screen repaints, until the tap has found its face.
    const typed = await page.evaluate(async () => {
      const get = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
      const box = get('text-size') as HTMLInputElement;
      let v = Number(box.value); // the tap may be done already
      while ((get('feature-ok') as HTMLButtonElement).disabled) {
        v = v >= 8 ? 4 : Math.round(v * 100 + 1) / 100;
        box.value = String(v);
        box.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await new Promise((next) => setTimeout(next, 3));
      }
      return v;
    });
    await page.getByTestId('feature-ok').click();
    expect((await text(page)).size).toBe(typed);
    await page.keyboard.press('Control+z');
  }
});
