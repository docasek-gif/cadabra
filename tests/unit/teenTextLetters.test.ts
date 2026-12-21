// @vitest-environment node
// Milestone 9c with the real CAD kernel: every character the font has, raised from a part (and
// the everyday ones cut into it): closed meshes, and exactly the volume the letter has.
import { beforeAll, expect, test } from 'vitest';
import { buildTree } from '../../src/engine/core';
import { text } from '../../src/model/featureTree';
import { FONT_CHARS } from '../../src/model/fontMetrics';
import { block } from '../helpers/copies';
import { startEngineForTests } from '../helpers/engineSetup';
import { edgeCheck, volume } from '../helpers/printFiles';
import { word } from '../helpers/text';

beforeAll(startEngineForTests, 60_000);

function problem(c: string, cut: boolean): string | null {
  const alone = buildTree({ version: 1, features: [text({ text: c, size: 10, thickness: 2 })] });
  const r = buildTree(word(block(40, 40, 8), c, [20, 20], { cut }));
  if (!alone.ok) return 'the letter itself';
  if (!r.ok) return `${r.errors[0]!.message} ${r.errors[0]!.detail ?? ''}`;
  const { mesh, volume: v } = r.model;
  const m = { vertices: Array.from(mesh.vertices), triangles: Array.from(mesh.triangles) };
  const e = edgeCheck(m, 1e-4);
  if (e.open > 0 || e.overused > 0) return `mesh: ${JSON.stringify(e)}`;
  const want = 12_800 + (cut ? -1 : 1) * alone.model.volume;
  if (Math.abs(v - want) > 0.05) return `volume ${v}, not ${want}`;
  if (Math.abs(volume(m) - v) > 1) return `the mesh's volume ${volume(m)}, not ${v}`;
  return null;
}

async function broken(chars: string[], cut: boolean): Promise<string[]> {
  const out: string[] = [];
  for (const c of chars) {
    const p = problem(c, cut);
    if (p) out.push(`${c}: ${p}`);
    await new Promise((r) => setTimeout(r, 0)); // lets the kernel's memory be freed
  }
  return out;
}

test('every character, raised', async () => {
  expect(await broken([...FONT_CHARS], false)).toEqual([]);
}, 240_000);

test('the characters on a keyboard, cut in', async () => {
  const keys = [...FONT_CHARS].filter((c) => c > ' ' && c <= '~');
  expect(keys.length).toBeGreaterThan(80);
  expect(await broken(keys, true)).toEqual([]);
}, 240_000);
