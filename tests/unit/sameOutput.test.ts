// @vitest-environment node
// Nothing that already exists may build differently. The reference file
// tests/fixtures/reference/m8-outputs.json was written with the m8-done code (before any
// Polish 1 change): for each model the volume and the SHA-256 of its STL and 3MF bytes.
// Every later change must give exactly the same. (Regenerate only on purpose, by
// copying the printed `got` object from a run of this test on the m8-done code.)
import { beforeAll, expect, test } from 'vitest';
import { buildTree } from '../../src/engine/core';
import { exportTree } from '../../src/engine/printCore';
import {
  box,
  cone,
  cylinder,
  outline,
  sphere,
  text,
  type FeatureTree,
} from '../../src/model/featureTree';
import { pencilCup } from '../../src/model/samples';
import { projectFromFile } from '../../src/project/project';
import { startEngineForTests } from '../helpers/engineSetup';
import { blockWithHole } from '../helpers/teen';

const REF = (
  import.meta.glob('../fixtures/reference/m8-outputs.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>
)['../fixtures/reference/m8-outputs.json']!;
const OLD = import.meta.glob('../fixtures/old-files/*.cadabra', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const BED = { x: 256, y: 256, z: 256 };

beforeAll(startEngineForTests, 60_000);

function models(): Record<string, FeatureTree> {
  const out: Record<string, FeatureTree> = {};
  out['pencil-cup'] = pencilCup();
  out['shapes'] = {
    version: 1,
    features: [
      box({ size: { x: 40, y: 30, z: 20 }, color: 'orange' }),
      cylinder({ diameter: 30, height: 40, position: { x: 60, y: 0, z: 0 } }),
      sphere({ diameter: 25, position: { x: 0, y: 60, z: 0 } }),
      cone({ bottomDiameter: 30, topDiameter: 10, height: 30, position: { x: 60, y: 60, z: 0 } }),
      cylinder({ diameter: 10, height: 50, mode: 'hole', position: { x: 60, y: 0, z: -5 } }),
    ],
  };
  out['word'] = { version: 1, features: [text({ text: 'Cadabra', size: 25.4, thickness: 6.35 })] };
  out['drawn'] = {
    version: 1,
    features: [
      outline({
        height: 12.7,
        shape: {
          type: 'path',
          start: [-20, -10],
          segs: [
            { t: 'line', to: [20, -10] },
            { t: 'curve', to: [20, 10], via: [30, 0] },
            { t: 'line', to: [-20, 10] },
            { t: 'line', to: [-20, -10] },
          ],
        },
      }),
      outline({
        position: { x: 60, y: 0, z: 0 },
        height: 8,
        shape: { type: 'circle', radius: 12 },
      }),
    ],
  };
  out['teen-block-with-hole'] = blockWithHole();
  for (const t of ['m3', 'm4', 'm5', 'm6', 'm7', 'm8']) {
    const r = projectFromFile(OLD[`../fixtures/old-files/${t}.cadabra`]!);
    if (r.ok) out[`old-file-${t}`] = r.project.tree;
  }
  return out;
}

async function sha(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function measure(t: FeatureTree) {
  const b = buildTree(t);
  if (!b.ok) throw new Error(JSON.stringify(b.errors));
  const stl = exportTree(t, BED, 'stl', 'Reference');
  const mf = exportTree(t, BED, '3mf', 'Reference');
  if (!stl.ok || !mf.ok) throw new Error('export failed');
  return { volume: b.model.volume, stl: await sha(stl.bytes), threeMf: await sha(mf.bytes) };
}

test('existing models give the same volume, STL bytes and 3MF bytes as on m8-done', async () => {
  const got: Record<string, Awaited<ReturnType<typeof measure>>> = {};
  for (const [name, t] of Object.entries(models())) got[name] = await measure(t);
  if (!REF) console.log(JSON.stringify(got, null, 1));
  const ref = JSON.parse(REF) as typeof got;
  expect(Object.keys(got).sort()).toEqual(Object.keys(ref).sort());
  for (const name of Object.keys(ref)) {
    expect(got[name]!.volume, `${name} volume`).toBe(ref[name]!.volume);
    expect(got[name]!.stl, `${name} STL`).toBe(ref[name]!.stl);
    expect(got[name]!.threeMf, `${name} 3MF`).toBe(ref[name]!.threeMf);
  }
}, 60_000);
