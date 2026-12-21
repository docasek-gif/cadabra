// Milestone 9b: holes, patterns, circular patterns and mirrors in Cadabra Teen: tapping where a
// hole goes, typed distances, live preview, copies that follow the hole they copy, plain
// refusals, deleting with what depends on it, reload, touch, and every tool within reach.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.setTimeout(180_000);

type Hook = NonNullable<Window['__cadabraTeen']>;
const BLOCK = 12_000;
/** A hole this wide through the 10 mm block takes away this much. */
const bore = (d: number, deep = 10) => (Math.PI * d * d * deep) / 4;

const expectVolume = (page: Page, mm3: number) =>
  expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? -1), {
      timeout: 90_000,
    })
    .toBeCloseTo(mm3, 0);
const items = async (page: Page) => {
  await page.waitForFunction(() => !!window.__cadabraTeen);
  return page.evaluate(() => (window.__cadabraTeen as Hook).tree().teen ?? []);
};
const tree = (page: Page) => page.getByTestId('feature-tree');

async function screenPoint(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(
    ([a, b, c]) => (window.__cadabraTeen as Hook).screenPoint(a!, b!, c!),
    [x, y, z],
  );
  expect(p).not.toBeNull();
  return p!;
}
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
/** A step with one 5 mm hole through the block. */
async function holeAt(page: Page, x: number, y: number) {
  await page.getByTestId('tool-hole').click();
  await tapPart(page, x, y, 10);
  await page.getByTestId('hole-x').fill(String(x));
  await page.getByTestId('hole-y').fill(String(y));
  await expect(page.getByTestId('feature-ok')).toBeEnabled();
  await page.getByTestId('feature-ok').click();
}

test('hole: tap, type distances, several, screw head, undo, reload, edit', async ({ page }) => {
  await newBlock(page);
  await page.keyboard.press('h');
  await expect(page.getByTestId('hole-status')).toHaveText('Tap a flat face where the hole goes');
  await expect(page.getByTestId('feature-ok')).toBeDisabled();
  await tapPart(page, 10, 10, 10);
  await expect(page.getByTestId('hole-x')).toHaveValue('10');
  await expect(page.getByTestId('hole-y')).toHaveValue('10');
  await expectVolume(page, BLOCK - bore(5));

  await tapPart(page, 30, 20, 10);
  await expect(page.getByTestId('spot-2')).toHaveAttribute('aria-pressed', 'true');
  await expectVolume(page, BLOCK - 2 * bore(5));
  await page.getByTestId('hole-x').fill('0'); // half of it over the edge
  await expectVolume(page, BLOCK - 1.5 * bore(5));
  await page.getByTestId('hole-x').fill('-20');
  await expect(page.getByTestId('feature-error')).toContainText('1 of its 2 holes misses the part');
  await page.getByTestId('hole-x').fill('28');
  await expectVolume(page, BLOCK - 2 * bore(5));

  // A tap on a hole picks it; another face is refused while there are two.
  await tapPart(page, 10, 10, 10);
  await expect(page.getByTestId('spot-1')).toHaveAttribute('aria-pressed', 'true');
  await tapPart(page, 20, 0, 5);
  await expect(page.getByTestId('place-note')).toContainText('another face');
  await page.getByTestId('spot-remove').click();
  await expectVolume(page, BLOCK - bore(5));

  await page.getByRole('button', { name: 'Counterbore' }).click();
  await page.getByTestId('head-d').fill('9');
  await page.getByTestId('head-h').fill('3');
  await expectVolume(page, BLOCK - bore(9, 3) - bore(5, 7));
  await page.getByRole('button', { name: 'Set a depth' }).click();
  await page.getByTestId('hole-depth').fill('6');
  await expectVolume(page, BLOCK - bore(9, 3) - bore(5, 3));
  await page.getByTestId('feature-ok').click();
  await expect(tree(page)).toContainText('Hole 1');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expectVolume(page, BLOCK);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expectVolume(page, BLOCK - bore(9, 3) - bore(5, 3));
  await expect(page.getByTestId('saved')).toHaveText('✓ Saved');
  await page.reload();
  await expectVolume(page, BLOCK - bore(9, 3) - bore(5, 3));
  await tree(page).getByText('Hole 1').click();
  await expect(page.getByTestId('hole-x')).toHaveValue('28');
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await expectVolume(page, BLOCK - bore(5, 6));
  await page.getByTestId('feature-cancel').click();
  await expectVolume(page, BLOCK - bore(9, 3) - bore(5, 3));
});

test('pattern: a line, a grid, a copy that misses, and copies follow the hole', async ({
  page,
}) => {
  await newBlock(page);
  await holeAt(page, 6, 6);
  await expectVolume(page, BLOCK - bore(5));
  await page.getByTestId('tool-pattern').click();
  await expect(page.getByRole('button', { name: 'Hole 1' }).last()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByTestId('row1-gap').fill('9');
  await page.getByTestId('row1-n-more').click();
  await page.getByTestId('row1-n-more').click();
  await expect(page.getByTestId('row1-n')).toHaveValue('4');
  await expectVolume(page, BLOCK - 4 * bore(5));

  // At 42 mm a copy still cuts the edge; the ones at 51 and 60 mm miss.
  await page.getByTestId('row1-n').fill('7');
  const error = page.getByTestId('feature-error');
  await expect(error).toContainText('2 copies miss the part');
  // The reason and the buttons are on screen, however long the panel is.
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('feature-ok')).toBeInViewport({ ratio: 1 });
  await page.getByTestId('row1-n').fill('4');
  await page.getByTestId('grid').click();
  await page.getByTestId('row2-gap').fill('16');
  await expectVolume(page, BLOCK - 8 * bore(5));
  await page.getByTestId('feature-ok').click();

  // The copies are as wide as the hole they copy.
  await tree(page).getByText('Hole 1').click();
  await page.getByTestId('hole-d').fill('3');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK - 8 * bore(3));

  // Deleting the hole says what goes with it.
  await tree(page).getByText('Hole 1').click();
  await page.getByTestId('delete-item').click();
  await expect(page.getByTestId('confirm-panel')).toContainText('Pattern 1 is made from Hole 1');
  await page.getByTestId('confirm-delete').click();
  await expectVolume(page, BLOCK);
  await expect(tree(page)).not.toContainText('Pattern 1');
});

test('circular pattern: around the middle, then around a tapped hole', async ({ page }) => {
  await newBlock(page);
  await holeAt(page, 20, 15);
  await holeAt(page, 30, 15);
  await page.keyboard.press('o');
  // It starts at the middle of the part.
  await expect(page.getByTestId('axis-0')).toHaveValue('20');
  await expect(page.getByTestId('axis-1')).toHaveValue('15');
  await expectVolume(page, BLOCK - 5 * bore(5));
  await tapPart(page, 5, 25, 10);
  await expect(page.getByTestId('place-note')).toContainText("isn't a plain round side");
  // Tap the wall inside the middle hole.
  await tapPart(page, 20 - 2.4, 15 + 0.8, 8.5);
  await expect(page.getByTestId('axis-picked')).toBeVisible();
  await page.getByTestId('circular-n').fill('6');
  await expectVolume(page, BLOCK - 7 * bore(5));
  await page.getByTestId('feature-ok').click();
  // The middle hole moves; everything turns around its new place.
  await tree(page).getByText('Hole 1').click();
  await page.getByTestId('hole-x').fill('21');
  await page.getByTestId('feature-ok').click();
  await expectVolume(page, BLOCK - 7 * bore(5));
  await expect(page.getByTestId('fail-banner')).toHaveCount(0);
});

test('circular pattern started from the Check tab, where the part is shown turned', async ({
  page,
}) => {
  await newBlock(page);
  await holeAt(page, 30, 15);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.getByTestId('turn-part').getByRole('button', { name: 'Lay it down' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window.__cadabraTeen as Hook).snapshot().model?.bounds?.max[2] ?? 0),
    )
    .toBeCloseTo(30, 3);
  await page.getByTestId('tool-circular').click();
  await expect(page.getByTestId('axis-0')).toHaveValue('20');
  await expect(page.getByTestId('axis-1')).toHaveValue('15');
  await expectVolume(page, BLOCK - 4 * bore(5));
});

test('mirror: the whole part, some steps, a flat face, all in view', async ({ page }) => {
  await newBlock(page);
  await holeAt(page, 10, 10);
  await page.keyboard.press('m');
  await expectVolume(page, 2 * (BLOCK - bore(5)));
  // It got twice as long: all of it is brought into view.
  const view = (await page.getByTestId('teen-workspace').locator('canvas').first().boundingBox())!;
  await expect
    .poll(async () => {
      const [a, b] = [await screenPoint(page, -40, 0, 0), await screenPoint(page, 40, 0, 0)];
      return a.x > view.x && b.x < view.x + view.width;
    })
    .toBe(true);

  await page.getByRole('button', { name: 'Some steps' }).click();
  await expect(page.getByTestId('feature-error')).toContainText('the copy misses the part');
  await page.getByRole('button', { name: 'Whole part' }).click();
  await page.getByRole('button', { name: 'A flat face' }).click();
  await expect(page.getByTestId('feature-ok')).toBeDisabled();
  await tapPart(page, 20, 0, 5);
  await expect(page.getByTestId('mirror-face')).toContainText('Tap another face');
  await expectVolume(page, 2 * (BLOCK - bore(5)));
  await expect
    .poll(() =>
      page.evaluate(() => (window.__cadabraTeen as Hook).snapshot().model?.bounds?.min[1] ?? 0),
    )
    .toBeCloseTo(-30, 3);
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId('saved')).toHaveText('✓ Saved');
  await page.reload();
  await expectVolume(page, 2 * (BLOCK - bore(5)));
});

test('nothing to work on yet, and an empty start', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  for (const k of ['hole', 'pattern', 'circular', 'mirror']) {
    await page.getByTestId(`tool-${k}`).click();
    await expect(page.getByTestId('part-panel')).toContainText('Make an Extrude first');
  }
});

test('every tool is in reach on a tablet, big enough to tap', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Teen' }).click();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  for (const [width, height] of [
    [1194, 834],
    [1024, 768],
    [820, 1180],
  ] as const) {
    await page.setViewportSize({ width, height });
    const bar = page.getByRole('toolbar', { name: 'Tools' });
    expect(await bar.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    const all = [
      ...(await bar.getByRole('button').all()),
      page.getByTestId('shortcuts'),
      page.getByRole('button', { name: 'Fit', exact: true }),
    ];
    expect(all.length).toBe(13);
    for (const b of all) {
      const box = (await b.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(48);
      expect(box.height).toBeGreaterThanOrEqual(48);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      const cut = await b.evaluate((e) =>
        [...e.querySelectorAll('span, small')].some((x) => x.scrollWidth > x.clientWidth + 1),
      );
      expect(cut, await b.innerText()).toBe(false);
    }
  }
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });
  test('holes are placed with a finger', async ({ page }) => {
    await newBlock(page);
    await page.getByTestId('tool-hole').tap();
    const p = await screenPoint(page, 12, 12, 10);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.getByTestId('hole-x')).toHaveValue('12');
    await expectVolume(page, BLOCK - bore(5));
  });
});

test('in a scrolled panel, buttons stay put when an error comes and goes', async ({ page }) => {
  await newBlock(page);
  await holeAt(page, 6, 6);
  await page.getByTestId('tool-pattern').click();
  await page.getByTestId('row1-gap').fill('9');
  await page.getByTestId('row1-n').fill('9');
  await expect(page.getByTestId('feature-error')).toBeVisible();
  await page.getByTestId('grid').scrollIntoViewIfNeeded();
  await page.getByTestId('feature-panel').evaluate((e) => (e.scrollTop = e.scrollHeight));
  const y = async () => (await page.getByTestId('grid').boundingBox())!.y;
  const before = await y();
  await page.getByTestId('row1-n').evaluate((e: HTMLInputElement) => {
    e.value = '3';
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.getByTestId('feature-error')).toHaveCount(0);
  expect(Math.abs((await y()) - before)).toBeLessThan(1);
});
