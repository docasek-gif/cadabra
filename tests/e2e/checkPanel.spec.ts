// Polish 1c fix: in the teen Check tab, the Turn part buttons stay where they are while the
// print check runs and when its result arrives (they used to jump 31 px down, so a quick tap
// could miss "Lay it down"; seen once as a WebKit failure of the Polish 1b rotation test).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { emptyTree } from '../../src/model/featureTree';
import { newProject, projectToFile } from '../../src/project/project';
import { extrude, rectSketch, teenTree } from '../helpers/teen';

test.setTimeout(180_000);

type FilePayload = Exclude<Parameters<Page['setInputFiles']>[1], string | string[]>;

async function openPart(page: Page, tree: ReturnType<typeof emptyTree>) {
  await page.addInitScript(() =>
    localStorage.setItem(
      'cadabra.settings.v1',
      JSON.stringify({ mode: 'teen', unit: 'mm', printer: 'bambu-p1s', drawUnlocked: false }),
    ),
  );
  await page.goto('./');
  const text = projectToFile(newProject({ name: 'Block', tree }));
  const file = {
    name: 'block.cadabra',
    mimeType: 'application/json',
    buffer: (globalThis as unknown as { Buffer: { from(s: string): unknown } }).Buffer.from(text),
  } as FilePayload;
  await page.getByTestId('open-file').setInputFiles(file);
  await expect(page.getByTestId('teen-workspace')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__cadabraTeen?.snapshot().model?.volume ?? 0), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);
}

test('the Turn part buttons do not move while the check runs', async ({ page }) => {
  await openPart(page, teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10)));
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  const lay = page.getByTestId('turn-part').getByTestId('lay-down');
  const top = async () => (await lay.boundingBox())!.y;
  await expect(page.getByTestId('check-ok')).toBeVisible({ timeout: 60_000 });
  const settled = await top();
  // A turn starts a new check (it waits 0.6 s, then runs): "Checking…" shows meanwhile.
  await page.getByTestId('turn-z').getByRole('button').last().click();
  await expect(page.getByTestId('check-panel')).toContainText('Checking…');
  expect(await top()).toBeCloseTo(settled, 0);
  await expect(page.getByTestId('check-ok')).toBeVisible({ timeout: 60_000 });
  expect(await top()).toBeCloseTo(settled, 0);
  await expect(page.getByTestId('turn-value-z')).toHaveText('15°');
});
