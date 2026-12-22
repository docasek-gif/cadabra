// Screenshots of each screen, saved into docs/screenshots/ (npm run screens).
// Not part of the normal test run, so ordinary runs never rewrite the images.
import { expect, test, unlockDraw } from './fixtures';
import { box, emptyTree, sphere } from '../../src/model/featureTree';
import { text } from '../../src/model/featureTree';
import { cylinder, type Feature } from '../../src/model/featureTree';
import { featureCenter } from '../../src/model/geometry';
import { pencilCup } from '../../src/model/samples';
import { newProject, projectToFile } from '../../src/project/project';
import { add, dragTo, press, shapes, stepNum } from '../helpers/lessonUi';
import { addCircle, newSketch, setDim } from '../../src/model/sketchEdit';
import { addPremade } from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import type { SketchPlane } from '../../src/model/teenTypes';
import { cut, extrude, ok, rectSketch, teenTree } from '../helpers/teen';
import { circleSketch } from '../helpers/teen';
import { addLine, addRect, type EditResult } from '../../src/model/sketchEdit';
import { brokenBuild, mixedBuild } from '../helpers/modes';
import { addCon, setAngle, type ConResult } from '../../src/model/sketchCons';

test.setTimeout(120_000);

const shot = (name: string) => ({ path: `docs/screenshots/${name}.png` });

test('home', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-name')).toHaveText('Cadabra');
  await page.screenshot(shot('m3-home'));
});

test('?dev page with saving', async ({ page }) => {
  await page.goto('./?dev');
  await page.getByRole('button', { name: 'Pencil cup' }).click();
  await page.getByLabel('Build name').fill('Pencil cup');
  await page.getByLabel('Build name').press('Enter');
  await expect(page.getByTestId('dev-volume')).toHaveAttribute('data-mm3', /\d/, {
    timeout: 90_000,
  });
  await expect(page.getByTestId('dev-save')).toHaveText('Saved');
  await page.screenshot(shot('m3-dev-saving'));
});

// ---- Milestone 4: kid workspace ----

type FilePayload = Exclude<
  Parameters<import('@playwright/test').Page['setInputFiles']>[1],
  string | string[]
>;
const fileOf = (name: string, text: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

async function openFile(
  page: import('@playwright/test').Page,
  name: string,
  tree: ReturnType<typeof emptyTree>,
) {
  const p = newProject({ name, tree });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('workspace')).toBeVisible();
}

test('M4 home with builds', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await openFile(page, 'Robot box', {
    version: 1,
    features: [box({ name: 'Body', color: 'orange' })],
  });
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('build-tile')).toHaveCount(2);
  await page.screenshot(shot('m4-home'));
});

test('M4 workspace: pencil cup, inner tube selected as a hole', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.getByTestId('chip').filter({ hasText: 'Inside' }).click();
  await page.waitForTimeout(500);
  await page.screenshot(shot('m4-workspace-hole-selected'));
});

test('M4 workspace: nothing selected', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot(shot('m4-workspace-nothing-selected'));
});

test('M4 settings and About', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('about')).toBeVisible();
  await page.screenshot(shot('m4-settings-about'));
});

// ---- Milestone 5: printing ----

async function openPencilCup(page: import('@playwright/test').Page) {
  await page.goto('./');
  await openFile(page, 'Pencil cup', pencilCup());
  await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(500);
}

test('M5 workspace: Ready to print badge', async ({ page }) => {
  await openPencilCup(page);
  await page.screenshot(shot('m5-workspace-ready'));
});

test('M5 print screen: good model', async ({ page }) => {
  await openPencilCup(page);
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-ready')).toBeVisible();
  await page.screenshot(shot('m5-print-good'));
});

test('M5 workspace and print screen: floating ball warning', async ({ page }) => {
  await page.goto('./');
  await openFile(page, 'Floating ball', {
    version: 1,
    features: [
      box({ id: 'base', name: 'Base', size: { x: 50.8, y: 50.8, z: 12.7 } }),
      sphere({
        id: 'ball',
        name: 'Ball',
        diameter: 25.4,
        color: 'orange',
        position: { x: 0, y: 0, z: 50.8 },
      }),
    ],
  });
  await expect(page.getByTestId('badge-warn')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot(shot('m5-workspace-warning'));
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-issue')).toBeVisible();
  await page.screenshot(shot('m5-print-warning'));
});

test('M5 settings: printer', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('printer-bambu-p1s')).toBeVisible();
  await page.screenshot(shot('m5-settings-printer'));
});

// ---- Milestone 6: letters and drawing ----

type Pg = import('@playwright/test').Page;
async function mmPoint(page: Pg, x: number, y: number) {
  const r = (await page.getByTestId('draw-canvas').boundingBox())!;
  const scale = Math.min(r.width, r.height) / (8 * 25.4);
  return { x: r.x + r.width / 2 + x * scale, y: r.y + r.height / 2 - y * scale };
}
async function tapMm(page: Pg, x: number, y: number) {
  const p = await mmPoint(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.up();
}
async function startDrawing(page: Pg) {
  await unlockDraw(page);
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('draw-canvas')).toBeVisible();
}

// A tag with a round bottom, drawn clockwise: three straight sides and one curve.
async function drawHook(page: Pg, close: boolean) {
  await tapMm(page, -25.4, 50.8);
  await tapMm(page, 25.4, 50.8);
  await tapMm(page, 25.4, -6.35);
  await page.getByTestId('tool-curve').click();
  await tapMm(page, -25.4, -6.35);
  await page.getByTestId('tool-line').click();
  if (close) await tapMm(page, -25.4, 50.8); // back to the first dot
}

test('M6 drawing screen, mid-drawing', async ({ page }) => {
  await startDrawing(page);
  await drawHook(page, false);
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().status), { timeout: 90_000 })
    .toBe('ready');
  await page.waitForTimeout(500);
  await page.mouse.move(5, 5);
  await expect(page.getByTestId('draw-size')).toBeVisible();
  await page.screenshot(shot('m6-draw-mid-drawing'));
});

test('M6 drawing screen, closed and pulled up', async ({ page }) => {
  await startDrawing(page);
  await drawHook(page, true);
  await expect(page.getByTestId('draw-done')).toBeEnabled();
  await page.getByTestId('pull-plus').click();
  await expect(page.getByTestId('pull-size')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await page.screenshot(shot('m6-draw-pulled-up'));
  await page.getByTestId('draw-done').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(600);
  await page.screenshot(shot('m6-workspace-drawn-shape'));
});

test('M6 drawing screen, crossing lines message', async ({ page }) => {
  await startDrawing(page);
  await tapMm(page, -38.1, -38.1);
  await tapMm(page, 38.1, 38.1);
  await tapMm(page, 38.1, -38.1);
  await tapMm(page, -38.1, 38.1);
  await expect(page.getByTestId('draw-note')).toContainText('would cross another one');
  await page.mouse.move(5, 5);
  await page.screenshot(shot('m6-draw-crossing-message'));
});

test('M6 workspace with letters', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('add-text').click();
  await page.getByTestId('word-input').fill('Cadabra');
  await page.getByRole('button', { name: 'Pink', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(800);
  await page.screenshot(shot('m6-workspace-letters'));
});

// ---- Milestone 7: lessons and teacher files ----

async function viewIt(page: Pg) {
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(700);
}

/** Play the pencil cup lesson up to (and including) the given step number being current. */
async function cupUpTo(page: Pg, step: number) {
  await page.getByTestId('lesson-pencil-cup').click();
  await expect(page.getByTestId('step-card')).toBeVisible();
  await add(page, 'cylinder');
  if (step <= 2) return;
  await press(page, 'Tall bigger', 8);
  if (step <= 3) return;
  await press(page, 'Wide bigger', 4);
  if (step <= 4) return;
  await add(page, 'cylinder');
  if (step <= 5) return;
  await page.getByRole('button', { name: 'Hole', exact: true }).click();
  if (step <= 6) return;
  await dragTo(page, (await shapes(page))[1]!.id, 0, 0);
  if (step <= 7) return;
  await press(page, 'Up bigger', 1);
  await press(page, 'Tall bigger', 7);
}

test('M7 home with the lessons row (one done, one half way)', async ({ page }) => {
  await page.goto('./');
  await cupUpTo(page, 8); // finishes the pencil cup
  await expect(page.getByTestId('step-title')).toHaveText('You did it!');
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByTestId('lesson-wall-hook').click();
  await expect(page.getByTestId('step-card')).toBeVisible();
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('draw-canvas')).toBeVisible();
  for (const [x, y] of [
    [-25.4, 50.8],
    [25.4, 50.8],
    [25.4, -25.4],
    [0, -25.4],
    [0, 25.4],
    [-25.4, 25.4],
    [-25.4, 50.8],
  ] as const) {
    await tapMm(page, x, y);
  }
  await page.getByTestId('pull-plus').click();
  await expect(stepNum(page)).toHaveText('3');
  await page.getByTestId('draw-back').click();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('lesson-wall-hook')).toHaveAttribute('data-state', 'going');
  await expect(page.getByTestId('build-tile')).toHaveCount(2);
  await page.screenshot(shot('m7-home-lessons'));
});

test('M7 workspace with a step card: make it a hole', async ({ page }) => {
  await page.goto('./');
  await cupUpTo(page, 5); // the second tube is added and selected: step 5, "Make it a hole"
  await expect(page.getByTestId('step-title')).toHaveText('Make it a hole');
  await viewIt(page);
  await page.screenshot(shot('m7-workspace-step-card'));
});

test('M7 finished lesson', async ({ page }) => {
  await page.goto('./');
  await cupUpTo(page, 8);
  await expect(page.getByTestId('step-title')).toHaveText('You did it!');
  await viewIt(page);
  await page.screenshot(shot('m7-lesson-done'));
});

test('M7 wall hook in the drawing screen', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('lesson-wall-hook').click();
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('draw-canvas')).toBeVisible();
  for (const [x, y] of [
    [-25.4, 50.8],
    [25.4, 50.8],
    [25.4, -25.4],
    [0, -25.4],
    [0, 25.4],
    [-25.4, 25.4],
  ] as const) {
    await tapMm(page, x, y);
  }
  await expect(page.getByTestId('step-title')).toHaveText('Draw a hook');
  await page.mouse.move(5, 5);
  await page.screenshot(shot('m7-wallhook-drawing'));
  await tapMm(page, -25.4, 50.8);
  await expect(page.getByTestId('draw-note')).toContainText('closed');
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.waitForTimeout(900);
  await page.mouse.move(5, 5);
  await page.screenshot(shot('m7-wallhook-pull-up'));
});

test('M7 teacher instructions', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('open-file').setInputFiles('docs/teacher-files/name-tag.cadabra');
  await expect(page.getByTestId('step-card')).toBeVisible();
  await viewIt(page);
  await page.screenshot(shot('m7-teacher-steps'));
});

test('M7 measuring step of Fit a cap', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('lesson-fit-a-cap').click();
  await expect(page.getByTestId('step-measure')).toBeVisible();
  await page.getByTestId('measure-plus').click();
  await page.getByTestId('measure-plus').click();
  await page.screenshot(shot('m7-fit-a-cap-measure'));
});

test('M7 locked Draw tile and its note', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('draw-locked-note')).toBeVisible();
  await page.screenshot(shot('m7-draw-locked'));
});

test('M7 settings: grown-up and teacher file maker', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByTestId('teacher-open').click();
  await page.getByTestId('teacher-title').fill('Robot day');
  await page.getByTestId('teacher-step-0').fill('Add a box for the body.');
  await page.getByTestId('teacher-step-1').fill('Add a ball for the head.');
  await page.screenshot(shot('m7-settings-teacher'));
});

// ---- Milestone 8: Cadabra Teen ----

/** A desk organizer like the teen mockup: a 3.5 × 3.5 × 2 in block, three Ø 0.875 in pen holes
 * sketched on its top face (one spacing not typed yet), cut through. */
function deskOrganizer(sizedAll = false) {
  const IN = 25.4;
  const topFace = { o: [0, 0, 2 * IN], n: [0, 0, 1], x: [1, 0, 0] } as SketchPlane;
  let s2 = newSketch('s2', 'Sketch 2', topFace, { face: 'top' });
  const xs = [0.7, 1.75, 2.8];
  for (const x of xs) s2 = ok(addCircle(s2, { at: [x * IN, 1.75 * IN] }, 0.4375 * IN));
  s2.entities.forEach((e) => (s2 = ok(setDim(s2, { t: 'r', e: e.id }, 0.4375 * IN))));
  const centers = s2.entities.map((e) => (e as { c: string }).c);
  centers.forEach((c, i) => {
    s2 = ok(setDim(s2, { t: 'dy', a: 'O', b: c }, 1.75 * IN));
    if (i !== 1 || sizedAll) s2 = ok(setDim(s2, { t: 'dx', a: 'O', b: c }, xs[i]! * IN));
  });
  return teenTree(
    rectSketch('s1', 3.5 * IN, 3.5 * IN),
    extrude('x1', 's1', 2 * IN, { name: 'Extrude 1' }),
    s2,
    cut('c1', 's2'),
  );
}

async function openTeen(page: import('@playwright/test').Page, tree: ReturnType<typeof emptyTree>) {
  await page.addInitScript(() =>
    localStorage.setItem(
      'cadabra.settings.v1',
      JSON.stringify({ mode: 'teen', unit: 'in', printer: 'bambu-p1s', drawUnlocked: false }),
    ),
  );
  await page.goto('./');
  const p = newProject({ name: 'Desk organizer', tree });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
}

test('M8 home in teen mode', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('build-tile')).toHaveCount(1);
  await page.screenshot(shot('m8-home-teen'));
});

test('M8 sketch on the top face, sizes and one missing', async ({ page }) => {
  await openTeen(page, deskOrganizer());
  await page.getByTestId('tree-s2').click();
  await page.getByTestId('edit-sketch').click();
  await expect(page.getByTestId('missing-pill')).toContainText('1 size missing');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByTestId('tool-line').click();
  await page.waitForTimeout(800);
  await page.screenshot(shot('m8-sketch'));
});

test('M8 part after extrude and cut, with the feature tree', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  await page.waitForTimeout(800);
  await page.screenshot(shot('m8-part'));
});

test('M8 rollback bar part way', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  const bar = page.getByTestId('rollback-bar');
  await bar.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(bar).toHaveAttribute('aria-valuenow', '2');
  await page.locator('.tw-stage').click({ position: { x: 5, y: 300 } });
  await page.waitForTimeout(1500);
  await page.screenshot(shot('m8-rollback'));
});

test('M8 a feature that fails', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  await page.getByTestId('tree-c1').click();
  await page.getByTestId('choice-up').click();
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId('fail-banner')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.screenshot(shot('m8-failed'));
});

test('M8 shortcuts list', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  await page.getByTestId('shortcuts').click();
  await expect(page.getByTestId('keys-sheet')).toBeVisible();
  await page.screenshot(shot('m8-shortcuts'));
});

// --- Polish 1a: ready-made flat shapes ----------------------------------------------------

test('Polish 1a kid Draw: the shape picker is open', async ({ page }) => {
  await startDrawing(page);
  await page.getByTestId('tool-shapes').click();
  await expect(page.getByTestId('shape-row')).toBeVisible();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  await page.screenshot(shot('polish1a-draw-shape-picker'));
});

test('Polish 1a kid Draw: a hexagon placed, with its size dot', async ({ page }) => {
  await startDrawing(page);
  await page.getByTestId('tool-shapes').click();
  await page.getByTestId('shape-hexagon').click();
  await expect(page.getByTestId('draw-note')).toContainText('Shape placed');
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await page.mouse.move(5, 5);
  await page.screenshot(shot('polish1a-draw-hexagon'));
});

test('Polish 1a kid Draw: a pentagon made bigger and pulled up', async ({ page }) => {
  await startDrawing(page);
  await page.getByTestId('tool-shapes').click();
  await page.getByTestId('shape-pentagon').click();
  const h = (await page.locator('.size-handle').boundingBox())!;
  const a = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
  const to = await mmPoint(page, 63.5, 0); // 5 in across
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(to.x, a.y, { steps: 8 });
  await page.mouse.up();
  await page.getByTestId('pull-plus').click();
  await page.getByTestId('pull-plus').click();
  await expect(page.getByTestId('pull-size')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(40000);
  await page.waitForTimeout(1000);
  await page.mouse.move(5, 5);
  await page.screenshot(shot('polish1a-draw-pulled-up'));
});

/** A teen sketch of a ready-made rectangle (2½ × 1½ in) that is not yet placed from the origin. */
test('Polish 1a teen sketch: a rectangle and its sizes', async ({ page }) => {
  const IN = 25.4;
  const sk = ok(
    addPremade(
      newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' }),
      { kind: 'rectangle', w: 2.5 * IN, h: 1.5 * IN },
      [1.75 * IN, 1 * IN],
    ),
  );
  // A part with nothing built yet (only a sketch), so wait for the engine, not for a model.
  await page.addInitScript(() =>
    localStorage.setItem(
      'cadabra.settings.v1',
      JSON.stringify({ mode: 'teen', unit: 'in', printer: 'bambu-p1s', drawUnlocked: false }),
    ),
  );
  await page.goto('./');
  const p = newProject({ name: 'Rectangle', tree: teenTree(sk) });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status ?? null), {
      timeout: 90_000,
    })
    .toBe('ready');
  await page.getByTestId('tree-s1').click();
  await page.getByTestId('edit-sketch').click();
  await expect(page.getByTestId('missing-pill')).toContainText('2 sizes missing');
  await page.getByTestId('tool-shapes').click();
  await expect(page.getByTestId('shape-bar')).toBeVisible();
  await page.getByTestId('shape-rectangle').click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1a-teen-rectangle'));
});

test('Polish 1a teen part: a hexagon cut through a block', async ({ page }) => {
  const IN = 25.4;
  const top = { o: [0, 0, 0.75 * IN], n: [0, 0, 1], x: [1, 0, 0] } as SketchPlane;
  const hex = ok(
    addPremade(
      newSketch('s2', 'Sketch 2', top, { face: 'top' }),
      { kind: 'hexagon', side: 0.75 * IN },
      [1.75 * IN, 1.25 * IN],
    ),
  );
  await openTeen(
    page,
    teenTree(
      rectSketch('s1', 3.5 * IN, 2.5 * IN),
      extrude('x1', 's1', 0.75 * IN, { name: 'Extrude 1' }),
      hex,
      cut('c1', 's2'),
    ),
  );
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1a-teen-polygon-cut'));
});

// --- Polish 1b: turning shapes -----------------------------------------------------------

async function openKid(page: import('@playwright/test').Page, name: string, features: Feature[]) {
  await page.goto('./');
  await openFile(page, name, { version: 1, features });
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.waitForTimeout(600);
}

const P1B_IN = 25.4;

test('Polish 1b kid: Turn open on a tipped box', async ({ page }) => {
  await openKid(page, 'Tipped box', [
    box({
      name: 'Box',
      color: 'orange',
      size: { x: P1B_IN, y: P1B_IN, z: 2 * P1B_IN },
      rot: { x: 45, y: 0, z: 0 },
    }),
  ]);
  await page.getByTestId('chip').filter({ hasText: 'Box' }).click();
  await page.getByTestId('turn-button').click();
  await expect(page.getByTestId('turn-value-x')).toHaveText('45°');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1b-kid-turn-tipped-box'));
});

test('Polish 1b kid: a tube laid down next to a box', async ({ page }) => {
  await openKid(page, 'Laid down', [
    box({ name: 'Box', color: 'blue', size: { x: P1B_IN, y: P1B_IN, z: P1B_IN } }),
    cylinder({
      name: 'Tube',
      color: 'green',
      diameter: P1B_IN,
      height: 3 * P1B_IN,
      position: { x: 0.75 * P1B_IN, y: 0, z: 0 },
    }),
  ]);
  await page.getByTestId('chip').filter({ hasText: 'Tube' }).click();
  await page.getByTestId('turn-button').click();
  await page.getByTestId('lay-down').click();
  await expect(page.getByTestId('lay-down')).toHaveText('Stand it up');
  await page.getByTestId('turn-done').click();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraWs?.snapshot().model?.bounds?.max[2] ?? 0), {
      timeout: 60_000,
    })
    .toBeLessThan(P1B_IN + 0.01);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1b-kid-laid-down'));
});

/** A 2½ × 2½ × 1 in block with a tipped, spun tube hole through it. */
function blockWithTurnedHole(): Feature[] {
  const solid = box({
    name: 'Block',
    color: 'purple',
    size: { x: 2.5 * P1B_IN, y: 2.5 * P1B_IN, z: P1B_IN },
  });
  const hole0 = cylinder({
    name: 'Hole',
    mode: 'hole',
    diameter: 0.75 * P1B_IN,
    height: 3 * P1B_IN,
    rot: { x: 60, y: 0, z: -60 },
  });
  // Its middle at the block's middle.
  const dz = featureCenter(solid).z - featureCenter(hole0).z;
  return [solid, { ...hole0, position: { ...hole0.position, z: hole0.position.z + dz } }];
}

test('Polish 1b kid: a turned hole through a block', async ({ page }) => {
  await openKid(page, 'Turned hole', blockWithTurnedHole());
  await page.getByTestId('chip').filter({ hasText: 'Hole' }).click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1b-kid-turned-hole'));
});

test('Polish 1b kid: the print sheet of a turned model', async ({ page }) => {
  await openKid(page, 'Turned hole', blockWithTurnedHole());
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('print-ready')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(500);
  await page.screenshot(shot('polish1b-print-turned'));
});

test('Polish 1b teen: Turn part in the Check tab', async ({ page }) => {
  const t = deskOrganizer(true);
  await openTeen(page, { ...t, turn: { x: 90, y: 0, z: 0 } });
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByTestId('turn-part')).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const b = window.__cadabraTeen?.snapshot().model?.bounds;
          return b ? b.max[1] - b.min[1] : 0;
        }),
      { timeout: 60_000 },
    )
    .toBeCloseTo(2 * P1B_IN, 1);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('check-ok')).toBeVisible({ timeout: 60_000 });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1b-teen-turn-part'));
});

// ---- Polish 1c: sketch planes (teen) ----

type P1CHook = NonNullable<Window['__cadabraTeen']>;
const P1C_IN = 25.4;

async function p1cClickSketch(page: import('@playwright/test').Page, x: number, y: number) {
  const p = await page.evaluate(
    ([a, b]) => (window.__cadabraTeen as P1CHook).sketchPoint(a!, b!),
    [x, y],
  );
  await page.mouse.click(p!.x, p!.y);
}

async function p1cClickModel(
  page: import('@playwright/test').Page,
  x: number,
  y: number,
  z: number,
) {
  const p = await page.evaluate(
    ([a, b, c]) => (window.__cadabraTeen as P1CHook).screenPoint(a!, b!, c!),
    [x, y, z],
  );
  await page.mouse.click(p!.x, p!.y);
}

test('Polish 1c teen: the plane choice when starting a sketch', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  await page.getByTestId('tool-sketch').click();
  await expect(page.getByTestId('plane-face')).toBeEnabled();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1c-plane-choice'));
});

test('Polish 1c teen: a sketch on the Front plane', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  await page.getByTestId('tool-sketch').click();
  await page.getByTestId('plane-front').click();
  await expect(page.getByTestId('where-chip')).toContainText('on the Front plane');
  await page.keyboard.press('r');
  await p1cClickSketch(page, 0.5 * P1C_IN, 0.5 * P1C_IN);
  await p1cClickSketch(page, 3 * P1C_IN, 1.5 * P1C_IN);
  await page.keyboard.press('v');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1c-front-sketch'));
});

test('Polish 1c teen: a sketch on a face', async ({ page }) => {
  await openTeen(page, deskOrganizer(true));
  await page.getByTestId('tool-sketch').click();
  await page.getByTestId('plane-face').click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await p1cClickModel(page, 3.5 * P1C_IN, 1.75 * P1C_IN, 1 * P1C_IN);
  await expect(page.getByTestId('where-chip')).toContainText('on a right face');
  await expect(page.getByTestId('sketch-face')).toHaveCount(1);
  await page.keyboard.press('c');
  await p1cClickSketch(page, 1.75 * P1C_IN, 1 * P1C_IN);
  await p1cClickSketch(page, 2.1 * P1C_IN, 1 * P1C_IN);
  await page.keyboard.press('v');
  // Turned back to 3D, so the face is seen on the part.
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1c-face-sketch'));
});

test('Polish 1c teen: tapping a curved face', async ({ page }) => {
  await openTeen(
    page,
    teenTree(
      circleSketch('s1', 0, 0, P1C_IN, BASE_PLANES.top, { base: 'top' }, 'Sketch 1'),
      extrude('x1', 's1', 2 * P1C_IN),
    ),
  );
  await page.getByTestId('tool-sketch').click();
  await page.getByTestId('plane-face').click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const a = -Math.PI / 3;
  await p1cClickModel(page, 0.995 * P1C_IN * Math.cos(a), 0.995 * P1C_IN * Math.sin(a), P1C_IN);
  await expect(page.getByTestId('pick-panel').getByRole('alert')).toContainText('curved');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1c-curved-face'));
});

// ---- Polish 1d: stick to a face (kid) ----

const P1D_IN = 25.4;

/** Taps a point on the round side of a tube standing at the origin. */
async function p1dTapTube(
  page: import('@playwright/test').Page,
  radius: number,
  deg: number,
  z: number,
) {
  const a = (deg * Math.PI) / 180;
  const p = await page.evaluate(
    ([x, y, h]) => window.__cadabraWs?.screenPoint(x!, y!, h!) ?? null,
    [radius * Math.cos(a), radius * Math.sin(a), z],
  );
  await page.mouse.click(p!.x, p!.y);
}

async function p1dStuck(page: import('@playwright/test').Page, id: string) {
  await expect
    .poll(() =>
      page.evaluate((i) => window.__cadabraWs?.tree().features.find((f) => f.id === i)?.rot, id),
    )
    .toBeTruthy();
  await expect(page.getByTestId('badge-ready')).toBeVisible({ timeout: 60_000 });
}

const p1dTube = (diameter: number) =>
  cylinder({ id: 'tube', name: 'Tube', color: 'green', diameter, height: 2 * P1D_IN });

test('Polish 1d kid: the Stick hint', async ({ page }) => {
  await openKid(page, 'Sticky', [
    p1dTube(1.5 * P1D_IN),
    box({ id: 'cube', name: 'Box', color: 'orange', position: { x: 2 * P1D_IN, y: 0, z: 0 } }),
  ]);
  await page.getByTestId('chip').filter({ hasText: 'Box' }).click();
  await page.getByTestId('stick-button').click();
  await expect(page.getByTestId('stick-hint')).toBeVisible();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1d-stick-hint'));
});

test('Polish 1d kid: a box stuck to the side of a tube', async ({ page }) => {
  await openKid(page, 'Sticky', [
    p1dTube(1.5 * P1D_IN),
    box({ id: 'cube', name: 'Box', color: 'orange', position: { x: 2 * P1D_IN, y: 0, z: 0 } }),
  ]);
  await page.getByTestId('chip').filter({ hasText: 'Box' }).click();
  await page.getByTestId('stick-button').click();
  await p1dTapTube(page, 0.75 * P1D_IN, 15, P1D_IN);
  await p1dStuck(page, 'cube');
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1d-box-on-tube'));
});

test('Polish 1d kid: a word stuck to the side of a tube', async ({ page }) => {
  await openKid(page, 'Word on a tube', [
    p1dTube(3 * P1D_IN),
    text({ id: 'word', color: 'pink', text: 'Hi', position: { x: 4 * P1D_IN, y: 0, z: 0 } }),
  ]);
  await page.getByTestId('chip').filter({ hasText: 'Hi' }).click();
  await page.getByTestId('stick-button').click();
  await p1dTapTube(page, 1.5 * P1D_IN, -60, P1D_IN);
  await p1dStuck(page, 'word');
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1d-word-on-tube'));
});

test('Polish 1d kid: a hole stuck into a tube wall', async ({ page }) => {
  const cup = pencilCup();
  await openKid(page, 'Pencil cup', [
    { ...cup.features[0]!, id: 'cup' },
    cup.features[1]!,
    cylinder({
      id: 'side-hole',
      name: 'Side hole',
      mode: 'hole',
      diameter: 0.75 * P1D_IN,
      height: 0.5 * P1D_IN,
      position: { x: 3 * P1D_IN, y: 0, z: 0 },
    }),
  ]);
  await page.getByTestId('chip').filter({ hasText: 'Side hole' }).click();
  await page.getByTestId('stick-button').click();
  const r = (cup.features[0] as Feature & { diameter: number }).diameter / 2;
  await p1dTapTube(page, r, -60, 2 * P1D_IN);
  await p1dStuck(page, 'side-hole');
  // Picked again: nothing selected, so the cut itself shows.
  await page.getByTestId('chip').filter({ hasText: 'Side hole' }).click();
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('polish1d-hole-in-tube-wall'));
});

// ---- Fix pass 1 (teen): finished sketches stay visible; every line can be sized ----

const F1_IN = 25.4;
type F1Page = import('@playwright/test').Page;
type F1Hook = NonNullable<Window['__cadabraTeen']>;

/** Open a teen part that may have nothing built yet (waits for the engine, not a model). */
async function f1Open(page: F1Page, name: string, tree: ReturnType<typeof emptyTree>) {
  await page.addInitScript(() =>
    localStorage.setItem(
      'cadabra.settings.v1',
      JSON.stringify({ mode: 'teen', unit: 'in', printer: 'bambu-p1s', drawUnlocked: false }),
    ),
  );
  await page.goto('./');
  const p = newProject({ name, tree });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status ?? null), {
      timeout: 90_000,
    })
    .toBe('ready');
}

async function f1Point(page: F1Page, x: number, y: number, z: number) {
  const p = await page.evaluate(
    ([a, b, c]) => (window.__cadabraTeen as F1Hook).screenPoint(a!, b!, c!),
    [x, y, z],
  );
  return p!;
}

async function f1SketchPoint(page: F1Page, x: number, y: number) {
  const p = await page.evaluate(
    ([a, b]) => (window.__cadabraTeen as F1Hook).sketchPoint(a!, b!),
    [x, y],
  );
  return p!;
}

function f1Ok(r: EditResult) {
  if (!r.ok) throw new Error(r.why);
  return r;
}

/** The owner's shape: an uneven 4-sided outline drawn with the Line tool, 3 sides sized. */
function f1UnevenQuad() {
  const corners: [number, number][] = [
    [0.3, 0.3],
    [2.3, 0.5],
    [2, 1.7],
    [0.45, 1.4],
  ];
  let sk = newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
  let last: string | null = null;
  for (let i = 0; i < 4; i++) {
    const to =
      i === 3 ? { id: 'p1' } : { at: corners[i + 1]!.map((v) => v * F1_IN) as [number, number] };
    const from = last
      ? { id: last }
      : { at: corners[0]!.map((v) => v * F1_IN) as [number, number] };
    const r = f1Ok(addLine(sk, from, to));
    sk = r.sketch;
    const line = sk.entities.find((e) => e.id === r.id)!;
    last = line.t === 'line' ? line.b : null;
  }
  [2, 1.25, 1.5].forEach((v, i) => {
    sk = f1Ok(setDim(sk, { t: 'len', e: `e${i + 1}` }, v * F1_IN)).sketch;
  });
  return sk;
}

test('Fix 1 teen: a finished sketch stays visible and can be picked', async ({ page }) => {
  const t = deskOrganizer(true);
  // The pen holes are sketched but not cut yet.
  await openTeen(page, { ...t, teen: t.teen!.slice(0, 3) });
  await expect(page.getByTestId('done-s2')).toBeVisible();
  const edge = await f1Point(page, (0.7 + 0.4375) * F1_IN, 1.75 * F1_IN, 2 * F1_IN);
  await page.mouse.click(edge.x, edge.y);
  await expect(page.getByTestId('item-make')).toBeVisible();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('fix1-finished-sketch'));
});

test('Fix 1 teen: the fourth side of an uneven shape can still be sized', async ({ page }) => {
  await f1Open(page, 'Uneven shape', teenTree(f1UnevenQuad()));
  await page.getByTestId('tree-s1').click();
  await page.getByTestId('edit-sketch').click();
  await expect(page.getByTestId('missing-pill')).toContainText('2 sizes missing');
  await page.getByTestId('soft-e4').dispatchEvent('pointerdown');
  await expect(page.getByTestId('size-why')).toBeVisible();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('fix1-fourth-side'));
});

test('Fix 1 teen: typing a length while drawing a line', async ({ page }) => {
  await f1Open(
    page,
    'Typed lengths',
    teenTree(newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' })),
  );
  await page.getByTestId('tree-s1').click();
  await page.getByTestId('edit-sketch').click();
  await page.getByTestId('tool-line').click();
  for (const [x, y] of [
    [0.5, 0.5],
    [3, 0.5],
  ] as const) {
    const p = await f1SketchPoint(page, x * F1_IN, y * F1_IN);
    await page.mouse.click(p.x, p.y);
  }
  const aim = await f1SketchPoint(page, 2.6 * F1_IN, 1.9 * F1_IN);
  await page.mouse.move(aim.x, aim.y, { steps: 4 });
  await page.keyboard.type('1.5');
  await expect(page.getByTestId('draw-length')).toHaveValue('1.5');
  await page.waitForTimeout(800);
  await page.screenshot(shot('fix1-typed-length'));
});

test("Fix 1 teen: a line that can't be sized says why", async ({ page }) => {
  let sk = f1Ok(
    addRect(
      newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' }),
      { id: 'O' },
      {
        at: [1.8 * F1_IN, 1.2 * F1_IN],
      },
    ),
  ).sketch;
  sk = f1Ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 2 * F1_IN)).sketch;
  await f1Open(page, 'Rectangle', teenTree(sk));
  await page.getByTestId('tree-s1').click();
  await page.getByTestId('edit-sketch').click();
  await page.getByTestId('tool-select').click();
  const top = await f1SketchPoint(page, 1 * F1_IN, 1.2 * F1_IN);
  await page.mouse.click(top.x, top.y);
  await expect(page.getByTestId('size-why')).toContainText('kept flat');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  await page.screenshot(shot('fix1-fixed-reason'));
});

// --- Milestone 9a: fillet, chamfer and shell ------------------------------------------------

/** A 3.5 × 2 × 2 in block, ready to be rounded and hollowed out. */
const m9Block = () =>
  teenTree(
    rectSketch('s1', 3.5 * F1_IN, 2 * F1_IN),
    extrude('x1', 's1', 2 * F1_IN, { name: 'Extrude 1' }),
  );

async function m9Tap(page: F1Page, x: number, y: number, z: number) {
  const p = await f1Point(page, x * F1_IN, y * F1_IN, z * F1_IN);
  await page.mouse.click(p.x, p.y);
}
async function m9Still(page: F1Page) {
  await page.mouse.move(5, 5);
  await page.waitForTimeout(1200);
}

test('M9 teen: picking edges for a fillet, with the result', async ({ page }) => {
  await f1Open(page, 'Desk organizer', m9Block());
  await page.getByTestId('tool-fillet').click();
  await expect(page.getByTestId('pick-overlay')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m9-fillet-start'));
  await page.getByTestId('edit-size').fill('0.375');
  await m9Tap(page, 3.5, 0, 1);
  await m9Tap(page, 1.75, 0, 2);
  await m9Tap(page, 3.5, 1, 2);
  await expect(page.getByTestId('picks-count')).toHaveText('3 edges picked');
  await m9Still(page);
  await page.screenshot(shot('m9-fillet'));
  await page.getByTestId('feature-ok').click();
  await m9Still(page);
  await page.screenshot(shot('m9-fillet-done'));
});

test('M9 teen: a chamfer around the top', async ({ page }) => {
  await f1Open(page, 'Desk organizer', m9Block());
  await page.getByTestId('tool-chamfer').click();
  await expect(page.getByTestId('pick-overlay')).toBeVisible();
  await m9Tap(page, 1.75, 1, 2);
  await expect(page.getByTestId('picks-count')).toHaveText('4 edges picked');
  await m9Still(page);
  await page.screenshot(shot('m9-chamfer'));
});

test('M9 teen: a shell, then walls that are too thick', async ({ page }) => {
  await f1Open(page, 'Desk organizer', m9Block());
  await page.getByTestId('tool-shell').click();
  await expect(page.getByTestId('pick-overlay')).toBeVisible();
  await m9Tap(page, 1.75, 1, 2);
  await expect(page.getByTestId('picks-count')).toHaveText('1 face picked');
  await m9Still(page);
  await page.screenshot(shot('m9-shell'));
  await page.getByTestId('edit-size').fill('1.5');
  await expect(page.getByTestId('feature-error')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m9-shell-too-thick'));
});

test('M9 teen: a picked edge that is gone after an earlier change', async ({ page }) => {
  await f1Open(page, 'Desk organizer', m9Block());
  await page.getByTestId('tool-fillet').click();
  await m9Tap(page, 3.5, 1, 2);
  await expect(page.getByTestId('picks-count')).toHaveText('1 edge picked');
  await page.getByTestId('feature-ok').click();
  await page.getByTestId('rollback-bar').focus();
  await page.keyboard.press('ArrowUp');
  await page.getByTestId('tool-chamfer').click();
  await page.getByTestId('edit-size').fill('0.5');
  await m9Tap(page, 3.5, 1, 2);
  await expect(page.getByTestId('picks-count')).toHaveText('1 edge picked');
  await page.getByTestId('feature-ok').click();
  await page.getByTestId('rollback-bar').focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('fail-banner')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m9-edge-gone'));
  await page.getByTestId('fail-edit').click();
  await expect(page.getByTestId('picks-lost')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m9-edge-gone-fix'));
});

// --- Milestone 9b: hole, pattern, circular pattern and mirror -------------------------------

/** A 3.5 × 2 in plate, half an inch thick. */
const m9bPlate = () =>
  teenTree(
    rectSketch('s1', 3.5 * F1_IN, 2 * F1_IN),
    extrude('x1', 's1', 0.5 * F1_IN, { name: 'Extrude 1' }),
  );
/** The plate with a hole for a screw near its front left corner. */
async function m9bHole(page: F1Page) {
  await page.getByTestId('tool-hole').click();
  await expect(page.getByTestId('place-overlay')).toBeAttached();
  await m9Tap(page, 0.5, 0.5, 0.5);
  await expect(page.getByTestId('hole-x')).toHaveValue('0.5');
}

test('M9b teen: holes for screws', async ({ page }) => {
  await f1Open(page, 'Wall plate', m9bPlate());
  await page.getByTestId('tool-hole').click();
  await expect(page.getByTestId('place-overlay')).toBeAttached();
  await m9Still(page);
  await page.screenshot(shot('m9b-hole-start'));
  await m9Tap(page, 0.5, 0.5, 0.5);
  await m9Tap(page, 2.5, 1.25, 0.5);
  await page.getByRole('button', { name: 'Countersink' }).click();
  await expect(page.getByTestId('spot-2')).toHaveAttribute('aria-pressed', 'true');
  await m9Still(page);
  await page.screenshot(shot('m9b-hole'));
});

test('M9b teen: a grid of holes, then a copy that misses', async ({ page }) => {
  await f1Open(page, 'Wall plate', m9bPlate());
  await m9bHole(page);
  await page.getByTestId('feature-ok').click();
  await page.getByTestId('tool-pattern').click();
  await page.getByTestId('row1-n').fill('4');
  await page.getByTestId('row1-gap').fill('0.75');
  await page.getByTestId('grid').click();
  await page.getByTestId('row2-gap').fill('1');
  await m9Still(page);
  await page.screenshot(shot('m9b-pattern'));
  await page.getByTestId('row1-n').fill('6');
  await expect(page.getByTestId('feature-error')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m9b-pattern-misses'));
});

test('M9b teen: a circular pattern', async ({ page }) => {
  await f1Open(
    page,
    'Wheel',
    teenTree(
      circleSketch('s1', 1.25 * F1_IN, 1.25 * F1_IN, 1.25 * F1_IN),
      extrude('x1', 's1', 0.5 * F1_IN, { name: 'Extrude 1' }),
    ),
  );
  await page.getByTestId('tool-hole').click();
  await expect(page.getByTestId('place-overlay')).toBeAttached();
  await m9Tap(page, 2, 1.25, 0.5);
  await page.getByTestId('feature-ok').click();
  await page.getByTestId('tool-circular').click();
  await page.getByTestId('circular-n').fill('6');
  await m9Still(page);
  await page.screenshot(shot('m9b-circular'));
});

test('M9b teen: a mirror across a face', async ({ page }) => {
  await f1Open(page, 'Wall plate', m9bPlate());
  await m9bHole(page);
  await page.getByTestId('feature-ok').click();
  await page.getByTestId('tool-mirror').click();
  await m9Still(page);
  await page.screenshot(shot('m9b-mirror-plane'));
  await page.getByRole('button', { name: 'A flat face' }).click();
  await m9Tap(page, 3.5, 1, 0.25);
  await expect(page.getByTestId('mirror-face')).toContainText('Tap another face');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await m9Still(page);
  await page.screenshot(shot('m9b-mirror-face'));
});

// --- Milestone 9c: 3D text and fix-it hints -------------------------------------------------

/** Letters take the kernel a second or two: wait until what is typed is what is shown. */
async function m9cBuilt(page: F1Page) {
  await m9Still(page);
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().status), { timeout: 30_000 })
    .toBe('ready');
  await page.waitForTimeout(400);
}

test('M9c teen: text on a face, raised', async ({ page }) => {
  await f1Open(page, 'Name plate', m9bPlate());
  await page.getByTestId('tool-text').click();
  await expect(page.getByTestId('place-overlay')).toBeAttached();
  await m9Still(page);
  await page.screenshot(shot('m9c-text-start'));
  await m9Tap(page, 1.75, 1, 0.5);
  await page.getByTestId('text-word').fill('Cadabra');
  await page.getByTestId('text-size').fill('0.5');
  await expect(page.getByTestId('text-x')).toHaveValue('1.75');
  await m9cBuilt(page);
  await page.screenshot(shot('m9c-text-raised'));
  await page.getByTestId('feature-ok').click();
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await m9Still(page);
  await page.screenshot(shot('m9c-text-top-view'));
});

test('M9c teen: text cut into the front, and turned', async ({ page }) => {
  await f1Open(page, 'Desk organizer', m9Block());
  await page.getByTestId('tool-text').click();
  await expect(page.getByTestId('place-overlay')).toBeAttached();
  await m9Tap(page, 1.75, 0, 1.25);
  await page.getByTestId('text-word').fill('Pens & 08');
  await page.getByTestId('choice-cut').click();
  await page.getByTestId('text-size').fill('0.5');
  await m9cBuilt(page);
  await page.screenshot(shot('m9c-text-cut'));
});

test('M9c teen: fix-it hints', async ({ page }) => {
  await f1Open(page, 'Wall plate', m9bPlate());
  await page.getByTestId('tool-fillet').click();
  await m9Tap(page, 3.5, 1, 0.5);
  await page.getByTestId('edit-size').fill('2');
  await expect(page.getByTestId('fix-smaller')).toBeVisible();
  await m9cBuilt(page);
  await page.screenshot(shot('m9c-fix-panel'));
  await page.getByTestId('fix-smaller').click();
  await page.getByTestId('feature-ok').click();
  await m9bHole(page);
  await page.getByTestId('hole-x').fill('6');
  await expect(page.getByTestId('feature-error')).toBeVisible();
  await page.getByTestId('feature-ok').click();
  await expect(page.getByTestId('fix-off')).toBeVisible();
  await m9cBuilt(page);
  await page.screenshot(shot('m9c-fix-banner'));
});

// --- Milestone 10: mode switching, the locked block, STEP -----------------------------------

async function m10Open(page: F1Page, name: string, tree: ReturnType<typeof emptyTree>) {
  await page.goto('./');
  const p = newProject({ name, tree });
  await page.getByTestId('open-file').setInputFiles(fileOf('x.cadabra', projectToFile(p)));
  await expect(page.getByTestId('workspace')).toBeVisible();
  await m10Built(page);
}
async function m10Built(page: F1Page) {
  await expect
    .poll(() => page.evaluate(() => !!window.__cadabraWs?.snapshot().model), { timeout: 90_000 })
    .toBe(true);
  await expect(page.locator('.print-badge')).toBeVisible({ timeout: 60_000 });
  await m9Still(page);
}

test('M10 kid: the locked block and the way to Cadabra Teen', async ({ page }) => {
  await m10Open(page, 'Marble run', mixedBuild());
  await page.screenshot(shot('m10-kid-locked'));
  await page.getByTestId('lock-badge').click();
  await m9Still(page);
  await page.screenshot(shot('m10-kid-locked-panel'));
  await page.getByTestId('to-teen').click();
  await m9Still(page);
  await page.screenshot(shot('m10-kid-teen-door'));
  await page.getByTestId('teen-door-stay').click();
  await page.getByTestId('chip-locked').click();
  await page.getByRole('button', { name: 'Add Box' }).click();
  await m10Built(page);
  await page.screenshot(shot('m10-kid-new-shape'));
});

test('M10 kid: a teen step that cannot be built', async ({ page }) => {
  await m10Open(page, 'Marble run', brokenBuild());
  await expect(page.getByTestId('missing-note')).toBeVisible();
  await page.screenshot(shot('m10-kid-missing'));
  await page.getByTestId('chip-locked').click();
  await page.getByTestId('missing-note').getByRole('button', { name: 'OK' }).click();
  await m9Still(page);
  await page.screenshot(shot('m10-kid-missing-panel'));
});

test('M10 teen: shapes from kid mode; then Undo in kid mode', async ({ page }) => {
  await m10Open(page, 'Marble run', { ...mixedBuild(), turn: { x: 90, y: 0, z: 0 } });
  await page.getByTestId('print-button').click();
  await m9Still(page);
  await page.screenshot(shot('m10-kid-print-step'));
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId('to-teen').click();
  await page.getByTestId('teen-door-go').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await page.getByTestId('tree-kid').click();
  await expect
    .poll(() => page.evaluate(() => !!window.__cadabraTeen?.snapshot().model), { timeout: 90_000 })
    .toBe(true);
  await m9Still(page);
  await page.screenshot(shot('m10-teen-kid-shapes'));
  await page.getByTestId('tree-c1').click();
  await page.getByRole('button', { name: 'Switch off' }).click();
  await page.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Kid' }).click();
  await m10Built(page);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('undo-locked-note')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m10-kid-undo-note'));
});

// --- Milestone 11: sketch constraints --------------------------------------------------------

/** Tap a line of the open sketch a fifth of the way along (its size tag is in the middle). */
async function m11Tap(page: F1Page, id: string) {
  const [x, y] = await page.evaluate((line) => {
    const items = (window.__cadabraTeen as F1Hook).tree().teen!;
    const sk = items.find((i) => i.kind === 'sketch')!;
    if (sk.kind !== 'sketch') throw new Error('no sketch');
    const e = sk.entities.find((q) => q.id === line)!;
    if (e.t !== 'line') throw new Error('not a line');
    const at = (p: string) => sk.points.find((q) => q.id === p) ?? { x: 0, y: 0 };
    const [a, b] = [at(e.a), at(e.b)];
    return [a.x + 0.2 * (b.x - a.x), a.y + 0.2 * (b.y - a.y)];
  }, id);
  const p = await f1SketchPoint(page, x!, y!);
  await page.mouse.click(p.x, p.y);
}

test('M11 teen: constraints on an uneven shape', async ({ page }) => {
  await f1Open(page, 'Uneven shape', teenTree(f1UnevenQuad()));
  await page.getByTestId('tree-s1').click();
  await page.getByTestId('edit-sketch').click();
  await page.getByTestId('tool-con').click();
  await m11Tap(page, 'e1');
  await m9Still(page);
  await page.screenshot(shot('m11-one-line'));
  await page.getByTestId('con-h').click();
  await page.getByTestId('con-ang').click();
  await m9Still(page);
  await page.screenshot(shot('m11-tap-other-line'));
  await m11Tap(page, 'e2');
  await page.getByTestId('con-angle').fill('75');
  await page.getByTestId('con-angle').press('Enter');
  await m9Still(page);
  await page.screenshot(shot('m11-angle'));
  // Two typed lengths can't be equal: it says what to remove.
  await page.getByTestId('con-eq').click();
  await m9Still(page);
  await page.screenshot(shot('m11-clash'));
});

test('M11 teen: a rectangle and a tilted shape with every kind of mark', async ({ page }) => {
  await f1Open(page, 'Bracket', teenTree(m11Bracket()));
  await page.getByTestId('tree-s1').click();
  await page.getByTestId('edit-sketch').click();
  await expect(page.getByTestId('con-list')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m11-marks'));
});

test('M11 teen: fully sized, and a line the rules decide', async ({ page }) => {
  let sk = m11Bracket();
  for (const [e, v] of [
    ['e2', 1.2],
    ['e6', 1],
  ] as const)
    sk = f1Ok(setDim(sk, { t: 'len', e }, v * F1_IN)).sketch;
  for (const [b, x, y] of [
    ['p1', 2.4, 0.2],
    ['p5', 0.2, 0.2],
  ] as const) {
    sk = f1Ok(setDim(sk, { t: 'dx', a: 'O', b }, x * F1_IN)).sketch;
    sk = f1Ok(setDim(sk, { t: 'dy', a: 'O', b }, y * F1_IN)).sketch;
  }
  await f1Open(page, 'Bracket', teenTree(sk));
  await page.getByTestId('tree-s1').click();
  await page.getByTestId('edit-sketch').click();
  await m9Still(page);
  await m11Tap(page, 'e1');
  await expect(page.getByTestId('size-why')).toBeVisible();
  await m9Still(page);
  await page.screenshot(shot('m11-decided'));
});

function m11Bracket() {
  let sk = newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
  const at = (x: number, y: number) => ({ at: [x * F1_IN, y * F1_IN] as [number, number] });
  sk = f1Ok(addRect(sk, at(-2.4, 0.2), at(-0.6, 1.4))).sketch;
  const p = [at(0.2, 0.2), at(2, 0.4), at(2.3, 1.5), at(0.4, 1.7)];
  p.forEach((a, i) => (sk = f1Ok(addLine(sk, a, p[(i + 1) % 4]!)).sketch));
  const put = (r: ConResult) => {
    if (!r.ok) throw new Error(r.why);
    sk = r.sketch;
  };
  put(addCon(sk, 'eq', 'e1', 'e2'));
  put(setAngle(sk, 15, 'e5'));
  put(addCon(sk, 'perp', 'e5', 'e6'));
  put(addCon(sk, 'par', 'e5', 'e7'));
  put(setAngle(sk, 100, 'e7', 'e8'));
  sk = f1Ok(setDim(sk, { t: 'len', e: 'e5' }, 1.75 * F1_IN)).sketch;
  return sk;
}

// --- Milestone 12: the "Something went wrong" button ---------------------------------------

test.describe('M12', () => {
  test.use({ serviceWorkers: 'block' });

  test('M12 home, kid workspace and card', async ({ page }) => {
    await page.goto('./');
    await page.screenshot(shot('m12-home'));
    await page.getByTestId('lesson-pencil-cup').click();
    await expect(page.getByTestId('step-card')).toBeVisible();
    await expect(page.getByText('Getting ready…')).toHaveCount(0, { timeout: 90_000 });
    await page.screenshot(shot('m12-kid-workspace'));
    await page.getByTestId('problem-button').click();
    await page.getByTestId('problem-card').getByRole('button', { name: 'Save report' }).click();
    await expect(page.getByText('Report saved')).toBeVisible();
    await page.screenshot(shot('m12-kid-card'));
  });

  test('M12 drawing screen', async ({ page }) => {
    await unlockDraw(page);
    await page.goto('./');
    await page.getByTestId('build-new').click();
    await page.getByTestId('open-draw').click();
    await expect(page.getByTestId('draw-mode')).toBeVisible();
    await page.screenshot(shot('m12-drawing'));
  });

  test('M12 teen', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Teen' }).click();
    await page.getByTestId('build-new').click();
    await expect(page.getByTestId('teen-workspace')).toBeVisible();
    await expect(page.getByText('Getting ready…')).toHaveCount(0, { timeout: 90_000 });
    await page.screenshot(shot('m12-teen-header'));
    await page.getByTestId('problem-button').click();
    await page.getByTestId('problem-card').locator('textarea').fill('Cut a slot in the side');
    await page.screenshot(shot('m12-teen-card'));
  });

  test('M12 engine will not start', async ({ page }) => {
    await page.route('**/*.wasm', (r) => r.abort());
    await page.goto('./');
    await page.getByTestId('build-new').click();
    await expect(page.getByTestId('engine-report')).toBeVisible({ timeout: 60_000 });
    await page.screenshot(shot('m12-engine-failed'));
  });

  test('M12 a screen broke', async ({ page }) => {
    await page.route('**/assets/Workspace-*.js', (r) => r.abort());
    await page.goto('./');
    await page.getByTestId('build-new').click();
    await expect(page.getByTestId('broken-screen')).toBeVisible();
    await page.screenshot(shot('m12-broken-screen'));
  });
});
