// Milestone 10: the same build in Cadabra and Cadabra Teen, the locked block, and STEP files.
import type { Locator, Page } from '@playwright/test';
import type { FeatureTree } from '../../src/model/featureTree';
import { newProject, projectToFile } from '../../src/project/project';
import { brokenBuild, IN, mixedBuild, teenBlock } from '../helpers/modes';
import { expect, test } from './fixtures';
import { newBlock, expectVolume } from './teenUi';

test.setTimeout(150_000);

type FilePayload = Exclude<Parameters<Locator['setInputFiles']>[0], string | readonly string[]>;

async function open(page: Page, tree: FeatureTree, teacher?: object) {
  await page.goto('./');
  await openFile(page, tree, teacher);
}
async function openFile(page: Page, tree: FeatureTree, teacher?: object) {
  const file = JSON.parse(projectToFile(newProject({ name: 'Marble run', tree }))) as object;
  await page.getByTestId('open-file').setInputFiles({
    name: 'x.cadabra',
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(
      JSON.stringify(teacher ? { ...file, teacher } : file),
    ),
  } as FilePayload);
  await kidReady(page);
}
async function kidReady(page: Page) {
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!window.__cadabraWs?.snapshot().model), { timeout: 90_000 })
    .toBe(true);
}
const kidVolume = (page: Page) =>
  page.evaluate(() => window.__cadabraWs?.snapshot().model?.volume ?? -1);
const kidTree = (page: Page) => page.evaluate(() => window.__cadabraWs!.tree());
const toKid = (page: Page) =>
  page.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Kid' }).click();
async function toTeen(page: Page) {
  await page.getByTestId('to-teen').click();
  await page.getByTestId('teen-door-go').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
}
/** Click a spot of the model (mm). */
async function tap(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(([a, b, c]) => window.__cadabraWs!.screenPoint(a!, b!, c!), [
    x,
    y,
    z,
  ] as const);
  await page.mouse.click(p!.x, p!.y);
}
async function step(page: Page, press: () => Promise<void>) {
  const waiting = page.waitForEvent('download');
  await press();
  const d = await waiting;
  let text = '';
  for await (const c of await d.createReadStream())
    text += new TextDecoder('latin1').decode(c as Uint8Array);
  return { name: d.suggestedFilename(), text };
}
function expectStep(f: { name: string; text: string }, name: string) {
  expect(f.name.replaceAll('_', ' ')).toBe(`${name}.step`);
  expect(f.text.startsWith('ISO-10303-21;')).toBe(true);
  expect(f.text.trimEnd().endsWith('END-ISO-10303-21;')).toBe(true);
  expect(f.text).toMatch(/SI_UNIT\(\s*\.MILLI\.\s*,\s*\.METRE\.\s*\)/);
  expect(f.text).toContain(`PRODUCT('${name}'`);
  expect(f.text).toContain('MANIFOLD_SOLID_BREP');
}

test('a kid build goes to Cadabra Teen and back, with its undo steps', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await page.getByRole('button', { name: 'Add Box' }).click();
  await kidReady(page);
  await page.getByRole('button', { name: 'Add Tube' }).click();
  await expect(page.getByTestId('chip')).toHaveCount(2);
  await expect(page.getByTestId('chip-locked')).toHaveCount(0);
  const before = await kidTree(page);

  // A tap by accident: Stay here, or Escape.
  await page.getByTestId('to-teen').click();
  await expect(page.getByTestId('teen-door')).toBeVisible();
  await page.getByTestId('teen-door-stay').click();
  await page.getByTestId('to-teen').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('teen-door')).toHaveCount(0);
  await expect(page.getByTestId('workspace')).toBeVisible();

  await toTeen(page);
  await expect(page.getByTestId('tree-kid')).toContainText('Kid shapes');
  await page.getByTestId('tree-kid').click();
  await expect(page.getByTestId('kid-panel')).toContainText('Box');
  await expect(page.getByTestId('kid-panel')).toContainText('Tube');
  await page.getByTestId('kid-edit').click();
  await kidReady(page);
  expect(await kidTree(page)).toEqual(before);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('chip')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo' }).click();
  expect(await kidTree(page)).toEqual(before);

  // Still in kid mode, with the same build, after a reload.
  await page.reload();
  await kidReady(page);
  expect(await kidTree(page)).toEqual(before);
});

test('teen work is a locked block: it can be tapped, not changed', async ({ page }) => {
  await open(page, mixedBuild());
  const before = await kidTree(page);
  // Tapping it in the view, on its chip or on its lock says what it is.
  await tap(page, 0.4 * IN, 1.5 * IN, IN);
  await expect(page.getByTestId('locked-panel')).toContainText('Made in Cadabra Teen');
  await expect(page.getByTestId('chip-locked')).toHaveAttribute('aria-pressed', 'true');
  // Nothing takes it away or moves it.
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  const p = (await page.evaluate(() => window.__cadabraWs!.screenPoint(10, 38, 25.4)))!;
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 80, p.y + 20, { steps: 5 });
  await page.mouse.up();
  expect(await kidTree(page)).toEqual(before);

  await page.getByTestId('chip-locked').click();
  await expect(page.getByTestId('locked-panel')).toHaveCount(0);
  await page.getByTestId('lock-badge').click();
  await expect(page.getByTestId('locked-panel')).toBeVisible();
  const lock = (await page.getByTestId('lock-badge').boundingBox())!;
  expect(Math.min(lock.width, lock.height)).toBeGreaterThanOrEqual(48);

  // Kid shapes work as always next to it: a new one doesn't land in the block.
  const volume = await kidVolume(page);
  await page.getByRole('button', { name: 'Add Box' }).click();
  await expect.poll(() => kidVolume(page)).toBeCloseTo(volume + IN ** 3, 0);
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect.poll(() => kidVolume(page)).toBeCloseTo(volume + 2 * IN ** 3, 0);
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByTestId('chip').filter({ hasText: 'Tower' }).click();
  await expect(page.getByTestId('lock-badge')).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('chip').filter({ hasText: 'Tower' })).toHaveCount(0);
  const after = await kidTree(page);
  expect(after.teen).toEqual(before.teen);
});

test('Stick says why it does not stick to the locked block', async ({ page }) => {
  await open(page, mixedBuild());
  await page.getByRole('button', { name: 'Add Ball' }).click();
  await page.getByRole('button', { name: /^Stick/ }).click();
  const before = await kidTree(page);
  await tap(page, 0.3 * IN, 1.6 * IN, IN);
  await expect(page.locator('.stick-hint')).toContainText('locked block');
  expect(await kidTree(page)).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('.stick-hint')).toHaveCount(0);
});

test('Undo in kid mode never undoes teen work', async ({ page }) => {
  await open(page, mixedBuild());
  await toTeen(page);
  await expect
    .poll(() => page.evaluate(() => !!window.__cadabraTeen?.snapshot().model), { timeout: 90_000 })
    .toBe(true);
  await page.getByTestId('tree-c1').click();
  await page.getByTestId('suppress').click();
  await toKid(page);
  await kidReady(page);
  await page.getByRole('button', { name: 'Add Box' }).click();
  await expect(page.getByTestId('chip')).toHaveCount(3);
  await page.getByRole('button', { name: 'Undo' }).click(); // the box: the child's own step
  await expect(page.getByTestId('chip')).toHaveCount(2);
  const before = await kidTree(page);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('undo-locked-note')).toBeVisible();
  expect(await kidTree(page)).toEqual(before);
  await page.getByTestId('undo-locked-note').getByRole('button', { name: 'OK' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByTestId('undo-locked-note').getByRole('button', { name: /Teen/ }).click();
  // There, Undo works on everything.
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  const c1 = await page.evaluate(() => window.__cadabraTeen!.tree().teen!.at(-1));
  expect(c1).not.toHaveProperty('suppressed');
});

test("a teen step that can't be built is left out, and the child can go on", async ({ page }) => {
  await open(page, brokenBuild());
  await expect(page.getByTestId('missing-note')).toContainText("can't be built");
  await expect(page.getByTestId('view-error')).toHaveCount(0);
  const volume = await kidVolume(page);
  await page.getByTestId('missing-note').getByRole('button', { name: 'OK' }).click();
  await page.getByRole('button', { name: 'Add Box' }).click();
  await expect.poll(() => kidVolume(page)).toBeCloseTo(volume + IN ** 3, 0);
  await expect(page.getByTestId('missing-note')).toHaveCount(0); // said once
  await expect(page.locator('.print-badge')).toContainText('locked block', { timeout: 60_000 });
  // Nothing of the teen's is lost, and there it can be repaired.
  expect((await kidTree(page)).teen).toEqual(brokenBuild().teen);
  await page.getByTestId('chip-locked').click();
  await expect(page.getByTestId('locked-missing')).toBeVisible();
  await page.getByTestId('locked-open-teen').click();
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect(page.getByTestId('tree-c1')).toHaveClass(/failed|bad|error/, { timeout: 90_000 });
});

test('a child who takes away what a teen step needs gets Undo', async ({ page }) => {
  // The teen's cut goes through the child's own box.
  const t = mixedBuild();
  const base = { ...t.features[0]!, id: 'base', name: 'Base' };
  await open(page, { version: 1, features: [base], teen: cutsTheTower() });
  const volume = await kidVolume(page);
  await expect(page.getByTestId('missing-note')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Ball' }).click();
  await page.getByTestId('chip').filter({ hasText: 'Base' }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('missing-note')).toContainText('Now part');
  await page.getByTestId('missing-note').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('missing-note')).toHaveCount(0);
  await expect.poll(() => kidVolume(page)).toBeGreaterThan(volume);
});
const cutsTheTower = () => {
  const [, , sketch, cut] = teenBlock().teen!;
  const s = JSON.parse(JSON.stringify(sketch)) as { points: { x: number; y: number }[] };
  for (const p of s.points) p.x += 2 * IN;
  return [{ ...sketch!, points: s.points, dims: [] }, cut!] as FeatureTree['teen'];
};

test('a teacher build has no way out of kid mode, and its locked block says so', async ({
  page,
}) => {
  await open(page, mixedBuild(), { title: 'Marble run', steps: [{ text: 'Add a ball' }] });
  await expect(page.getByTestId('to-teen')).toHaveCount(0);
  await page.getByTestId('chip-locked').click();
  await expect(page.getByTestId('locked-panel')).toContainText('Made in Cadabra Teen');
  await expect(page.getByTestId('locked-open-teen')).toHaveCount(0);
});

test('a teen step still open in its panel is kept when switching to Kid', async ({ page }) => {
  await newBlock(page);
  await page.getByTestId('tree-kid').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: /^Extrude 1/ }).click();
  await page.getByTestId('depth').fill('20');
  await expectVolume(page, 24_000);
  await toKid(page);
  await kidReady(page);
  expect(await kidVolume(page)).toBeCloseTo(24_000, 0);
  await expect(page.getByTestId('chip-locked')).toBeVisible();
});

test('STEP files: from kid mode and from teen mode, also offline', async ({ page, context }) => {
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
  await openFile(page, mixedBuild());
  await page.getByTestId('print-button').click();
  await expect(page.getByTestId('save-step')).toBeEnabled({ timeout: 60_000 });
  const size = (await page.getByTestId('save-step').boundingBox())!;
  expect(size.height).toBeGreaterThanOrEqual(48);
  const kid = await step(page, () => page.getByTestId('save-step').click());
  expectStep(kid, 'Marble run');
  await page.getByRole('button', { name: 'Close' }).click();

  await toTeen(page);
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByTestId('save-step')).toBeEnabled({ timeout: 60_000 });
  const teen = await step(page, () => page.getByTestId('save-step').click());
  expectStep(teen, 'Marble run');
});
