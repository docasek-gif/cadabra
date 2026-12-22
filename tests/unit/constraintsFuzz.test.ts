// @vitest-environment node
// Milestone 11: random shapes with random constraints, sizes, drags, trims and removals.
// Whatever is accepted must hold (checked by plain geometry, not by the solver itself);
// whatever is refused must say why and leave the sketch alone.
import { describe, expect, test } from 'vitest';
import { addCon, clashWith, removeCon, setAngle } from '../../src/model/sketchCons';
import {
  addLine,
  addPremade,
  addRect,
  deleteEntities,
  dragPoint,
  newSketch,
  removeDim,
  setDim,
  trimAt,
} from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { canHold, Decided, lineMap, tiedTo } from '../../src/model/sketchRules';
import { sketchStatus, usedPoints } from '../../src/model/sketchSolve';
import { ORIGIN_ID, type P2, type SketchItem } from '../../src/model/teenTypes';
import { broken, dice, len } from '../helpers/sketchRulesCheck';

const empty = () => newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });

function polygon(sk: SketchItem, rnd: () => number, mid: P2): SketchItem {
  const n = 3 + Math.floor(rnd() * 4);
  const at: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.6 * rnd()) / n) * Math.PI * 2;
    const r = 8 + 20 * rnd();
    at.push([mid[0] + r * Math.cos(a), mid[1] + r * Math.sin(a)]);
  }
  for (let i = 0; i < n; i++) {
    const r = addLine(sk, { at: at[i]! }, { at: at[(i + 1) % n]! });
    if (r.ok) sk = r.sketch;
  }
  return sk;
}

function start(rnd: () => number): SketchItem {
  let sk = polygon(empty(), rnd, [30 * rnd(), 30 * rnd()]);
  if (rnd() < 0.3) sk = polygon(sk, rnd, [100, 20]);
  if (rnd() < 0.2) {
    const r = addRect(sk, { id: ORIGIN_ID }, { at: [-30, -20] });
    if (r.ok) sk = r.sketch;
  }
  if (rnd() < 0.2) {
    const r = addPremade(sk, { kind: 'hexagon', side: 9 }, [-60, 40]);
    if (r.ok) sk = r.sketch;
  }
  return sk;
}

const area = (sk: SketchItem) => JSON.stringify([sk.points, sk.entities, sk.dims, sk.cons]);

describe('random edits', () => {
  for (const block of [0, 1, 2, 3])
    test(`block ${block + 1}: accepted = everything holds, refused = nothing changed`, () => {
      const seen = { ok: 0, no: 0 };
      for (let seed = block * 60; seed < block * 60 + 60; seed++) {
        const rnd = dice(seed + 1);
        let sk = start(rnd);
        const pick = <T>(l: readonly T[]) => l[Math.floor(rnd() * l.length)]!;
        for (let step = 0; step < 14; step++) {
          const lines = sk.entities.filter((e) => e.t === 'line').map((e) => e.id);
          if (lines.length < 2) break;
          const e = pick(lines);
          const f = pick(lines.filter((l) => l !== e));
          const was = area(sk);
          const at = `seed ${seed} step ${step}`;
          const what = rnd();
          let r: { ok: true; sketch: SketchItem } | { ok: false; why: string } | null = null;
          if (what < 0.42) r = addCon(sk, pick(['h', 'v', 'par', 'perp', 'eq'] as const), e, f);
          else if (what < 0.55) r = setAngle(sk, 15 + 150 * rnd(), e, rnd() < 0.6 ? f : undefined);
          else if (what < 0.8) r = setDim(sk, { t: 'len', e }, len(sk, e) * (0.6 + 0.9 * rnd()));
          else if (what < 0.86) {
            const b = pick(usedPoints(sk));
            r = setDim(sk, { t: rnd() < 0.5 ? 'dx' : 'dy', a: ORIGIN_ID, b }, 1 + 40 * rnd());
          } else if (what < 0.94) {
            const d = dragPoint(sk, pick(usedPoints(sk)), [60 * rnd() - 10, 60 * rnd() - 10]);
            if (d) r = { ok: true, sketch: d };
          } else if (what < 0.96 && sk.cons.length) {
            r = { ok: true, sketch: removeCon(sk, pick(sk.cons).id) };
          } else if (what < 0.97 && sk.dims.length) {
            r = { ok: true, sketch: removeDim(sk, pick(sk.dims).id) };
          } else if (what < 0.985) r = trimAt(sk, e, [0, 0]);
          else r = { ok: true, sketch: deleteEntities(sk, [e]) };
          expect(area(sk), at).toBe(was);
          if (!r) continue;
          if (r.ok) {
            seen.ok++;
            expect(broken(r.sketch), at).toEqual([]);
            sk = r.sketch;
            const st = sketchStatus(sk);
            expect(Number.isInteger(st.missing) && st.missing >= 0, at).toBe(true);
            if (st.missing === 0) expect(st.under.size, at).toBe(0);
          } else {
            seen.no++;
            expect(r.why.length, at).toBeGreaterThan(10);
          }
        }
      }
      expect(seen.ok).toBeGreaterThan(300);
      expect(seen.no).toBeGreaterThan(20);
    });
});

describe('random checks of what is said', () => {
  test('a line that is said to be free really can be sized; a decided one really can not', () => {
    let free = 0;
    let fixed = 0;
    let missed = 0;
    for (let seed = 500; seed < 620; seed++) {
      const rnd = dice(seed);
      let sk = polygon(empty(), rnd, [20, 20]);
      const ids = [...lineMap(sk).keys()];
      const any = () => ids[Math.floor(rnd() * ids.length)]!;
      for (let k = 0; k < 6; k++) {
        const e = any();
        const f = any();
        const r =
          k % 2
            ? addCon(sk, (['par', 'perp', 'eq'] as const)[k >> 1]!, e, f)
            : setDim(sk, { t: 'len', e }, len(sk, e));
        if (r.ok) sk = r.sketch;
      }
      const d = new Decided(sk, false);
      for (const e of ids) {
        if (sk.dims.some((x) => x.t === 'len' && x.e === e)) continue;
        const r = [1.003, 0.997].map((k) => setDim(sk, { t: 'len', e }, len(sk, e) * k));
        if (d.length(e)) {
          fixed++;
          expect(
            r.some((x) => x.ok),
            `seed ${seed} ${e}`,
          ).toBe(false);
        } else {
          free++;
          if (!r.some((x) => x.ok)) missed++;
        }
      }
    }
    expect(free).toBeGreaterThan(80);
    expect(fixed).toBeGreaterThan(40);
    expect(missed).toBe(0);
  });

  test('named clashes: the named ones really clash, and without any one of them they do not', () => {
    let named = 0;
    for (let seed = 900; seed < 980; seed++) {
      const rnd = dice(seed);
      let sk = polygon(empty(), rnd, [20, 20]);
      const ids = [...lineMap(sk).keys()];
      for (const e of ids) {
        const r = setDim(sk, { t: 'len', e }, len(sk, e));
        if (r.ok) sk = r.sketch;
      }
      const a = setAngle(sk, 85, ids[0]!, ids[1]!);
      if (a.ok) sk = a.sketch;
      const bad = {
        ...sk,
        cons: [...sk.cons, { id: 'cX', t: 'eq', e: ids[0]!, f: ids[2]! }],
      };
      const clash = clashWith(bad, 'cX');
      if (clash.length === 0) continue;
      named++;
      expect(clash.every((c) => tiedTo(bad, 'cX').includes(c))).toBe(true);
      expect(canHold(bad, new Set(['cX', ...clash]))).toBe(false);
      for (const c of clash)
        expect(canHold(bad, new Set(['cX', ...clash.filter((x) => x !== c)]))).toBe(true);
    }
    expect(named).toBeGreaterThan(50);
  });

  test('the count of missing sizes is the same for both ways of solving', () => {
    for (let seed = 0; seed < 150; seed++) {
      const rnd = dice(seed + 7000);
      let sk = start(rnd);
      const ids = [...lineMap(sk).keys()];
      for (let k = 0; k < 6; k++) {
        const e = ids[Math.floor(rnd() * ids.length)]!;
        const r =
          rnd() < 0.7
            ? setDim(sk, { t: 'len', e }, len(sk, e) * (0.8 + 0.4 * rnd()))
            : setDim(sk, { t: rnd() < 0.5 ? 'dx' : 'dy', a: ORIGIN_ID, b: 'p1' }, 10);
        if (r.ok) sk = r.sketch;
      }
      const d = new Decided(sk, true);
      const st = sketchStatus(sk);
      expect(d.free(usedPoints(sk)), `seed ${seed}`).toBe(st.missing);
      for (const e of ids) expect(d.length(e), `seed ${seed} ${e}`).toBe(st.lengthFixed.has(e));
    }
  });
});

describe('speed', () => {
  test('a big shape stays quick', () => {
    // 60 joined lines, every other one square to the one before it: a long staircase.
    let sk = empty();
    let at: P2 = [1, 1];
    for (let i = 0; i < 60; i++) {
      const to: P2 = [at[0] + (i % 2 ? 1 : 9), at[1] + (i % 2 ? 7 : 1.5)];
      const r = addLine(sk, { at }, { at: to });
      if (r.ok) sk = r.sketch;
      at = to;
    }
    const ids = [...lineMap(sk).keys()];
    const time = (f: () => void) => {
      const t = performance.now();
      f();
      return performance.now() - t;
    };
    const took: number[] = [];
    for (let i = 1; i < 30; i++)
      took.push(
        time(() => {
          const r = addCon(sk, i % 2 ? 'perp' : 'par', ids[i - 1 - ((i + 1) % 2)]!, ids[i]!);
          if (r.ok) sk = r.sketch;
          sketchStatus(sk);
        }),
      );
    expect(sk.cons.length).toBeGreaterThan(20);
    expect(broken(sk)).toEqual([]);
    const size = time(() => expect(setDim(sk, { t: 'len', e: ids[3]! }, 12).ok).toBe(true));
    const drag = time(() => dragPoint(sk, 'p20', [50, 50]));
    console.log(
      `60 lines: add ≤ ${Math.max(...took).toFixed(1)} ms, size ${size.toFixed(1)} ms, drag ${drag.toFixed(1)} ms`,
    );
    expect(Math.max(...took, size, drag)).toBeLessThan(1000);
  });
});
