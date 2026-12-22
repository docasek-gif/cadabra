// The "Open in Cadabra Teen?" question listens for Escape from the moment it is there, also
// when the key comes before the next frame is drawn.
import { expect, test } from './fixtures';

test('a very quick Escape closes the question', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('build-new').click();
  await expect(page.getByTestId('to-teen')).toBeVisible();
  const seen = await page.evaluate(async () => {
    const door = () => !!document.querySelector('[data-testid="teen-door"]');
    document.querySelector<HTMLElement>('[data-testid="to-teen"]')!.click();
    // Only promises, no frame in between.
    for (let i = 0; i < 50 && !door(); i++) await Promise.resolve();
    const opened = door();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return opened;
  });
  expect(seen).toBe(true);
  await expect(page.getByTestId('teen-door')).toHaveCount(0);
  await expect(page.getByTestId('workspace')).toBeVisible();
});
