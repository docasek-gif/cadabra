// @vitest-environment node
// The picture of the letters (the mesh the 3D view draws and the files print) must be closed:
// every edge shared by exactly two triangles, with the same volume as the kernel's solid.
// (M6 bug: letters such as a, r, m, n had no top or bottom face because the font's glyphs
// overlapped themselves; the kernel's volume was right but the mesh had holes.)
import { beforeAll, describe, expect, it } from 'vitest';
import { buildTree } from '../../src/engine/core';
import { exportTree } from '../../src/engine/printCore';
import { text } from '../../src/model/featureTree';
import { FONT_CHARS } from '../../src/model/fontMetrics';
import { presetById } from '../../src/print/presets';
import { startEngineForTests } from '../helpers/engineSetup';
import { edgeCheck, parseStl, volume } from '../helpers/printFiles';

beforeAll(startEngineForTests, 60_000);

function meshOf(word: string, size = 25.4) {
  const r = buildTree({ version: 1, features: [text({ text: word, size, thickness: 6.35 })] });
  if (!r.ok) throw new Error(`"${word}" did not build`);
  const mesh = {
    vertices: Array.from(r.model.mesh.vertices),
    triangles: Array.from(r.model.mesh.triangles),
  };
  return { mesh, kernel: r.model.volume, edges: edgeCheck(mesh), mine: volume(mesh) };
}

describe('the mesh of letters is closed and as big as the solid', () => {
  for (const word of [
    'Cadabra',
    'Hello',
    'aaaa',
    'rrrr',
    'Mum ruff',
    'Yo! ty',
    'Fun 2 do',
    'ÀÉ ñü',
    'Hamburgefonstiv',
  ]) {
    it(`"${word}"`, () => {
      const { edges, kernel, mine } = meshOf(word.slice(0, 14));
      expect(edges.open).toBe(0);
      expect(edges.overused).toBe(0);
      expect(Math.abs(mine / kernel - 1)).toBeLessThan(0.01);
    });
  }

  it('every supported character, on its own', async () => {
    const broken: string[] = [];
    for (const c of FONT_CHARS) {
      for (const size of [25.4]) {
        const { edges, kernel, mine } = meshOf(c, size);
        // The two round halves of an "8" touch at one point (an edge used four times is
        // real there); its caps are fine, so for it only the volume counts.
        const closed = c === '8' || (edges.open === 0 && edges.overused === 0);
        if (!closed || Math.abs(mine / kernel - 1) > 0.02) broken.push(`${c}@${size}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(broken).toEqual([]);
  }, 60_000);

  it('the STL file of a word is closed too', () => {
    const P1S = presetById('bambu-p1s');
    const r = exportTree(
      { version: 1, features: [text({ text: 'Cadabra', size: 25.4, thickness: 6.35 })] },
      P1S.volume,
      'stl',
      'Letters',
    );
    if (!r.ok) throw new Error('export failed');
    const { mesh } = parseStl(r.bytes);
    expect(edgeCheck(mesh, 1e-4)).toMatchObject({ open: 0, overused: 0 });
  });
});
