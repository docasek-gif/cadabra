// Shared steps for the Milestone 9c browser tests, all with the screen's own tools.
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

export type Hook = NonNullable<Window['__cadabraTeen']>;
export const BLOCK = 12_000;
/** A hole this wide through the 10 mm block takes away this much. */
export const bore = (d: number, deep = 10) => (Math.PI * d * d * deep) / 4;

export const expectVolume = (page: Page, mm3: number) =>
  expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? -1), {
      timeout: 90_000,
    })
    .toBeCloseTo(mm3, 0);
export const volume = (page: Page) =>
  page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? -1);
export const items = async (page: Page) => {
  await page.waitForFunction(() => !!window.__cadabraTeen);
  return page.evaluate(() => (window.__cadabraTeen as Hook).tree().teen ?? []);
};
export const tree = (page: Page) => page.getByTestId('feature-tree');

export async function screenPoint(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(
    ([a, b, c]) => (window.__cadabraTeen as Hook).screenPoint(a!, b!, c!),
    [x, y, z],
  );
  expect(p).not.toBeNull();
  return p!;
}
export async function tapPart(page: Page, x: number, y: number, z: number) {
  const p = await screenPoint(page, x, y, z);
  await page.mouse.click(p.x, p.y);
}

/** A 40 × 30 × 10 mm block, made with the screen's own tools. */
export async function newBlock(page: Page) {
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
