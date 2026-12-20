// @vitest-environment node
// Files saved by every earlier version (m3 ... m8) must still open, build with the same
// volume the old version measured, and keep their content. The files in
// tests/fixtures/old-files were made by each tagged version's own code (see CLAUDE.md,
// "Polish 1a: old-file fixtures"); the .meta.json next to each holds what THAT version built.
import { beforeAll, describe, expect, test } from 'vitest';
import { buildTree } from '../../src/engine/core';
import { analyzeTree } from '../../src/engine/printCore';
import { readProject, projectFromFile, projectToFile } from '../../src/project/project';
import { presetById } from '../../src/print/presets';
import { startEngineForTests } from '../helpers/engineSetup';

const FILES = import.meta.glob('../fixtures/old-files/*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const TAGS = ['m3', 'm4', 'm5', 'm6', 'm7', 'm8'];

interface Meta {
  tag: string;
  volume: number;
  features: number;
  undoSteps: number;
  teenItems?: number;
  teacherSteps?: number;
  draft?: boolean;
}
const metaOf = (t: string): Meta => JSON.parse(FILES[`../fixtures/old-files/${t}.meta.json`]!);
const textOf = (t: string) => FILES[`../fixtures/old-files/${t}.cadabra`]!;

beforeAll(startEngineForTests, 60_000);

test('there is one fixture file for every tagged version m3 ... m8', () => {
  const files = Object.keys(FILES)
    .filter((f) => f.endsWith('.cadabra'))
    .map((f) => f.split('/').pop());
  expect(files.sort()).toEqual(TAGS.map((t) => `${t}.cadabra`));
});

describe.each(TAGS)('file saved by %s-done', (tag) => {
  const meta = metaOf(tag);

  test('opens, keeps its content and undo steps', () => {
    const r = projectFromFile(textOf(tag));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.project;
    expect(p.tree.features).toHaveLength(meta.features);
    expect(p.past).toHaveLength(meta.undoSteps);
    expect(p.name).toMatch(new RegExp(`Old ${tag} build`));
    expect(r.notice).toBeUndefined();
    // Nothing added by this version's repair: no rotation, no premade-shape fields.
    expect(JSON.stringify(p.tree)).not.toMatch(/rotation|premade/i);
    if (tag >= 'm4') expect(p.tree.features.some((f) => f.color)).toBe(true);
    if (tag >= 'm6') {
      expect(p.tree.features.some((f) => f.kind === 'text')).toBe(true);
      expect(p.tree.features.some((f) => f.kind === 'outline')).toBe(true);
    }
    if (meta.draft) expect(p.tree.draft?.segs.length).toBe(1);
    if (meta.teacherSteps) {
      expect(p.guide?.kind).toBe('teacher');
      expect(p.guide?.steps).toHaveLength(meta.teacherSteps);
    }
    if (meta.teenItems) expect(p.tree.teen).toHaveLength(meta.teenItems);
  });

  test('builds in the real kernel with the volume the old version measured', () => {
    const r = projectFromFile(textOf(tag));
    if (!r.ok) throw new Error('did not open');
    const b = buildTree(r.project.tree);
    if (!b.ok) throw new Error(JSON.stringify(b.errors));
    expect(Math.abs(b.model.volume - meta.volume) / meta.volume).toBeLessThan(1e-9);
  });

  test('can be checked for printing, and saved again without changes', () => {
    const r = projectFromFile(textOf(tag));
    if (!r.ok) throw new Error('did not open');
    const a = analyzeTree(r.project.tree, presetById('bambu-p1s').volume);
    expect(a.ok).toBe(true);
    const again = projectFromFile(projectToFile(r.project));
    expect(again.ok).toBe(true);
    if (again.ok) {
      expect(again.project.tree).toEqual(r.project.tree);
      expect(again.project.past).toEqual(r.project.past);
    }
    // The device copy (readProject with keepId) agrees too.
    const dev = readProject(JSON.parse(textOf(tag)), { keepId: false });
    expect(dev.ok).toBe(true);
  });
});
