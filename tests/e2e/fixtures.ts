// Shared Playwright setup for the e2e tests. Import `test` and `expect` from here.
//
// Why: Playwright's WebKit for Windows (the test browser, not Safari) has an engine
// bug. Now and then a page with the 3D view stops running animation frames
// (requestAnimationFrame callbacks never fire) while its scripts, timers and
// screenshots keep working. Playwright needs animation frames to click (its
// "stable" check, and mouse events), so if it is waiting for one, the test hangs
// until it times out (about 1 full run in 10 here). Traced in the browser: it
// starts right after a WebGL frame, other pages in the same browser keep working,
// and any small visible change on the page makes frames run again, while
// only losing the WebGL context does not. See CLAUDE.md, "M4".
//
// So in WebKit only, each page gets a tiny watchdog: if an animation frame it
// asked for hasn't come within a second, it repaints a 1px dot. The app is not
// changed in any way; this only keeps the test browser from stalling.
import { test as base, expect } from '@playwright/test';

const NUDGE_MESSAGE = '[e2e] webkit animation frames nudged';

function keepAnimationFramesComing(message: string) {
  let askedAt = 0;
  let dot: HTMLElement | null = null;
  let lastTick = performance.now();
  const nudge = (detail: string) => {
    if (!dot) {
      dot = document.createElement('div');
      dot.setAttribute('aria-hidden', 'true');
      dot.style.cssText =
        'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none;z-index:2147483647';
      document.documentElement.appendChild(dot);
    }
    dot.style.background =
      dot.style.background === 'rgb(0, 0, 1)' ? 'rgb(0, 0, 2)' : 'rgb(0, 0, 1)';
    console.info(`${message} (${detail})`);
  };
  setInterval(() => {
    const now = performance.now();
    const tickGap = now - lastTick; // over 250 ms only if the page itself was busy
    lastTick = now;
    if (askedAt === 0) {
      askedAt = now;
      requestAnimationFrame(() => (askedAt = 0));
    } else if (now - askedAt > 1000 && tickGap < 600 && document.visibilityState === 'visible') {
      // Timers run on time but the frame is over a second late: frames have stalled.
      nudge(`frame asked ${Math.round(now - askedAt)} ms ago, timer gap ${Math.round(tickGap)} ms`);
    }
  }, 250);
}

export const test = base.extend({
  page: async ({ page, browserName }, use, testInfo) => {
    if (browserName !== 'webkit') return use(page);
    const nudges: string[] = [];
    page.on('console', (m) => {
      if (m.text().startsWith(NUDGE_MESSAGE)) nudges.push(m.text().slice(NUDGE_MESSAGE.length + 1));
    });
    await page.addInitScript(keepAnimationFramesComing, NUDGE_MESSAGE);
    await use(page);
    // Say so when it happened, so it stays visible how often the browser stalls.
    if (nudges.length > 0) {
      console.log(`[webkit] animation frames stalled in "${testInfo.title}": ${nudges.join('; ')}`);
    }
  },
});

export { expect };

/**
 * Switch Draw on the way a grown-up would (Settings > Grown-up > Draw), by writing the same
 * setting the switch writes. Call before the first page.goto. Other settings are kept.
 */
export async function unlockDraw(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    try {
      const key = 'cadabra.settings.v1';
      const cur = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
      localStorage.setItem(key, JSON.stringify({ ...cur, drawUnlocked: true }));
    } catch {
      // no storage: nothing to do
    }
  });
}
