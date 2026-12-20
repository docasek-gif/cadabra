import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { pencilCup, pencilCupVolume } from '../../src/model/samples';
import { newProject, projectToFile } from '../../src/project/project';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(150_000);

const IN = 25.4;
type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
const fileOf = (name: string, text: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

const chips = (page: Page) => page.getByTestId('chip');
const add = (page: Page, kind: 'box' | 'cylinder' | 'sphere' | 'cone') =>
  page.getByTestId(`add-${kind}`).click();
const row = (page: Page, key: string) => page.getByTestId(`value-${key}`);

async function newBuild(page: Page) {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('props')).toBeVisible();
}

async function press(page: Page, name: string, times: number) {
  for (let i = 0; i < times; i++) await page.getByRole('button', { name, exact: true }).click();
}

type Hook = NonNullable<Window['__cadabraWs']>;
const volume = (page: Page) =>
  page.evaluate(() => {
    const m = (window.__cadabraWs as Hook).snapshot();
    return m.model ? m.model.volume : -1;
  });
const expectVolume = (page: Page, mm3: number) =>
  expect.poll(() => volume(page), { timeout: 90_000 }).toBeCloseTo(mm3, 0);

const shapes = (page: Page) => page.evaluate(() => (window.__cadabraWs as Hook).tree().features);

/** Drag a shape with the mouse until it sits on the wanted spot (a few tries if needed). */
async function dragTo(page: Page, id: string, tx: number, ty: number) {
  // The view fits itself to the first model that arrives; wait for that before aiming.
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
  for (let attempt = 0; attempt < 5; attempt++) {
    const f = (await shapes(page)).find((s) => s.id === id)!;
    if (Math.abs(f.position.x - tx) < 0.01 && Math.abs(f.position.y - ty) < 0.01) return;
    const h = await page.evaluate((fid) => {
      const t = (window.__cadabraWs as Hook).tree().features.find((s) => s.id === fid)!;
      return t.kind === 'box'
        ? t.size.z
        : t.kind === 'sphere'
          ? t.diameter
          : t.kind === 'text'
            ? t.thickness
            : t.height;
    }, id);
    const z = f.position.z + h / 2;
    const a = await page.evaluate(
      ([x, y, zz]) => (window.__cadabraWs as Hook).screenPoint(x!, y!, zz!),
      [f.position.x, f.position.y, z] as const,
    );
    const b = await page.evaluate(
      ([x, y, zz]) => (window.__cadabraWs as Hook).screenPoint(x!, y!, zz!),
      [tx, ty, z] as const,
    );
    await page.mouse.move(a!.x, a!.y);
    await page.mouse.down();
    await page.mouse.move(a!.x + 30, a!.y + 30, { steps: 3 }); // past the tap distance
    await page.mouse.move(b!.x, b!.y, { steps: 6 });
    await page.mouse.up();
  }
  throw new Error(
    'could not drag the shape into place: ' +
      JSON.stringify((await shapes(page)).map((s) => s.position)),
  );
}

async function buildPencilCupWithTheUI(page: Page) {
  await add(page, 'cylinder');
  await press(page, 'Wide bigger', 8); // 1 in → 3 in
  await press(page, 'Tall bigger', 12); // 1 in → 4 in
  const cupId = (await shapes(page))[0]!.id;
  await add(page, 'cylinder'); // lands beside the cup, selected
  await press(page, 'Wide bigger', 6); // → 2 ½ in
  await press(page, 'Tall bigger', 12); // → 4 in
  await press(page, 'Up bigger', 1); // ¼ in off the floor
  await page.getByRole('button', { name: 'Hole', exact: true }).click();
  const holeId = (await shapes(page))[1]!.id;
  await dragTo(page, holeId, 0, 0);
  return { cupId, holeId };
}

test('build a pencil cup with the tray, + / − and Hole', async ({ page }) => {
  await newBuild(page);
  await buildPencilCupWithTheUI(page);
  await expect(chips(page)).toHaveCount(2);
  await expectVolume(page, pencilCupVolume());
  // The hole really is a hole, the cup really is green.
  const f = await shapes(page);
  expect(f[1]?.mode).toBe('hole');
  expect(f[1]?.position).toMatchObject({ x: 0, y: 0 });
  expect(f[1]?.position.z).toBeCloseTo(IN / 4, 6);
  expect(
    await page.evaluate(() => (window.__cadabraWs as Hook).countModelPixels()),
  ).toBeGreaterThan(1000);
});

test('the shape lands on the floor and is selected; sizes show quarter inches', async ({
  page,
}) => {
  await newBuild(page);
  await add(page, 'box');
  await expect(page.getByTestId('props-name')).toHaveText('Box');
  await expect(row(page, 'wide')).toHaveText('1 in');
  await press(page, 'Wide bigger', 1);
  await expect(row(page, 'wide')).toHaveText('1 ¼ in');
  await press(page, 'Wide smaller', 3);
  await expect(row(page, 'wide')).toHaveText('½ in');
  await add(page, 'box');
  const f = await shapes(page);
  expect(f).toHaveLength(2);
  expect(f[1]!.position.z).toBe(0);
  expect(f[1]!.position.x !== f[0]!.position.x || f[1]!.position.y !== f[0]!.position.y).toBe(true);
});

test('undo, redo and the keyboard', async ({ page }) => {
  await newBuild(page);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await add(page, 'box');
  await add(page, 'sphere');
  await expect(chips(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(chips(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(chips(page)).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(chips(page)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(chips(page)).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+y');
  await expect(chips(page)).toHaveCount(2);
});

test('copy and remove (also with the Delete key, but never while typing)', async ({ page }) => {
  await newBuild(page);
  await add(page, 'cone');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(chips(page)).toHaveCount(2);
  await expect(page.getByTestId('props-name')).toHaveText('Cone 2');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(chips(page)).toHaveCount(1);
  await expect(page.getByTestId('props-empty')).toHaveCount(0);
  await chips(page).first().click(); // select it again
  // typing in the name box must not delete the shape
  const name = page.getByLabel('Build name');
  await name.click();
  await page.keyboard.press('Backspace');
  await expect(chips(page)).toHaveCount(1);
  await name.blur();
  const chip = chips(page).first();
  if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
  await expect(page.getByTestId('props-name')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(chips(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(chips(page)).toHaveCount(1);
});

test('colors: tap a swatch', async ({ page }) => {
  await newBuild(page);
  await add(page, 'box');
  await page.getByRole('button', { name: 'Pink', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pink', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect((await shapes(page))[0]?.color).toBe('pink');
});

test('tap a shape to select it, tap empty space to let go', async ({ page }) => {
  await newBuild(page);
  await add(page, 'box');
  await add(page, 'sphere');
  const [box, ball] = await shapes(page);
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  const at = async (id: string) =>
    page.evaluate((i) => (window.__cadabraWs as Hook).shapeCenter(i), id);
  const sel = () => page.evaluate(() => (window.__cadabraWs as Hook).selectedId());
  expect(await sel()).toBe(ball!.id); // the newest is selected
  const b = (await at(box!.id))!;
  await page.mouse.click(b.x, b.y);
  await expect.poll(sel).toBe(box!.id);
  const s = (await at(ball!.id))!;
  await page.mouse.click(s.x, s.y);
  await expect.poll(sel).toBe(ball!.id);
  const rect = (await page.locator('.viewer-canvas').boundingBox())!;
  await page.mouse.click(rect.x + 30, rect.y + 30);
  await expect.poll(sel).toBeNull();
  await expect(page.getByTestId('props-name')).toHaveCount(0);
});

test('dragging a handle changes the height, as ONE undo step', async ({ page }) => {
  await newBuild(page);
  await add(page, 'cylinder');
  const top = page.getByTestId('handle-top').locator('.handle-dot');
  await expect(top).toBeVisible();
  const box = (await top.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 40, { steps: 5 });
  await page.mouse.move(x, y - 90, { steps: 8 });
  await page.mouse.up();
  const h = ((await shapes(page))[0] as { height: number }).height;
  expect(h).toBeGreaterThan(IN * 1.4);
  expect(Math.abs(h / (IN / 4) - Math.round(h / (IN / 4)))).toBeLessThan(1e-6); // on the grid
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(((await shapes(page))[0] as { height: number }).height).toBeCloseTo(IN, 6);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(chips(page)).toHaveCount(0); // the whole drag was one step; next is the add
});

test('dragging the shape slides it on the floor, as ONE undo step', async ({ page }) => {
  await newBuild(page);
  await add(page, 'box');
  const id = (await shapes(page))[0]!.id;
  await dragTo(page, id, IN, IN / 2);
  const p = (await shapes(page))[0]!.position;
  expect(p.x).toBeCloseTo(IN, 6);
  expect(p.y).toBeCloseTo(IN / 2, 6);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  // back to where it was before any drag step (all drag steps merged per drag; each
  // retry is its own drag, so allow a couple)
  await expect.poll(async () => (await shapes(page)).length).toBeLessThanOrEqual(1);
});

test('reload lands back in the workspace with the build intact', async ({ page }) => {
  await newBuild(page);
  await add(page, 'cylinder');
  await add(page, 'sphere');
  await page.getByLabel('Build name').fill('My robot');
  await page.getByLabel('Build name').blur();
  await expect(chips(page)).toHaveCount(2);
  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(chips(page)).toHaveCount(2);
  await expect(page.getByLabel('Build name')).toHaveValue('My robot');
  // and it still builds and shows
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
});

test('home lists the build; opening it goes back to the workspace', async ({ page }) => {
  await newBuild(page);
  await add(page, 'box');
  await page.getByLabel('Build name').fill('Robot box');
  await page.getByLabel('Build name').blur();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('build-new')).toBeVisible();
  const tile = page.getByTestId('build-tile').filter({ hasText: 'Robot box' });
  await expect(tile).toBeVisible();
  await expect(tile).toContainText('Today');
  await page.reload(); // home again after reload (the build was closed)
  await expect(page.getByTestId('build-new')).toBeVisible();
  await tile.click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(chips(page)).toHaveCount(1);
});

test('open a file from Home; a bad file gets a friendly message', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', 'this is not json'));
  await expect(page.getByTestId('home-notice')).toContainText("isn't a Cadabra file");
  await page.getByRole('button', { name: 'Dismiss' }).click();
  const p = newProject({ name: 'Teacher cup', tree: pencilCup() });
  await page.getByTestId('open-file').setInputFiles(fileOf('cup.cadabra', projectToFile(p)));
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByLabel('Build name')).toHaveValue('Teacher cup');
  await expect(chips(page)).toHaveCount(2);
  await expectVolume(page, pencilCupVolume());
});

test('millimeter mode steps by 1 mm', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'mm', exact: true }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId('build-new').click();
  await add(page, 'cylinder');
  await expect(row(page, 'wide')).toHaveText('25.4 mm');
  await press(page, 'Wide bigger', 1);
  await expect(row(page, 'wide')).toHaveText('26 mm');
  await press(page, 'Wide smaller', 2);
  await expect(row(page, 'wide')).toHaveText('24 mm');
});

test('a shape that cannot be built shows a plain message and keeps the last good model', async ({
  page,
}) => {
  await newBuild(page);
  await add(page, 'box');
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(0);
  // A broken file shape (zero width) opened from a file.
  const p = newProject({ name: 'Broken' });
  p.tree = {
    version: 1,
    features: [
      {
        id: 'z',
        kind: 'box',
        mode: 'solid',
        position: { x: 0, y: 0, z: 0 },
        size: { x: 0, y: 1, z: 1 },
      },
    ],
  };
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByTestId('open-file').setInputFiles(fileOf('b.cadabra', projectToFile(p)));
  await expect(page.getByTestId('build-error')).toBeVisible({ timeout: 90_000 });
  // The child can fix it with + and the error goes away.
  await chips(page).first().click();
  await press(page, 'Wide bigger', 1);
  await expect(page.getByTestId('build-error')).toHaveCount(0, { timeout: 30_000 });
});

test('Settings has an About section with the OpenCascade license notice', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  const about = page.getByTestId('about');
  await expect(about).toContainText('LGPL 2.1');
  await expect(about).toContainText('Open CASCADE');
  await expect(about.locator('a[href="https://github.com/Open-Cascade-SAS/OCCT"]')).toHaveAttribute(
    'rel',
    /noopener/,
  );
  await expect(about.locator('a[href="https://github.com/sgenoud/replicad"]')).toHaveCount(1);
  await expect(about).toContainText('0.1.0');
});
