// Milestone 7: lessons, the step card, Draw unlocking and teacher files.
import type { Download, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { box, type Feature } from '../../src/model/featureTree';
import { newProject, projectToFile } from '../../src/project/project';

// The engine downloads and starts a 23 MB kernel, so give it time.
test.setTimeout(180_000);

const IN = 25.4;
type Hook = NonNullable<Window['__cadabraWs']>;
type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
const fileOf = (name: string, text: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

const hookReady = (page: Page) => page.waitForFunction(() => !!window.__cadabraWs);
const shapes = async (page: Page) => {
  await hookReady(page);
  return (await page.evaluate(() => (window.__cadabraWs as Hook).tree().features)) as Feature[];
};
const volume = (page: Page) =>
  page.evaluate(() => {
    const m = (window.__cadabraWs as Hook).snapshot();
    return m.model ? m.model.volume : -1;
  });
const stepNum = (page: Page) => page.getByTestId('step-num');
const add = (page: Page, kind: 'box' | 'cylinder' | 'sphere' | 'cone') =>
  page.getByTestId(`add-${kind}`).click();
async function press(page: Page, name: string, times: number) {
  for (let i = 0; i < times; i++) await page.getByRole('button', { name, exact: true }).click();
}

async function openLesson(page: Page, id: string) {
  await page.getByTestId(`lesson-${id}`).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('step-card')).toBeVisible();
}
async function goHome(page: Page) {
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('lessons')).toBeVisible();
}

/** Drag a shape with the mouse until it sits on the wanted spot (a few tries if needed). */
async function dragTo(page: Page, id: string, tx: number, ty: number) {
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
    await page.mouse.move(a!.x + 30, a!.y + 30, { steps: 3 });
    await page.mouse.move(b!.x, b!.y, { steps: 6 });
    await page.mouse.up();
  }
  throw new Error('could not drag the shape into place');
}

test.describe('Draw is locked until the pencil cup lesson is done', () => {
  test('locked at first, with a note that says how to unlock it', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('build-new').click();
    await expect(page.getByTestId('workspace')).toBeVisible();
    const draw = page.getByTestId('open-draw');
    await expect(draw).toHaveAttribute('aria-label', 'Draw, locked');
    await draw.click();
    await expect(page.getByTestId('draw-locked-note')).toContainText('Pencil cup');
    await expect(page.getByTestId('draw-mode')).toHaveCount(0);
    // Free building has no step card: it is the sandbox.
    await expect(page.getByTestId('step-card')).toHaveCount(0);
  });

  test('a grown-up can switch it on in Settings, for good', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByTestId('draw-switch')).toHaveText('Draw: off');
    await page.getByTestId('draw-switch').click();
    await expect(page.getByTestId('draw-switch')).toHaveText('Draw: on');
    await page.reload();
    await page.getByTestId('build-new').click();
    await expect(page.getByTestId('open-draw')).toHaveAttribute('aria-label', 'Draw');
    await page.getByTestId('open-draw').click();
    await expect(page.getByTestId('draw-mode')).toBeVisible();
  });
});

test('pencil cup lesson, start to finish with real taps; then Draw opens', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('lessons')).toBeVisible();
  await expect(page.getByTestId('lessons').getByRole('button')).toHaveCount(5);
  await openLesson(page, 'pencil-cup');
  await expect(page.getByTestId('step-title')).toHaveText('Add a tube');
  await expect(stepNum(page)).toHaveText('1');
  await expect(page.getByRole('textbox', { name: 'Build name' })).toHaveValue('Pencil cup');

  await add(page, 'cylinder');
  await expect(stepNum(page)).toHaveText('2');
  await expect(page.getByTestId('step-nice')).toBeVisible(); // a quiet "Nice!"
  await press(page, 'Tall bigger', 8); // 1 in -> 3 in
  await expect(stepNum(page)).toHaveText('3');
  await press(page, 'Wide bigger', 4); // -> 2 in
  await expect(stepNum(page)).toHaveText('4');
  const cupId = (await shapes(page))[0]!.id;
  await add(page, 'cylinder');
  await expect(stepNum(page)).toHaveText('5');
  await page.getByRole('button', { name: 'Hole', exact: true }).click();
  await expect(stepNum(page)).toHaveText('6');
  const holeId = (await shapes(page))[1]!.id;
  await dragTo(page, holeId, 0, 0);
  await expect(stepNum(page)).toHaveText('7');
  await press(page, 'Up bigger', 1);
  await press(page, 'Tall bigger', 7);
  await expect(page.getByTestId('step-title')).toHaveText('You did it!');
  await expect(page.getByTestId('step-text')).toContainText('Print');
  const f = await shapes(page);
  expect(f[0]!.id).toBe(cupId);
  expect(f[1]!.mode).toBe('hole');

  // The finished cup really is a cup (volume of a 2 in tube with a hole, 3 in tall).
  await expect.poll(() => volume(page), { timeout: 90_000 }).toBeGreaterThan(20000);
  // It points to Print.
  await page.getByTestId('step-print').click();
  await expect(page.getByRole('dialog').or(page.getByTestId('print-panel'))).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close' }).first().click();

  // Home shows it done, and Draw is open now.
  await goHome(page);
  await expect(page.getByTestId('lesson-pencil-cup')).toHaveAttribute('data-state', 'done');
  await expect(page.getByTestId('lesson-done-badge')).toBeVisible();
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('open-draw')).toHaveAttribute('aria-label', 'Draw');
});

test('a lesson continues at the same step after going home, and after a reload', async ({
  page,
}) => {
  await page.goto('./');
  await openLesson(page, 'game-die');
  await add(page, 'box');
  await expect(stepNum(page)).toHaveText('2');
  await goHome(page);
  const card = page.getByTestId('lesson-game-die');
  await expect(card).toHaveAttribute('data-state', 'going');
  await expect(card.getByTestId('lesson-bar')).toBeVisible();
  await expect(page.getByTestId('lesson-pencil-cup')).toHaveAttribute('data-state', 'new');
  await card.click();
  await expect(stepNum(page)).toHaveText('2');
  expect(await shapes(page)).toHaveLength(1);

  await page.reload();
  await expect(page.getByTestId('step-card')).toBeVisible();
  await expect(stepNum(page)).toHaveText('2');
  expect(await shapes(page)).toHaveLength(1);
  await goHome(page);
  // Still one build, not a new one every time.
  await expect(page.getByTestId('build-tile')).toHaveCount(1);
});

test('"Start this step over" goes back to how the step began, and Undo brings it back', async ({
  page,
}) => {
  await page.goto('./');
  await openLesson(page, 'pencil-cup');
  await add(page, 'cylinder');
  await expect(stepNum(page)).toHaveText('2');
  await expect(page.getByTestId('step-over')).toBeDisabled(); // nothing to undo yet
  await press(page, 'Tall bigger', 3); // 1 in -> 1 ¾ in; the step wants 3 in
  const tall = async () => ((await shapes(page))[0] as { height: number }).height;
  expect(await tall()).toBeCloseTo(1.75 * IN, 3);
  await page.getByTestId('step-over').click();
  expect(await tall()).toBeCloseTo(IN, 3);
  await expect(stepNum(page)).toHaveText('2');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await tall()).toBeCloseTo(1.75 * IN, 3);
});

test('wall hook: Draw is open inside the lesson, and the step card goes with it', async ({
  page,
}) => {
  await page.goto('./');
  await openLesson(page, 'wall-hook');
  await expect(page.getByTestId('open-draw')).toHaveAttribute('aria-label', 'Draw');
  await page.getByTestId('open-draw').click();
  await expect(page.getByTestId('draw-mode')).toBeVisible();
  await expect(page.getByTestId('step-title')).toHaveText('Draw a hook');

  const r = (await page.getByTestId('draw-canvas').boundingBox())!;
  const scale = Math.min(r.width, r.height) / (8 * IN);
  const tap = async (x: number, y: number) => {
    await page.mouse.move(r.x + r.width / 2 + x * scale, r.y + r.height / 2 - y * scale);
    await page.mouse.down();
    await page.mouse.up();
  };
  for (const [x, y] of [
    [-25.4, 50.8],
    [25.4, 50.8],
    [25.4, -25.4],
    [0, -25.4],
    [0, 25.4],
    [-25.4, 25.4],
    [-25.4, 50.8],
  ] as const) {
    await tap(x, y);
  }
  await expect(page.getByTestId('draw-note')).toContainText('closed');
  await expect(stepNum(page)).toHaveText('2'); // the drawing counts: now pull it up
  await page.getByTestId('pull-plus').click(); // ½ in -> ¾ in
  await expect(stepNum(page)).toHaveText('3');
  // "Start this step over" in the drawing screen goes back to the step's start (a thin hook).
  await page.getByTestId('draw-start-over').click();
  await expect(stepNum(page)).toHaveText('3');
  await page
    .getByTestId('draw-done')
    .click({ trial: true })
    .catch(() => {});
  await page.getByTestId('draw-back').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(stepNum(page)).toHaveText('3');
});

async function textOf(d: Download): Promise<string> {
  const stream = (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>;
  let out = '';
  const dec = new TextDecoder();
  for await (const c of stream) out += dec.decode(c, { stream: true });
  return out;
}

test('the example teacher file shows its steps, and they check themselves', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('open-file').setInputFiles('docs/teacher-files/name-tag.cadabra');
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('step-card')).toBeVisible();
  await expect(page.getByTestId('step-title')).toHaveText('Make it wider');
  await expect(page.getByTestId('step-text')).toContainText('2 in wide');
  await expect(page.getByTestId('step-progress')).toHaveAttribute('aria-label', 'Step 1 of 4');
  await expect(page.getByTestId('ws-notice')).toHaveCount(0);
  await page.getByTestId('chip').first().click();
  await press(page, 'Wide bigger', 2); // 1 ½ in -> 2 in
  await expect(page.getByTestId('step-title')).toHaveText('Add your name');
  await page.getByTestId('add-text').click();
  await expect(page.getByTestId('step-title')).toHaveText('Put the name on the tag');
  // A plain step waits for the child to say they are done.
  await page.getByTestId('step-confirm').click();
  await expect(stepNum(page)).toHaveText('4');
  await expect(page.getByTestId('step-title')).toContainText('Look at your tag');
  await page.getByTestId('step-confirm').click();
  await expect(page.getByTestId('step-title')).toHaveText('You did it!');
});

test('a damaged teacher file still opens the build, with a friendly note', async ({ page }) => {
  const p = newProject({ name: 'Starter', tree: { version: 1, features: [box()] } });
  const raw = JSON.parse(projectToFile(p)) as Record<string, unknown>;
  raw.teacher = { title: 'x', steps: 'not a list' };
  await page.goto('./');
  await page.getByTestId('open-file').setInputFiles(fileOf('bad.cadabra', JSON.stringify(raw)));
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('ws-notice')).toContainText("couldn't be read");
  await expect(page.getByTestId('step-card')).toHaveCount(0);
  expect(await shapes(page)).toHaveLength(1);
  await page.getByTestId('ws-notice').getByRole('button').click();
  await expect(page.getByTestId('ws-notice')).toHaveCount(0);
});

test('a grown-up makes a teacher file in Settings, and it opens with the steps', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByTestId('teacher-open').click();
  await page.getByTestId('teacher-save').click();
  await expect(page.getByTestId('teacher-msg')).toContainText('at least one step');
  await page.getByTestId('teacher-title').fill('Robot day');
  await page.getByTestId('teacher-step-0').fill('Add a box for the body.');
  await page.getByTestId('teacher-step-1').fill('Add a ball for the head.');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('teacher-save').click(),
  ]);
  expect(download.suggestedFilename()).toBe('Robot day.cadabra');
  const text = await textOf(download);
  const file = JSON.parse(text) as { teacher: { title: string; steps: { text: string }[] } };
  expect(file.teacher.title).toBe('Robot day');
  expect(file.teacher.steps.map((s) => s.text)).toEqual([
    'Add a box for the body.',
    'Add a ball for the head.',
  ]);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId('open-file').setInputFiles(fileOf('Robot day.cadabra', text));
  await expect(page.getByTestId('step-title')).toHaveText('Add a box for the body.');
});
