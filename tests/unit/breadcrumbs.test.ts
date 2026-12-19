import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearBreadcrumbs,
  getBreadcrumbs,
  MAX_BREADCRUMBS,
  track,
} from '../../src/log/breadcrumbs';

describe('breadcrumbs', () => {
  beforeEach(clearBreadcrumbs);

  it('keeps actions in order', () => {
    track('a');
    track('b');
    expect(getBreadcrumbs().map((c) => c.action)).toEqual(['a', 'b']);
  });

  it('keeps only the last 50', () => {
    for (let i = 0; i < 80; i++) track(`action ${i}`);
    const crumbs = getBreadcrumbs();
    expect(crumbs).toHaveLength(MAX_BREADCRUMBS);
    expect(crumbs[0]?.action).toBe('action 30');
    expect(crumbs.at(-1)?.action).toBe('action 79');
  });
});
