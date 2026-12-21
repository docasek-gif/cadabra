// Milestone 9: tapping edges and faces of the part on and off for a fillet, chamfer or shell.
// Pure: a feature in, the changed feature out. Picks that weren't tapped are left exactly as
// they were stored, so later features that refer to them keep finding them.
import {
  edgesOfFace,
  findEdges,
  findFaces,
  makeEdgeRef,
  makeFaceRef,
  wholeEdge,
  type Found,
  type PartTopo,
} from './partRefs';
import type { SourceSurface } from './partSources';
import { MAX_PICKS, type EditFeature } from './teenTypes';

export const CURVED_SHELL_NOTE = 'That face is curved. Pick a flat face to open.';
export const MANY_PICKS_NOTE = `That's the most one step can hold (${MAX_PICKS}). Use another step for the rest.`;

export type Tapped = { edge: number } | { face: number };
export type PickResult = { ok: true; draft: EditFeature } | { ok: false; note: string };

/** Where each pick is in the part now. */
export function foundPicks(f: EditFeature, topo: PartTopo, src: SourceSurface[]): Found[] {
  return f.kind === 'shell' ? findFaces(f.faces, topo, src) : findEdges(f.edges, topo, src);
}

export const pickCount = (f: EditFeature): number =>
  f.kind === 'shell' ? f.faces.length : f.edges.length;

/** Keep only the picks for which `keep` says so (by their place in the list). */
export function keepPicks(f: EditFeature, keep: (i: number) => boolean): EditFeature {
  return f.kind === 'shell'
    ? { ...f, faces: f.faces.filter((_, i) => keep(i)) }
    : { ...f, edges: f.edges.filter((_, i) => keep(i)) };
}

/** Tap an edge or a face: on if it wasn't picked, off if it was. A face tapped for a fillet or
 * chamfer means all its edges. */
export function togglePick(
  f: EditFeature,
  tap: Tapped,
  topo: PartTopo,
  src: SourceSurface[],
): PickResult {
  if (f.kind === 'shell' && 'edge' in tap) return { ok: true, draft: f };
  const want = 'edge' in tap ? wholeEdge(topo, tap.edge) : shellOrEdges(f, tap.face, topo);
  const found = foundPicks(f, topo, src);
  const covered = new Set(found.flatMap((r) => (r.ok ? r.at : [])));
  if (want.length > 0 && want.every((i) => covered.has(i))) {
    return {
      ok: true,
      draft: keepPicks(f, (i) => {
        const r = found[i]!;
        return !(r.ok && r.at.some((x) => want.includes(x)));
      }),
    };
  }
  const missing = want.filter((i) => !covered.has(i));
  let draft = f;
  if (draft.kind === 'shell') {
    const ref = missing[0] === undefined ? null : makeFaceRef(topo, missing[0], src);
    if (!ref) return { ok: false, note: CURVED_SHELL_NOTE };
    draft = { ...draft, faces: [...draft.faces, ref] };
  } else {
    const edges = [...draft.edges];
    const done = new Set<number>();
    for (const i of missing) {
      if (done.has(i)) continue;
      wholeEdge(topo, i).forEach((j) => done.add(j));
      edges.push(makeEdgeRef(topo, i, src));
    }
    draft = { ...draft, edges };
  }
  return pickCount(draft) > MAX_PICKS ? { ok: false, note: MANY_PICKS_NOTE } : { ok: true, draft };
}

const shellOrEdges = (f: EditFeature, face: number, topo: PartTopo): number[] =>
  f.kind === 'shell' ? [face] : edgesOfFace(topo, face);
