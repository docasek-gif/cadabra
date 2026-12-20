// Letters and drawn shapes in projects (saving, files, damaged data) and in the workspace maths.
import { describe, expect, it } from 'vitest';
import {
  box,
  outline,
  text,
  type Feature,
  type FeatureTree,
  type OutlineFeature,
  type TextFeature,
} from '../../src/model/featureTree';
import {
  featureBounds,
  featureContains,
  featureHeight,
  featureWidth,
  hasSideHandle,
  rowLimits,
  sizeRows,
  solidAt,
  stepRow,
  withSize,
} from '../../src/model/geometry';
import { repairTree } from '../../src/model/repair';
import { validateTree } from '../../src/model/validate';
import { validateTreeFull } from '../../src/model/validateContent';
import { commit, redo, startHistory, undo } from '../../src/project/history';
import { vertexColors } from '../../src/view/colorize';
import { newProject, projectFromFile, projectToFile, readProject } from '../../src/project/project';
import { addShape, copyShape, setText, shapeName, TRAY } from '../../src/workspace/actions';
import { handleAnchors, dragHandle } from '../../src/workspace/Handles';

const tri = outline({
  id: 'o1',
  name: 'Drawing',
  shape: {
    type: 'path',
    start: [-10, -10],
    segs: [
      { t: 'line', to: [10, -10] },
      { t: 'curve', to: [-10, -10], via: [0, 12] },
    ],
  },
  height: 12.7,
});
const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });

describe('saving and reading', () => {
  it('letters, drawings and a drawing in progress survive a project file round trip', () => {
    const t: FeatureTree = {
      ...tree(text({ id: 't1', text: 'Hi' }), tri),
      draft: { start: [0, 0], segs: [{ t: 'line', to: [6.35, 0] }] },
    };
    const p = newProject({ name: 'Mix', tree: t, now: 5 });
    const back = projectFromFile(projectToFile(p));
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.project.tree).toEqual(t);
      expect(back.project.tree.version).toBe(1);
      expect(back.project.format).toBe(1);
    }
  });

  it('old projects (no letters, no draft) still open unchanged', () => {
    const p = newProject({ name: 'Old', tree: tree(box({ id: 'b' })), now: 5 });
    const r = readProject(JSON.parse(JSON.stringify(p)), { keepId: true });
    expect(r.ok && r.project.tree).toEqual(p.tree);
  });

  it('undo steps with letters and drawings are kept too', () => {
    const a = tree(box({ id: 'b' }));
    const b = tree(box({ id: 'b' }), text({ id: 't1' }));
    const p = { ...newProject({ tree: b }), past: [a] };
    const r = readProject(JSON.parse(JSON.stringify(p)), { keepId: true });
    expect(r.ok && r.project.past).toEqual([a]);
  });

  it('a damaged drawing in progress is dropped, the build still opens', () => {
    const p = JSON.parse(JSON.stringify(newProject({ tree: tree(box({ id: 'b' })) })));
    for (const draft of [
      { start: 'x', segs: [] },
      { start: [0, 0], segs: 'no' },
      { start: [NaN, 0], segs: [] },
      5,
      null,
      { start: [0, 0], segs: [{ t: 'curve', to: [1, 1] }] },
    ]) {
      p.tree.draft = draft;
      const r = readProject(p);
      expect(r.ok, JSON.stringify(draft)).toBe(true);
      if (r.ok) expect(r.project.tree.draft).toBeUndefined();
    }
  });

  it('letters with a damaged word are repaired, bad sizes are kept for the engine to explain', () => {
    const p = JSON.parse(JSON.stringify(newProject({ tree: tree(text({ id: 't1' })) })));
    p.tree.features[0].text = 12345;
    let r = readProject(p);
    expect(r.ok && (r.project.tree.features[0] as TextFeature).text).toBe('Hi');
    p.tree.features[0].text = '\u0000a\u0007b';
    r = readProject(p);
    expect(r.ok && (r.project.tree.features[0] as TextFeature).text).toBe('a b');
    p.tree.features[0].size = 'big';
    r = readProject(p);
    expect(r.ok).toBe(true); // kept: the engine reports "not a number"
    expect(validateTree((r as { project: { tree: FeatureTree } }).project.tree)[0]?.code).toBe(
      'not-a-number',
    );
  });

  it('a drawing with damaged outline is kept (the engine explains), a missing outline too', () => {
    for (const shape of [
      undefined,
      null,
      5,
      { type: 'path' },
      { type: 'circle', radius: 'x' },
      { type: 'path', start: [0, 0], segs: [1, 2] },
    ]) {
      const p = JSON.parse(JSON.stringify(newProject({ tree: tree(tri) })));
      p.tree.features[0].shape = shape;
      const r = readProject(p);
      expect(r.ok, JSON.stringify(shape)).toBe(true);
      if (r.ok) {
        const errs = validateTreeFull(r.project.tree);
        expect(errs).toHaveLength(1);
        expect(errs[0]!.code).toBe('outline-bad');
      }
    }
  });

  it('a feature of an unknown kind still makes the tree unusable', () => {
    const p = JSON.parse(JSON.stringify(newProject({ tree: tree(text({ id: 't1' })) })));
    p.tree.features[0].kind = 'banana';
    expect(readProject(p)).toEqual({ ok: false, reason: 'damaged' });
  });

  it('the newest tree is damaged: falls back to the newest good undo step', () => {
    const good = tree(box({ id: 'b' }));
    const p = JSON.parse(
      JSON.stringify({ ...newProject({ tree: tree(text({ id: 't1' })) }), past: [good] }),
    );
    p.tree.features[0].kind = 'banana';
    const r = readProject(p);
    expect(r.ok && r.project.tree).toEqual(good);
  });
});

describe('validation split', () => {
  it('the light check (home screen) accepts what the full check will explain', () => {
    const bad = tree(
      text({ id: 't', text: '😀' }),
      outline({ id: 'o', shape: { type: 'circle', radius: -1 } }),
    );
    expect(validateTree(bad)).toEqual([]);
    const codes = validateTreeFull(bad).map((e) => e.code);
    expect(codes).toEqual(['bad-text', 'outline-tiny']);
  });
  it('messages are child safe', () => {
    for (const e of validateTreeFull(
      tree(text({ text: '😀' }), outline({ shape: { type: 'path', start: [0, 0], segs: [] } })),
    )) {
      expect(e.message).toMatch(/^[A-Z]/);
      expect(e.message.length).toBeLessThan(90);
      expect(e.detail).toBeUndefined();
    }
  });
  it('repairTree is gentle with good letters', () => {
    const t = tree(text({ id: 't', text: 'Hello World' }));
    expect(repairTree(structuredClone(t))).toEqual(t);
  });
});

describe('geometry of letters and drawings', () => {
  const word = text({
    id: 't',
    text: 'Hello',
    size: 25.4,
    thickness: 6.35,
    position: { x: 10, y: 20, z: 0 },
  });
  it('sizes: letters have Tall / Thick / Up; drawings have Thick / Up', () => {
    expect(sizeRows(word).map((r) => r.key)).toEqual(['tall', 'thick', 'up']);
    expect(sizeRows(tri).map((r) => r.key)).toEqual(['thick', 'up']);
    expect(featureHeight(word)).toBe(6.35);
    expect(featureHeight(tri)).toBe(12.7);
  });
  it('+ and − step by quarter inches within limits', () => {
    const up = stepRow(word, 'tall', 1, 'in') as TextFeature;
    expect(up.size).toBeCloseTo(31.75, 6);
    expect((withSize(word, 'tall', 99999) as TextFeature).size).toBeLessThanOrEqual(600);
    expect((withSize(word, 'tall', -5) as TextFeature).size).toBeCloseTo(6.35, 6);
    expect((withSize(tri, 'thick', 0) as OutlineFeature).height).toBeCloseTo(6.35, 6);
    expect(rowLimits(word, 'tall').max).toBeLessThanOrEqual(600);
    expect(rowLimits(tri, 'thick').min).toBeGreaterThan(0);
  });
  it('bounds and contains', () => {
    const b = featureBounds(word);
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(10, 6);
    // The box also covers letters that stick out above or below the capitals (g, y, d...).
    expect(b.max.y - b.min.y).toBeGreaterThanOrEqual(25.4 - 1e-6);
    expect(b.max.y - b.min.y).toBeLessThan(25.4 * 1.6);
    const caps = featureBounds({ ...word, text: 'HI' } as TextFeature);
    expect(caps.max.y - caps.min.y).toBeGreaterThanOrEqual(25.4 - 1e-6);
    expect(caps.max.y - caps.min.y).toBeLessThan(25.4 * 1.1); // capitals only overshoot a little
    expect(featureWidth(word)).toBeGreaterThan(50);
    expect(featureContains(word, { x: 10, y: 20, z: 3 })).toBe(true);
    expect(featureContains(word, { x: 10, y: 20, z: 9 })).toBe(false);
    const ob = featureBounds(tri);
    expect(ob.max.z).toBeCloseTo(12.7, 6);
    expect(featureContains(tri, { x: 0, y: -5, z: 5 })).toBe(true);
    expect(featureContains(tri, { x: 9, y: 11, z: 5 })).toBe(false);
    expect(featureContains(tri, { x: 0, y: -5, z: 50 })).toBe(false);
  });
  it('handles: letters scale from the side, drawings have no side handle', () => {
    expect(hasSideHandle(word)).toBe(true);
    expect(hasSideHandle(tri)).toBe(false);
    const a = handleAnchors(word);
    expect(a.top.z).toBe(6.35);
    expect(a.side.x).toBeCloseTo(10 + featureWidth(word) / 2, 6);
    // dragging the side outwards by the width makes the letters about twice as big
    const w = featureWidth(word);
    const ray = { origin: { x: 10 + w, y: -300, z: a.side.z }, dir: { x: 0, y: 1, z: 0 } };
    const bigger = dragHandle(word, 'side', ray, 0, 'in') as TextFeature;
    expect(bigger.size).toBeGreaterThan(word.size * 1.8);
  });
  it('colors: a drawn solid owns its points, touching surfaces go to the right shape', () => {
    const slab = box({ id: 'slab', size: { x: 100, y: 100, z: 10 }, color: 'orange' });
    const label = text({ id: 'lbl', text: 'Go', color: 'blue', position: { x: 0, y: 0, z: 10 } });
    const t = tree(slab, label);
    // the slab's top face at the letters' bottom plane faces up: it is the slab's, not the letters'
    expect(solidAt(t, { x: 0, y: 0, z: 10 }, 0.2, { x: 0, y: 0, z: 1 })?.id).toBe('slab');
    // the letters' top (and walls) belong to the letters
    expect(solidAt(t, { x: 0, y: 0, z: 16.35 }, 0.2, { x: 0, y: 0, z: 1 })?.id).toBe('lbl');
    expect(solidAt(t, { x: 0, y: 0, z: 10 }, 0.2, { x: 1, y: 0, z: 0 })?.id).toBe('lbl');
    const rgb = (hex: string): [number, number, number] => [hex === '#7fa6f0' ? 1 : 0, 0, 0];
    const c = vertexColors(
      new Float32Array([0, 0, 10, 0, 0, 10]),
      t,
      rgb,
      new Float32Array([0, 0, 1, 1, 0, 0]),
    );
    expect([c[0], c[3]]).toEqual([0, 1]);
  });
});

describe('workspace actions for letters', () => {
  it('Letters is in the tray and adds a word on a free spot', () => {
    expect(TRAY.map((t) => t.kind)).toContain('text');
    const r = addShape(tree(box({ id: 'b' })), 'text', 'in');
    const f = r.tree.features[1] as TextFeature;
    expect(f.kind).toBe('text');
    expect(f.text).toBe('Hi');
    const a = featureBounds(r.tree.features[0]!);
    const b = featureBounds(f);
    expect(
      b.min.x >= a.max.x || b.max.x <= a.min.x || b.min.y >= a.max.y || b.max.y <= a.min.y,
    ).toBe(true);
    expect(shapeName(f)).toBe('Hi');
  });
  it('setText changes only the word; copy keeps it', () => {
    const r = addShape(tree(), 'text', 'in');
    const id = r.id;
    const t2 = setText(r.tree, id, 'Cat');
    expect((t2.features[0] as TextFeature).text).toBe('Cat');
    expect(setText(t2, id, 'Cat')).toBe(t2);
    expect(setText(t2, 'nope', 'x')).toBe(t2);
    const c = copyShape(t2, id, 'in')!;
    expect((c.tree.features[1] as TextFeature).text).toBe('Cat');
    expect(c.tree.features[1]!.id).not.toBe(id);
  });
  it('a drawing is named Drawing', () => {
    expect(shapeName({ ...tri, name: undefined })).toBe('Drawing');
  });
  it('undo history with a draft works like any change', () => {
    const a: FeatureTree = tree();
    const b: FeatureTree = { ...a, draft: { start: [0, 0], segs: [] } };
    const c: FeatureTree = {
      ...a,
      draft: { start: [0, 0], segs: [{ t: 'line', to: [6.35, 0] }] },
    };
    let h = startHistory(a, [], []);
    h = commit(h, b);
    h = commit(h, c);
    h = undo(h);
    expect(h.present).toBe(b);
    h = undo(h);
    expect(h.present.draft).toBeUndefined();
    h = redo(redo(h));
    expect(h.present).toBe(c);
  });
});
