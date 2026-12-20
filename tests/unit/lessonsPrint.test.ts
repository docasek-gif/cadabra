// @vitest-environment node
// Every finished lesson model builds in the real kernel and passes the printability check.
import opencascade from 'replicad-opencascadejs';
import { setOC } from 'replicad';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildTree } from '../../src/engine/core';
import { analyzeTree } from '../../src/engine/printCore';
import { LESSONS } from '../../src/lessons/lessons';
import { presetById } from '../../src/print/presets';
import { checkPrintable } from '../../src/print/rules';
import { FINISH } from '../helpers/lessonKid';

const P1S = presetById('bambu-p1s');

beforeAll(async () => {
  setOC(await opencascade());
}, 60_000);

describe('finished lessons are printable', () => {
  for (const [i, lesson] of LESSONS.entries()) {
    it(`${lesson.title} builds and prints cleanly`, () => {
      const tree = FINISH[i]!('in').tree;
      const built = buildTree(tree);
      if (!built.ok) throw new Error(JSON.stringify(built.errors));
      expect(built.model.volume).toBeGreaterThan(1000);
      const r = analyzeTree(tree, P1S.volume);
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      expect(checkPrintable(r.analysis, P1S)).toEqual([]);
    }, 60_000);
  }
});
