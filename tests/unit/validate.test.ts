import { describe, expect, it } from 'vitest';
import {
  box,
  cone,
  cylinder,
  emptyTree,
  sphere,
  type FeatureTree,
} from '../../src/model/featureTree';
import { pencilCup } from '../../src/model/samples';
import { MAX_SIZE_MM, validateFeature, validateTree } from '../../src/model/validate';

describe('feature tree', () => {
  it('survives a trip through JSON unchanged', () => {
    const tree = pencilCup();
    expect(JSON.parse(JSON.stringify(tree))).toEqual(tree);
  });

  it('gives every new feature its own id', () => {
    const ids = new Set(Array.from({ length: 100 }, () => box().id));
    expect(ids.size).toBe(100);
  });

  it('starts empty and at version 1', () => {
    expect(emptyTree()).toEqual({ version: 1, features: [] });
  });
});

describe('validate', () => {
  it('accepts every normal shape', () => {
    for (const f of [box(), cylinder(), sphere(), cone(), cone({ topDiameter: 0 })]) {
      expect(validateFeature(f)).toBeNull();
    }
    expect(validateTree(pencilCup())).toEqual([]);
  });

  it('rejects a zero size, naming the shape', () => {
    const f = box({ size: { x: 10, y: 0, z: 10 } });
    expect(validateFeature(f)).toMatchObject({ featureId: f.id, code: 'too-small' });
  });

  it('rejects sizes that are not numbers', () => {
    for (const bad of [NaN, Infinity, -Infinity, '12' as unknown as number]) {
      const f = cylinder({ diameter: bad });
      expect(validateFeature(f)?.code).toBe('not-a-number');
    }
  });

  it('rejects shapes too big for any printer', () => {
    expect(validateFeature(sphere({ diameter: MAX_SIZE_MM + 1 }))?.code).toBe('too-big');
  });

  it('rejects negative sizes', () => {
    expect(validateFeature(cylinder({ height: -5 }))?.code).toBe('too-small');
  });

  it('lets a cone come to a point, but not with both ends zero', () => {
    expect(validateFeature(cone({ bottomDiameter: 0, topDiameter: 20 }))).toBeNull();
    expect(validateFeature(cone({ bottomDiameter: 0, topDiameter: 0 }))?.code).toBe('too-small');
  });

  it('rejects a position that is not a number or very far away', () => {
    expect(validateFeature(box({ position: { x: NaN, y: 0, z: 0 } }))?.code).toBe('not-a-number');
    expect(validateFeature(box({ position: { x: 1e6, y: 0, z: 0 } }))?.code).toBe('too-far');
  });

  it('rejects garbage from a damaged file without throwing', () => {
    const junk = [null, 42, 'box', {}, { id: 'a', kind: 'teapot' }, { id: 'b', kind: 'box' }];
    for (const j of junk) {
      const err = validateFeature(j);
      expect(err).not.toBeNull();
      expect(err?.message.length).toBeGreaterThan(0);
    }
    expect(validateFeature({ ...box(), mode: 'maybe' })?.code).toBe('bad-shape');
  });

  it('reports each broken feature in a tree, and duplicate ids', () => {
    const good = box();
    const bad = sphere({ diameter: 0 });
    const tree: FeatureTree = { version: 1, features: [good, bad, { ...good }] };
    const errors = validateTree(tree);
    expect(errors.map((e) => e.code)).toEqual(['too-small', 'bad-shape']);
    expect(errors[0]?.featureId).toBe(bad.id);
  });

  it('rejects a tree that is not a tree', () => {
    expect(validateTree(null as unknown as FeatureTree)[0]?.code).toBe('bad-tree');
    expect(validateTree({ version: 99, features: [] } as unknown as FeatureTree)[0]?.code).toBe(
      'bad-tree',
    );
  });
});
