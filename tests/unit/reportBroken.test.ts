// The report when the device's storage is missing or stuck.
import { afterEach, describe, expect, it, vi } from 'vitest';

async function load() {
  vi.resetModules();
  return {
    ...(await import('../../src/log/report')),
    ...(await import('../../src/log/errorLog')),
  };
}

describe('problem report without storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the errors of this visit when there is no IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const { recordError, reportNow, readReport, formatReport } = await load();
    await recordError('error', new Error('no database here'));
    const report = formatReport(await readReport(reportNow()));
    expect(report).toContain("couldn't be read; 1 error since the app was opened is listed");
    expect(report).toContain('Message: no database here');
  });

  it('gives up on a database that never answers', async () => {
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    const { reportNow, readReport, formatReport } = await load();
    const data = await readReport(reportNow(), 20);
    expect(data.logRead).toBe(false);
    expect(formatReport(data)).toContain('Cadabra problem report');
  });

  it('works when localStorage is blocked', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    const { reportNow, readReport, formatReport } = await load();
    expect(formatReport(await readReport(reportNow()))).toContain('Units: inches');
  });
});
