import { beforeEach, describe, expect, it } from 'vitest';
import { box } from '../../src/model/featureTree';
import { JOURNAL_KEY, clearJournal, readJournal, writeJournal } from '../../src/project/journal';
import { newProject } from '../../src/project/project';
import {
  MAX_FAILED_OPENS,
  SESSION_KEY,
  decideReopen,
  noteClosed,
  noteOpening,
  noteSettled,
  readSession,
} from '../../src/project/session';

describe('session (reopen where the child left off)', () => {
  beforeEach(() => localStorage.clear());

  it('goes home on a first launch', () => {
    expect(decideReopen()).toEqual({ action: 'home' });
  });

  it('reopens the build that was open', () => {
    noteOpening('p1');
    noteSettled();
    expect(decideReopen()).toEqual({ action: 'reopen', projectId: 'p1' });
  });

  it('goes home after the child closed the build', () => {
    noteOpening('p1');
    noteSettled();
    noteClosed();
    expect(decideReopen()).toEqual({ action: 'home' });
  });

  it(`gives up after opening crashed ${MAX_FAILED_OPENS} times in a row`, () => {
    for (let i = 0; i < MAX_FAILED_OPENS; i++) {
      expect(decideReopen().action).toBe(i === 0 ? 'home' : 'reopen');
      noteOpening('p1'); // ...and the app crashes before noteSettled()
    }
    expect(decideReopen()).toEqual({ action: 'gave-up', projectId: 'p1' });
  });

  it('a different build starts its own count', () => {
    noteOpening('p1');
    noteOpening('p1');
    noteOpening('p2');
    expect(readSession()).toEqual({ openProjectId: 'p2', failedOpens: 1 });
  });

  it('survives damaged storage', () => {
    localStorage.setItem(SESSION_KEY, '{broken');
    expect(decideReopen()).toEqual({ action: 'home' });
    localStorage.setItem(SESSION_KEY, '{"openProjectId":5,"failedOpens":"x"}');
    expect(readSession()).toEqual({ openProjectId: null, failedOpens: 0 });
  });
});

describe('crash journal', () => {
  beforeEach(() => localStorage.clear());

  it('writes and reads the open project', () => {
    const p = newProject({ tree: { version: 1, features: [box()] } });
    expect(writeJournal(p)).toBe(true);
    expect(readJournal()).toEqual(JSON.parse(JSON.stringify(p)));
    clearJournal();
    expect(readJournal()).toBeNull();
  });

  it('reads damaged text as nothing', () => {
    localStorage.setItem(JOURNAL_KEY, 'not json');
    expect(readJournal()).toBeNull();
  });

  it('drops undo steps if the whole project does not fit', () => {
    const p = newProject({ tree: { version: 1, features: [box()] } });
    p.past = [{ version: 1, features: [] }];
    const real = Storage.prototype.setItem;
    let calls = 0;
    Storage.prototype.setItem = function (k: string, v: string) {
      calls++;
      if (calls === 1) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    };
    try {
      expect(writeJournal(p)).toBe(true);
    } finally {
      Storage.prototype.setItem = real;
    }
    expect(readJournal()).toMatchObject({ id: p.id, past: [], tree: p.tree });
  });
});
