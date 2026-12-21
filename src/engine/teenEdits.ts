// Milestone 9: features that change the part itself: fillet (round edges), chamfer (cut edges
// at a slant) and shell (hollow it out). The picked edges and faces are found again in the
// part as it is at this step (partRefs.ts), the kernel does the work, and the result is
// checked (sound.ts). Anything that isn't right is an error with plain words; the part that
// came in is never touched.
import {
  FaceFinder,
  makeCompound,
  measureVolume,
  type Edge,
  type Face,
  type Shape3D,
} from 'replicad';
import { faceTriangles, findEdges, findFaces, type Found } from '../model/partRefs';
import { sameSurface } from '../model/partSources';
import type { TeenProblem } from '../model/teenBasics';
import type { ChamferItem, FilletItem, ShellItem } from '../model/teenTypes';
import type { PreparedEdit } from '../model/teenValidate';
import type { FeatureError } from '../model/validate';
import { wallsHold, whyUnsound } from './sound';
import { MESH_OPTIONS, readTopo, type KernelTopo } from './topo';

export type EditResult = { ok: true; shape: Shape3D } | { ok: false; error: FeatureError };

/** A problem with words for the teen (everything else thrown is a kernel failure). */
class Refused extends Error {
  readonly code: TeenProblem;
  readonly detail: string | undefined;
  constructor(code: TeenProblem, message: string, detail?: string) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

/** The numbers of everything that was picked, or a plain refusal when something is lost. */
function indexes(found: Found[], thing: 'edge' | 'face', uses: string): Set<number> {
  const out = new Set<number>();
  let lost = 0;
  let unsure = false;
  for (const f of found) {
    if (f.ok) f.at.forEach((i) => out.add(i));
    else {
      lost++;
      if (f.why === 'unsure') unsure = true;
    }
  }
  if (lost > 0) {
    const what =
      lost === 1 ? `${/^[aeiou]/.test(thing) ? 'an' : 'a'} ${thing}` : `${lost} ${thing}s`;
    const it = lost === 1 ? 'it' : 'them';
    throw new Refused(
      'teen-lost',
      unsure
        ? `an earlier step changed the part, and now it isn't clear which ${thing} was picked. Pick ${it} again.`
        : `${what} it ${uses} ${lost === 1 ? "isn't" : "aren't"} there any more, because an earlier step changed. Pick ${it} again.`,
      `${lost} of ${found.length} picks not found${unsure ? ' (unsure)' : ''}`,
    );
  }
  return out;
}

const TOO_BIG = {
  fillet:
    "the radius is too big for these edges. There isn't enough room to round them. Try a smaller one.",
  chamfer:
    "the size is too big for these edges. There isn't enough room to cut them. Try a smaller one.",
  shell: "walls this thick don't fit in the part. Try thinner walls.",
};
/** The kernel can't hollow out most parts that already have rounded edges at the opening. */
const SHELL_FIRST = ' Rounded edges can also get in the way: put the Shell before the Fillet.';

function dressEdges(part: Shape3D, k: KernelTopo, f: FilletItem | ChamferItem, at: Set<number>) {
  const picked = [...at].map((i) => k.edges[i]!);
  const isPicked = (e: Edge) => picked.some((p) => p.isSame(e));
  return f.kind === 'fillet'
    ? part.fillet((e) => (isPicked(e) ? f.r : null))
    : part.chamfer((e) => (isPicked(e) ? f.d : null));
}

function hollow(part: Shape3D, k: KernelTopo, f: ShellItem, at: Set<number>): Shape3D {
  const open = [...at].map((i) => k.faces[i]!);
  const isOpen = (x: Face) => open.some((o) => o.isSame(x));
  const shellOne = (s: Shape3D): Shape3D => {
    const finder = new FaceFinder().when(({ element }) => isOpen(element));
    try {
      return s.shell({ thickness: f.t, filter: finder });
    } finally {
      finder.delete();
    }
  };
  // The kernel hollows one solid at a time: separate pieces without an open face stay solid.
  const solids = part.solids;
  if (solids.length === 1) {
    solids[0]!.delete();
    return shellOne(part);
  }
  const done: Shape3D[] = [];
  try {
    for (const s of solids) {
      const faces = s.faces;
      const hit = faces.some(isOpen);
      faces.forEach((x) => x.delete());
      done.push(hit ? shellOne(s) : s.clone());
    }
    return makeCompound(done.splice(0)) as Shape3D; // it frees the pieces
  } finally {
    done.forEach((s) => s.delete());
    solids.forEach((s) => s.delete());
  }
}

/** Never throws. `part` stays the caller's; the new shape is the caller's too. */
export function applyEdit(
  part: Shape3D | null,
  p: PreparedEdit,
  describe: (e: unknown) => string,
): EditResult {
  const f = p.feature;
  const error = (code: TeenProblem, text: string, detail?: string): EditResult => ({
    ok: false,
    error: {
      featureId: f.id,
      code,
      message: `${f.name}: ${text}`,
      ...(detail ? { detail } : {}),
    },
  });
  if (!part || part.faces.length === 0)
    return error('teen-no-part', 'there is no part to change yet. Add an Extrude before it.');

  let k: KernelTopo | null = null;
  let next: Shape3D | null = null;
  try {
    k = readTopo(part);
    const at =
      f.kind === 'shell'
        ? indexes(findFaces(f.faces, k.topo, p.sources), 'face', 'opens')
        : indexes(
            findEdges(f.edges, k.topo, p.sources),
            'edge',
            f.kind === 'fillet' ? 'rounds' : 'cuts',
          );
    const before = measureVolume(part);
    const { faces, edges } = k.topo;
    const rounded = edges.some(
      (e) => e.smooth && sameSurface(faces[e.f[0]]!.surf, faces[e.f[1]]!.surf) !== 1,
    );
    const tooBig = TOO_BIG[f.kind] + (f.kind === 'shell' && rounded ? SHELL_FIRST : '');
    try {
      next = f.kind === 'shell' ? hollow(part, k, f, at) : dressEdges(part, k, f, at);
    } catch (e) {
      throw new Refused('teen-wont-fit', tooBig, describe(e));
    }
    const wrong =
      whyUnsound(next) ??
      (Math.abs(measureVolume(next) - before) <= 1e-6 * Math.max(1, before)
        ? 'nothing changed'
        : null);
    if (wrong) throw new Refused('teen-wont-fit', tooBig, wrong);
    if (f.kind === 'shell') {
      const topo = k.topo;
      const closed = topo.faces.flatMap((_, i) => (at.has(i) ? [] : [faceTriangles(topo, i)]));
      if (!wallsHold(next.mesh(MESH_OPTIONS), topo.mesh, closed, f.t))
        throw new Refused('teen-wont-fit', tooBig, 'the walls came out thinner than asked');
    }
    const shape = next;
    next = null;
    return { ok: true, shape };
  } catch (e) {
    if (e instanceof Refused) return error(e.code, e.message, e.detail);
    return error(
      'teen-kernel',
      "the CAD kernel couldn't build this. Try a different size.",
      describe(e),
    );
  } finally {
    next?.delete();
    k?.free();
  }
}
