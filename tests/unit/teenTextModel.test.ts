// Milestone 9c: 3D text and fix-it hints without the kernel: what is stored and repaired, where
// a word sits, and what the engine's trying-out messages do when a try goes wrong.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineClient, type WorkerLike } from '../../src/engine/client';
import type { ToWorker } from '../../src/engine/protocol';
import { emptyTree } from '../../src/model/featureTree';
import { findFixes, niceSizes, offWith, type Ask } from '../../src/model/fixIts';
import { mirrorMove, moveDir } from '../../src/model/copies';
import { BASE_PLANES, cross, dot } from '../../src/model/sketchGeom';
import { activeItems, insertItem, moveBefore, teenItems } from '../../src/model/teenTree';
import { readableMove, wordCorners, wordFrame } from '../../src/model/teenText';
import type { FilletItem, TextItem } from '../../src/model/teenTypes';
import { newProject, readProject } from '../../src/project/project';
import { extrude, rectSketch, teenTree } from '../helpers/teen';

const text = (more: Partial<TextItem> = {}): TextItem => ({
  id: 't1',
  kind: 'text',
  name: 'Text 1',
  text: 'Hi',
  size: 10,
  depth: 2,
  on: { base: 'top' },
  x: 0,
  y: 0,
  ...more,
});
const fillet: FilletItem = { id: 'f1', kind: 'fillet', name: 'Fillet 1', edges: [], r: 50 };

describe('where a word sits', () => {
  it('reads left to right from the front, on every plane and turn', () => {
    for (const pl of Object.values(BASE_PLANES))
      for (const turn of [0, 90, 180, 270] as const) {
        const w = wordFrame({ x: 1, y: 2, turn }, pl);
        expect(dot(cross(w.x, w.y), w.n)).toBeCloseTo(1, 9);
        const [a, b, c] = wordCorners(text(), w);
        expect(dot(b!.map((v, i) => v - a![i]!) as never, w.x)).toBeGreaterThan(5);
        expect(dot(c!.map((v, i) => v - b![i]!) as never, w.y)).toBeGreaterThan(5);
      }
  });
  it('stays readable in a mirror', () => {
    const w = wordFrame(text(), BASE_PLANES.front);
    for (const n of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as const) {
      // prettier-ignore
      const k = readableMove(mirrorMove([...n], 20).move, w);
      const [x, y, out] = [w.x, w.y, w.n].map((d) => moveDir(k, d));
      expect(dot(cross(x!, y!), out!)).toBeCloseTo(1, 9);
    }
  });
});

describe('stored text', () => {
  it('is kept as it is, and small damage is repaired', () => {
    const p = {
      ...newProject({ name: 'Sign' }),
      tree: insertItem(emptyTree(), text({ turn: 90 })),
    };
    const open = (x: unknown) => {
      const r = readProject(JSON.parse(JSON.stringify(x)));
      if (!r.ok) throw new Error('not opened');
      return teenItems(r.project.tree);
    };
    expect(open(p)).toEqual([text({ turn: 90 })]);
    const odd = JSON.parse(JSON.stringify(p)) as typeof p;
    Object.assign(odd.tree.teen![0]!, { cut: 'yes' });
    expect(typeof (open(odd)[0] as TextItem).cut).not.toBe('string');
  });
  it('moving a step before another keeps everything else in order', () => {
    const t = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10), text(), fillet);
    expect(teenItems(moveBefore(t, 'f1', 't1')).map((x) => x.id)).toEqual(['s1', 'x1', 'f1', 't1']);
    expect(teenItems(t).map((x) => x.id)).toEqual(['s1', 'x1', 't1', 'f1']);
  });
});

describe('fix-it hints with a pretend engine', () => {
  const t = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10), fillet);
  const err = { featureId: 'f1', code: 'teen-wont-fit' as const, message: 'x' };
  const upTo = (limit: number): Ask => ({
    try: (x) => {
      const f = activeItems(x).find((i) => i.kind === 'fillet') as FilletItem | undefined;
      const bad = f && !f.suppressed && f.r > limit;
      return Promise.resolve(bad ? { ok: false, errors: [err] } : { ok: true, empty: false });
    },
    topo: () => Promise.resolve(null),
  });
  it('offers the biggest size that was seen to work, whatever that is', async () => {
    for (const unit of ['mm', 'in'] as const)
      for (const limit of niceSizes(unit).filter((v) => v < 50)) {
        const h = await findFixes(t, err, unit, upTo(limit), {});
        const f = h.fixes[0]!;
        expect(f.key).toBe('smaller');
        const r = f.do === 'change' ? (teenItems(f.edit(t)).at(-1) as FilletItem).r : 0;
        expect(r).toBe(limit);
      }
  });
  it('offers only the way out when nothing helps, and going back when even that fails', async () => {
    const none = await findFixes(t, err, 'mm', upTo(-1), {});
    expect(none.fixes.map((f) => f.label)).toEqual(['Switch off Fillet 1']);
    const never: Ask = {
      try: (x) =>
        Promise.resolve(
          activeItems(x).length > 2 ? { ok: false, errors: [err] } : { ok: true, empty: false },
        ),
      topo: () => Promise.resolve(null),
    };
    const back = await findFixes(t, err, 'mm', never, {});
    expect(back.fixes.map((f) => f.label)).toEqual(['Go back to just before Fillet 1']);
  });
  it('switching off takes copies of copies along, but not a mirror of the whole part', () => {
    const a = { to: 'right', gap: 5, n: 2 } as const;
    let u = insertItem(t, { id: 'p1', kind: 'pattern', name: 'P1', of: ['f1'], a });
    u = insertItem(u, { id: 'p2', kind: 'pattern', name: 'P2', of: ['p1'], a });
    u = insertItem(u, {
      id: 'm1',
      kind: 'mirror',
      name: 'M1',
      of: ['f1'],
      whole: true,
      plane: { base: 'right' },
    });
    expect(offWith(u, 'f1')).toEqual(['f1', 'p1', 'p2']);
  });
});

describe('trying things out in the worker', () => {
  class Fake implements WorkerLike {
    sent: ToWorker[] = [];
    onmessage: WorkerLike['onmessage'] = null;
    onerror: WorkerLike['onerror'] = null;
    onmessageerror: WorkerLike['onmessageerror'] = null;
    postMessage(m: ToWorker) {
      this.sent.push(m);
    }
    terminate() {}
    ready() {
      this.onmessage?.({ data: { type: 'ready', initMs: 1, heapBytes: 1 } } as MessageEvent);
    }
  }
  let workers: Fake[];
  let client: EngineClient;
  beforeEach(() => {
    vi.useFakeTimers();
    workers = [];
    client = new EngineClient({
      createWorker: () => {
        const w = new Fake();
        workers.push(w);
        return w;
      },
      tryTimeoutMs: 100,
      buildTimeoutMs: 5000,
      log: () => {},
    });
  });
  afterEach(() => {
    client.dispose();
    vi.useRealTimers();
  });
  it('a try that hangs is given up, and the build behind it is not blamed', async () => {
    client.build(emptyTree());
    workers[0]!.ready();
    const first = workers[0]!.sent.find((m) => m.type === 'build')!;
    workers[0]!.onmessage?.({
      data: {
        type: 'built',
        id: first.id,
        result: { ok: false, errors: [] },
        heapBytes: 1,
      },
    } as MessageEvent);
    const tried = client.tryBuild(emptyTree()).catch(() => 'given up');
    const next = teenTree(rectSketch('s1', 5, 5));
    client.build(next);
    vi.advanceTimersByTime(150);
    expect(await tried).toBe('given up');
    expect(workers).toHaveLength(2);
    workers[1]!.ready();
    expect(workers[1]!.sent.filter((m) => m.type === 'build')).toMatchObject([{ tree: next }]);
    expect(client.snapshot.errors).toEqual([]);
  });
});
