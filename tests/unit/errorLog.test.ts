import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearBreadcrumbs, track } from '../../src/log/breadcrumbs';
import { getEntries, MAX_ENTRIES, recordError } from '../../src/log/errorLog';
import { formatLog } from '../../src/log/exportLog';
import { clearAll } from '../../src/log/idb';

describe('error log', () => {
  beforeEach(async () => {
    await clearAll();
    clearBreadcrumbs();
  });

  it('stores an error with its breadcrumbs', async () => {
    track('tap Teen');
    await recordError('error', new Error('boom'));
    const [entry] = await getEntries();
    expect(entry?.message).toBe('boom');
    expect(entry?.kind).toBe('error');
    expect(entry?.breadcrumbs.map((b) => b.action)).toEqual(['tap Teen']);
  });

  it('handles non-Error rejections', async () => {
    await recordError('unhandledrejection', 'plain string');
    await recordError('unhandledrejection', { code: 7 });
    const messages = (await getEntries()).map((e) => e.message);
    expect(messages).toEqual(['plain string', '{"code":7}']);
  });

  it('keeps only the newest 200 entries', async () => {
    for (let i = 0; i < MAX_ENTRIES + 15; i++) await recordError('error', new Error(`e${i}`));
    const entries = await getEntries();
    expect(entries).toHaveLength(MAX_ENTRIES);
    expect(entries[0]?.message).toBe('e15');
    expect(entries.at(-1)?.message).toBe(`e${MAX_ENTRIES + 14}`);
  });

  it('exports plain readable text', async () => {
    track('open settings');
    await recordError('error', new Error('visible in export'));
    const text = formatLog(await getEntries());
    expect(text).toContain('Cadabra error log');
    expect(text).toContain('Message: visible in export');
    expect(text).toContain('open settings');
  });

  it('says so when empty', () => {
    expect(formatLog([])).toContain('No errors recorded.');
  });
});
