// Milestone 6: 3D letters and "Draw and pull up".
import type { Page } from '@playwright/test';
import { expect, test, unlockDraw } from './fixtures';
import type { Feature, OutlineFeature, TextFeature } from '../../src/model/featureTree';
import { bounds, edgeCheck, parseStl } from '../helpers/printFiles';

test.setTimeout(150_000);

type Hook = NonNullable<Window['__cadabraWs']>;
// The test hook appears a moment after the screen does (and after a reload), so wait for it.
const hookReady = (page: Page) => page.waitForFunction(() => !!window.__cadabraWs);
const features = async (page: Page) => {
  await hookReady(page);
  return (await page.evaluate(() => (window.__cadabraWs as Hook).tree().features)) as Feature[];
};
const volume = (page: Page) =>
  page.evaluate(() => {
    const ws = window.__cadabraWs as Hook | undefined;
    const m = ws?.snapshot();
    return m?.model ? m.model.volume : -1;
  });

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

/** Click a spot of the drawing box given in mm from its middle (x right, y away from you). */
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
async function dragMm(page: Page, from: [number, number], to: [number, number]) {
  const a = await mmToPage(page, ...from);
  const b = await mmToPage(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
const draft = async (page: Page) => {
  await hookReady(page);
  return page.evaluate(() => (window.__cadabraWs as Hook).tree().draft ?? null);
};

const IN = 25.4;

test.describe('letters', () => {
  test('looking straight down, every letter is filled in (no missing top faces)', async ({
    page,
  }) => {
    await newBuild(page);
    await page.getByTestId('add-text').click();
    await page.getByTestId('word-input').fill('Cadabra');
    await expect.poll(async () => ((await features(page))[0] as TextFeature).text).toBe('Cadabra');
    // Wait for the model of THIS word (the first one, "Hi", is smaller).
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(9000);
    await hookReady(page);
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const ws = window.__cadabraWs!;
      const m = ws.snapshot().model!;
      return { ...ws.topDownPixels()!, volume: m.volume };
    });
    const thickness = ((await features(page))[0] as TextFeature).thickness;
    const footprintMm2 = r.volume / thickness; // what the tops of the letters add up to
    const seenMm2 = r.pixels / (r.pxPerMm * r.pxPerMm);
    // The tops fill the footprint (a little extra shows at the sides because of perspective).
    expect(seenMm2).toBeGreaterThan(footprintMm2 * 0.9);
    expect(seenMm2).toBeLessThan(footprintMm2 * 1.25);
  });

  test('type a word, resize, color, undo/redo, reload', async ({ page }) => {
    await newBuild(page);
    await page.getByTestId('add-text').click();
    await expect(page.getByTestId('word-input')).toBeVisible();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    expect(((await features(page))[0] as TextFeature).text).toBe('Hi');

    await page.getByTestId('word-input').fill('Cat');
    await expect.poll(async () => ((await features(page))[0] as TextFeature).text).toBe('Cat');
    const before = await volume(page);

    // Bigger letters: more volume.
    await page.getByRole('button', { name: 'Tall bigger', exact: true }).click();
    await expect.poll(() => volume(page), { timeout: 30_000 }).toBeGreaterThan(before * 1.2);
    const f = (await features(page))[0] as TextFeature;
    expect(f.size).toBeCloseTo(IN + IN / 4, 3);

    await page.getByRole('button', { name: 'Orange', exact: true }).click();
    expect(((await features(page))[0] as TextFeature).color).toBe('orange');

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(((await features(page))[0] as TextFeature).color).not.toBe('orange');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(((await features(page))[0] as TextFeature).color).toBe('orange');

    await page.reload();
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    const g = (await features(page))[0] as TextFeature;
    expect(g.text).toBe('Cat');
    expect(g.color).toBe('orange');
  });

  test('emoji, empty, spaces and very long words are handled kindly', async ({ page }) => {
    await newBuild(page);
    await page.getByTestId('add-text').click();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    const input = page.getByTestId('word-input');
    const word = async () => ((await features(page))[0] as TextFeature).text;

    await input.fill('😀😀');
    await expect(page.getByTestId('word-note')).toContainText('Type some letters');
    expect(await word()).toBe('Hi'); // nothing to build: the old word stays

    await input.fill('   ');
    await expect(page.getByTestId('word-note')).toContainText('Type some letters');
    expect(await word()).toBe('Hi');

    await input.fill('');
    expect(await word()).toBe('Hi');

    await input.fill('Go 😀 team');
    await expect(page.getByTestId('word-note')).toContainText("can't be made into letters");
    await expect.poll(word).toBe('Go team');

    await input.fill('Supercalifragilisticexpialidocious');
    await expect(page.getByTestId('word-note')).toContainText('Letters stop at');
    await expect.poll(word).toBe('Supercalifragi');
    // Still builds, and the engine never complained.
    await expect.poll(() => volume(page), { timeout: 60_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('build-error')).toHaveCount(0);

    // Leaving the box puts the real word back.
    await input.fill('😀');
    await input.blur();
    await expect(input).toHaveValue('Supercalifragi');
  });

  test('letters can be exported and print as a clean model', async ({ page }) => {
    await newBuild(page);
    await page.getByTestId('add-text').click();
    await page.getByTestId('word-input').fill('Hello');
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    await page.getByTestId('print-button').click();
    await expect(page.getByTestId('print-sheet')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByTestId('save-stl').click();
    const d = await download;
    const stream = (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>;
    const chunks: Uint8Array[] = [];
    for await (const c of stream) chunks.push(c);
    const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of chunks) {
      bytes.set(c, o);
      o += c.length;
    }
    const { triangleCount, mesh } = parseStl(bytes);
    expect(triangleCount).toBeGreaterThan(200);
    expect(bounds(mesh).min[2]).toBe(0);
    expect(edgeCheck(mesh)).toMatchObject({ open: 0, overused: 0 });
  });
});

test.describe('draw and pull up', () => {
  test('line, curve and circle: draw, pull up, done', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);

    // A triangle (drawn clockwise) whose second side bends outwards.
    await tap(page, -50, -30);
    await tap(page, 0, 40);
    await page.getByTestId('tool-curve').click();
    await tap(page, 50, -30);
    await expect(page.getByTestId('via-1')).toBeVisible();
    await page.getByTestId('tool-line').click();
    await tap(page, -50, -30); // the first dot again: closes the shape
    await expect(page.getByTestId('draw-note')).toContainText('Shape closed');
    await expect(page.getByTestId('draw-done')).toBeEnabled();

    let list = await features(page);
    expect(list).toHaveLength(1);
    const o = list[0] as OutlineFeature;
    expect(o.kind).toBe('outline');
    expect(o.shape.type).toBe('path');
    expect(await draft(page)).toBeNull();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    const v1 = await volume(page);

    await page.getByTestId('pull-plus').click();
    await expect
      .poll(async () => ((await features(page))[0] as OutlineFeature).height)
      .toBeCloseTo(IN / 2 + IN / 4, 3);
    await expect.poll(() => volume(page), { timeout: 30_000 }).toBeGreaterThan(v1 * 1.3);
    await page.getByTestId('pull-minus').click();
    await page.getByTestId('pull-minus').click();
    await expect
      .poll(async () => ((await features(page))[0] as OutlineFeature).height)
      .toBeCloseTo(IN / 4, 3);
    // Not thinner than a quarter inch: the minus button stops.
    await expect(page.getByTestId('pull-minus')).toBeEnabled();
    await page.getByTestId('pull-minus').click();
    await expect
      .poll(async () => ((await features(page))[0] as OutlineFeature).height)
      .toBeGreaterThan(0);

    await page.getByTestId('draw-done').click();
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(page.getByTestId('props-name')).toHaveText('Drawing');
    list = await features(page);
    expect(list).toHaveLength(1);

    // And a circle, from the Draw screen again.
    await openDraw(page);
    await page.getByTestId('tool-circle').click();
    await dragMm(page, [0, 0], [30, 0]);
    await expect(page.getByTestId('draw-note')).toContainText('Shape closed');
    list = await features(page);
    expect(list).toHaveLength(2);
    const c = list[1] as OutlineFeature;
    expect(c.shape).toEqual({ type: 'circle', radius: expect.closeTo(31.75, 2) });
    await page.getByTestId('draw-done').click();
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect.poll(() => volume(page), { timeout: 60_000 }).toBeGreaterThan(0);
  });

  test('a drawn circle becomes a hole in a box', async ({ page }) => {
    await newBuild(page);
    await page.getByTestId('add-box').click();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    const solid = await volume(page);
    const box = (await features(page))[0]!;
    await openDraw(page);
    await page.getByTestId('tool-circle').click();
    await dragMm(page, [box.position.x, box.position.y], [box.position.x + 6.35, box.position.y]);
    await expect(page.getByTestId('draw-done')).toBeEnabled();
    await page.getByTestId('pull-plus').click(); // taller than the box: cuts all the way through
    await page.getByTestId('draw-done').click();
    await page.getByRole('button', { name: 'Hole', exact: true }).click();
    await expect.poll(() => volume(page), { timeout: 60_000 }).toBeLessThan(solid * 0.98);
    await expect.poll(() => volume(page)).toBeGreaterThan(solid * 0.8);
  });

  test('crossing lines get a friendly message and nothing breaks', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await tap(page, -40, -40);
    await tap(page, 40, 40);
    await tap(page, 40, -40);
    await expect(page.getByTestId('draw-note')).toHaveCount(0);
    // This side would cross the first one.
    await tap(page, -40, 40);
    await expect(page.getByTestId('draw-note')).toContainText('would cross another one');
    expect((await draft(page))!.segs).toHaveLength(2); // the crossing side was not added
    expect(await features(page)).toHaveLength(0);
    // Drawing goes on from where it was.
    await tap(page, 0, -60);
    await expect(page.getByTestId('draw-note')).toHaveCount(0);
    expect((await draft(page))!.segs).toHaveLength(3);
  });

  test('tapping the same dot twice, tiny and unclosed shapes are all fine', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await tap(page, 0, 0);
    await tap(page, 25.4, 0);
    await tap(page, 25.4, 0); // same dot again
    await expect(page.getByTestId('draw-note')).toContainText('already a dot');
    expect((await draft(page))!.segs).toHaveLength(1);
    // Done is not possible while nothing is closed.
    await expect(page.getByTestId('draw-done')).toBeDisabled();
    // Going back over the first side would fold the drawing onto itself: refused.
    await tap(page, 15, 0);
    await expect(page.getByTestId('draw-note')).toContainText('cross');
    expect(await features(page)).toHaveLength(0);
    // Leaving with an unclosed drawing keeps it for later.
    await page.getByTestId('draw-back').click();
    await expect(page.getByTestId('workspace')).toBeVisible();
    expect((await draft(page))!.segs).toHaveLength(1);
    await expect(page.getByTestId('open-draw')).toHaveAttribute('aria-label', /keep going/);
    await openDraw(page);
    await expect(page.getByTestId('node-1')).toBeVisible();
  });

  test('undo takes back the last dot, even after closing', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await expect(page.getByTestId('draw-undo')).toBeDisabled();
    await tap(page, -40, -30);
    await tap(page, 40, -30);
    await tap(page, 0, 40);
    expect((await draft(page))!.segs).toHaveLength(2);
    await page.getByTestId('draw-undo').click();
    expect((await draft(page))!.segs).toHaveLength(1);
    await tap(page, 0, 40);
    await tap(page, -40, -30); // close
    await expect(page.getByTestId('draw-done')).toBeEnabled();
    expect(await features(page)).toHaveLength(1);
    await page.getByTestId('draw-undo').click(); // opens the shape again
    expect(await features(page)).toHaveLength(0);
    expect((await draft(page))!.segs).toHaveLength(2);
    await expect(page.getByTestId('draw-done')).toBeDisabled();
    // Undo all the way: the drawing is gone, and Undo can't go into the build behind it.
    await page.getByTestId('draw-undo').click();
    await page.getByTestId('draw-undo').click();
    await page.getByTestId('draw-undo').click();
    expect(await draft(page)).toBeNull();
    await expect(page.getByTestId('draw-undo')).toBeDisabled();
  });

  test('start over, erase a dot and drag a dot', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await tap(page, -40, -30);
    await tap(page, 40, -30);
    await tap(page, 40, 40);
    await tap(page, -40, 40);
    expect((await draft(page))!.segs).toHaveLength(3);
    // Drag the last dot.
    await dragMm(page, [-40, 40], [-20, 40]);
    await expect
      .poll(async () => (await draft(page))!.segs[2]!.to.map((n) => Math.round(n * 100) / 100))
      .toEqual([-19.05, 38.1]);
    // Erase the last dot.
    await page.getByTestId('tool-erase').click();
    await tap(page, -19.05, 38.1);
    expect((await draft(page))!.segs).toHaveLength(2);
    await page.getByTestId('draw-start-over').click();
    expect(await draft(page)).toBeNull();
    expect(await features(page)).toHaveLength(0);
  });

  test('a reload in the middle of a drawing keeps it', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await tap(page, -40, -30);
    await tap(page, 40, -30);
    await tap(page, 0, 40);
    await page.reload();
    await expect(page.getByTestId('draw-mode')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('node-2')).toBeVisible();
    await tap(page, -40, -30); // close it
    await expect(page.getByTestId('draw-done')).toBeEnabled();
    // (Two reloads before the build has even shown count as a crash and go Home; wait.)
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    // And a reload while pulling it up.
    await page.reload();
    await expect(page.getByTestId('draw-mode')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('draw-done')).toBeEnabled();
    await page.getByTestId('pull-plus').click();
    await page.getByTestId('draw-done').click();
    await expect(page.getByTestId('workspace')).toBeVisible();
    // (Same as above: let the build show before reloading again.)
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    await page.reload();
    await expect(page.getByTestId('workspace')).toBeVisible();
    expect(await features(page)).toHaveLength(1);
  });

  test('a drawn shape prints', async ({ page }) => {
    await newBuild(page);
    await openDraw(page);
    await tap(page, -40, -30);
    await tap(page, 40, -30);
    await tap(page, 0, 40);
    await tap(page, -40, -30);
    await page.getByTestId('draw-done').click();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 30_000 });
  });
});

test('letters work offline after the first load (the font is saved too)', async ({
  page,
  context,
}) => {
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((r) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true }),
      );
    }
  });
  await context.setOffline(true);
  await page.reload();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('add-text').click();
  await page.getByTestId('word-input').fill('Offline');
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId('build-error')).toHaveCount(0);
});

test.describe('the letters font cannot be downloaded', () => {
  // Without a service worker, so the blocked download is the only way to get the font.
  test.use({ serviceWorkers: 'block' });

  test('letters show a friendly message, other shapes still build, and it recovers', async ({
    page,
  }) => {
    let failed = 0;
    page.on('requestfailed', (r) => {
      if (r.url().endsWith('.ttf')) failed++;
    });
    await page.route('**/*.ttf', (r) => r.abort());
    await newBuild(page);
    await page.getByTestId('add-box').click();
    await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
    await page.getByTestId('add-text').click();
    await expect(page.getByTestId('build-error')).toBeVisible({ timeout: 30_000 });
    expect(failed).toBeGreaterThan(0);
    // Nothing is lost: the box is still shown and the project has both shapes.
    expect(await volume(page)).toBeGreaterThan(0);
    expect(await features(page)).toHaveLength(2);
    // Back online: the next change builds the letters.
    await page.unroute('**/*.ttf');
    await page.getByRole('button', { name: 'Tall bigger', exact: true }).click();
    await expect(page.getByTestId('build-error')).toHaveCount(0, { timeout: 30_000 });
  });
});
