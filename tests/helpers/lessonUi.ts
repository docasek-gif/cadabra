// Shared clicking helpers for the lesson tests (and the lesson screenshots).
import type { Page } from '@playwright/test';
import { expect } from '../e2e/fixtures';
import type { Feature } from '../../src/model/featureTree';

export const IN = 25.4;
export type Hook = NonNullable<Window['__cadabraWs']>;
export type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;
export const fileOf = (name: string, text: string) =>
  ({
    name,
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  }) as FilePayload;

export const hookReady = (page: Page) => page.waitForFunction(() => !!window.__cadabraWs);
export const shapes = async (page: Page) => {
  await hookReady(page);
  return (await page.evaluate(() => (window.__cadabraWs as Hook).tree().features)) as Feature[];
};
export const volume = (page: Page) =>
  page.evaluate(() => {
    const m = (window.__cadabraWs as Hook).snapshot();
    return m.model ? m.model.volume : -1;
  });
export const stepNum = (page: Page) => page.getByTestId('step-num');
export const add = (page: Page, kind: 'box' | 'cylinder' | 'sphere' | 'cone') =>
  page.getByTestId(`add-${kind}`).click();
export async function press(page: Page, name: string, times: number) {
  for (let i = 0; i < times; i++) await page.getByRole('button', { name, exact: true }).click();
}

export async function openLesson(page: Page, id: string) {
  await page.getByTestId(`lesson-${id}`).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('step-card')).toBeVisible();
}
export async function goHome(page: Page) {
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('lessons')).toBeVisible();
}

/** Drag a shape with the mouse until it sits on the wanted spot (a few tries if needed). */
export async function dragTo(page: Page, id: string, tx: number, ty: number) {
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
