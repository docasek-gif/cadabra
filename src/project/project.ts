// A project: one build, with its name, its shapes and its undo history.
// Everything here is plain data, so it can be saved, journaled and exported as JSON.
//
// Anything read back (from the device or from a file) goes through readProject(),
// which never trusts the data: a damaged project is refused or repaired, never
// allowed to crash the app.
import { APP_VERSION } from '../log/errorLog';
import { emptyTree, newId, type FeatureTree } from '../model/featureTree';
import { repairTree } from '../model/repair';
import { validateTree } from '../model/validate';
import { MAX_UNDO } from './history';
import { readGuide, readTeacher, teacherGuide, teacherOf } from '../lessons/guideData';
import type { Guide } from '../lessons/types';

export const PROJECT_FORMAT = 1;
export const DEFAULT_NAME = 'My build';
export const MAX_NAME_LENGTH = 40;

export interface Project {
  format: typeof PROJECT_FORMAT;
  id: string;
  name: string;
  /** Milliseconds since 1970, like Date.now(). */
  createdAt: number;
  updatedAt: number;
  /** Goes up by one on every change. The higher copy is the newer one. */
  rev: number;
  tree: FeatureTree;
  /** Undo steps, oldest first. */
  past: FeatureTree[];
  /** Redo steps, next first. */
  future: FeatureTree[];
  /** Where the build is in a lesson or a teacher's instructions. Missing = free building. */
  guide?: Guide;
}

/** The short version shown in a list of builds. */
export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  shapeCount: number;
}

export function summarize(p: Project): ProjectSummary {
  const teenFeatures = (p.tree.teen ?? []).filter((x) => x.kind !== 'sketch').length;
  return {
    id: p.id,
    name: p.name,
    updatedAt: p.updatedAt,
    shapeCount: p.tree.features.length + teenFeatures,
  };
}

export function newProject(
  opts: { name?: string; tree?: FeatureTree; now?: number; guide?: Guide } = {},
): Project {
  const now = opts.now ?? Date.now();
  return {
    format: PROJECT_FORMAT,
    id: newId(),
    name: cleanName(opts.name),
    createdAt: now,
    updatedAt: now,
    rev: 0,
    tree: opts.tree ? structuredClone(opts.tree) : emptyTree(),
    past: [],
    future: [],
    ...(opts.guide ? { guide: opts.guide } : {}),
  };
}

export function cleanName(name: unknown): string {
  if (typeof name !== 'string') return DEFAULT_NAME;
  // No line breaks or control characters; nothing silly long.
  // eslint-disable-next-line no-control-regex
  const controls = /[\u0000-\u001f\u007f]+/g;
  const clean = name.replace(controls, ' ').trim().replace(/\s+/g, ' ');
  return clean.slice(0, MAX_NAME_LENGTH).trim() || DEFAULT_NAME;
}

export type ReadFailure = 'not-a-project' | 'too-new' | 'damaged';

/**
 * `notice` is a friendly sentence for the child when something in the file had to be left out
 * (for example a teacher's instructions that were damaged). The build itself still opens.
 */
export type ReadResult =
  { ok: true; project: Project; notice?: string } | { ok: false; reason: ReadFailure };

export const INSTRUCTIONS_DAMAGED =
  "The steps in this file couldn't be read, so you get the build without them.";
export const INSTRUCTIONS_PARTLY =
  "Some of the steps in this file couldn't be read, so they were left out.";

/** Child-safe messages for each way a project can fail to open. */
export const READ_MESSAGES: Record<ReadFailure, string> = {
  'not-a-project': "This isn't a Cadabra file.",
  'too-new': 'This file is from a newer Cadabra. Ask a grown-up to update the app.',
  damaged: "This file is damaged and can't be opened.",
};

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e14;

/**
 * A tree is usable when every shape in it is a real shape. A shape with a bad
 * size is kept: the engine explains the problem and the child can fix or undo it.
 */
function usableTree(t: unknown): t is FeatureTree {
  return validateTree(t as FeatureTree).every(
    (e) => e.code !== 'bad-tree' && e.code !== 'bad-shape',
  );
}

function treeList(v: unknown, keepNewest: boolean): FeatureTree[] {
  if (!Array.isArray(v)) return [];
  const good = v.filter(usableTree).map((t) => repairTree(structuredClone(t)));
  return keepNewest ? good.slice(-MAX_UNDO) : good.slice(0, MAX_UNDO);
}

/**
 * Read a project from untrusted data. `keepId` is for the device's own saved
 * projects; a file being opened always becomes a new project with a new id.
 */
export function readProject(
  raw: unknown,
  opts: { keepId?: boolean; now?: number } = {},
): ReadResult {
  if (!isRecord(raw)) return { ok: false, reason: 'not-a-project' };
  const format = raw.format;
  if (typeof format !== 'number' || !Number.isInteger(format) || format < 1) {
    return { ok: false, reason: 'not-a-project' };
  }
  if (format > PROJECT_FORMAT) return { ok: false, reason: 'too-new' };

  // If the newest version is damaged, fall back to the newest good undo step:
  // the last good version is always kept.
  let past = treeList(raw.past, true);
  let future = treeList(raw.future, false);
  let tree: FeatureTree;
  if (usableTree(raw.tree)) {
    tree = repairTree(structuredClone(raw.tree));
  } else {
    const prev = past.at(-1);
    if (!prev) return { ok: false, reason: 'damaged' };
    tree = prev;
    past = past.slice(0, -1);
    future = [];
  }

  const now = opts.now ?? Date.now();
  const id = opts.keepId && typeof raw.id === 'string' && raw.id ? raw.id : newId();
  const createdAt = isTime(raw.createdAt) ? raw.createdAt : now;
  const updatedAt = isTime(raw.updatedAt) ? raw.updatedAt : createdAt;
  const rev =
    typeof raw.rev === 'number' && Number.isSafeInteger(raw.rev) && raw.rev >= 0 ? raw.rev : 0;
  const guide = readGuide(raw.guide, usableTree);

  return {
    ok: true,
    project: {
      format: PROJECT_FORMAT,
      id,
      name: cleanName(raw.name),
      createdAt,
      updatedAt,
      rev,
      tree,
      past,
      future,
      ...(guide ? { guide } : {}),
    },
  };
}

// --- Project files ----------------------------------------------------------

/** Files bigger than this are refused before reading (a real project is far smaller). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const FILE_EXTENSION = '.cadabra';

/** The JSON text of a project file. The device-only id is left out. */
export function projectToFile(p: Project): string {
  const file = {
    app: 'Cadabra',
    format: p.format,
    savedWith: APP_VERSION,
    name: p.name,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    rev: p.rev,
    tree: p.tree,
    past: p.past,
    future: p.future,
    // Older versions of the app don't know this field and simply ignore it.
    ...(teacherOf(p.guide) ? { teacher: teacherOf(p.guide) } : {}),
  };
  return JSON.stringify(file, null, 1);
}

export function projectFromFile(text: string, now?: number): ReadResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not-a-project' };
  }
  if (!isRecord(raw) || raw.app !== 'Cadabra') return { ok: false, reason: 'not-a-project' };
  // A file never brings its own progress: only teacher instructions, handled below.
  const r = readProject({ ...raw, guide: undefined }, { keepId: false, now });
  if (!r.ok || raw.teacher === undefined) return r;
  // Teacher instructions: a file always starts at the first step, whatever it carried.
  const t = readTeacher(raw.teacher);
  if (!t.ok) return { ...r, notice: INSTRUCTIONS_DAMAGED };
  return {
    ok: true,
    project: { ...r.project, guide: teacherGuide(t.teacher, r.project.tree) },
    ...(t.dropped > 0 ? { notice: INSTRUCTIONS_PARTLY } : {}),
  };
}

/** A safe file name: letters, numbers, spaces and dashes. */
export function fileNameFor(p: Project): string {
  const base = p.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'build';
  return `${base}${FILE_EXTENSION}`;
}
