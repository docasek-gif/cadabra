// The open build. Every change, undo and redo goes through here, and is:
// 1. added to the undo history,
// 2. written to the crash journal straight away (before the tap finishes),
// 3. saved to the project database (autosave; newest version wins, retried if it fails).
// The screen subscribes to it and sends the tree to the engine.
import { track } from '../log/breadcrumbs';
import { recordError } from '../log/errorLog';
import type { FeatureTree } from '../model/featureTree';
import { canRedo, canUndo, commit, redo, startHistory, undo, type UndoState } from './history';
import { readJournal, writeJournal } from './journal';
import { askToKeepData, getProject, putProject } from './projectDb';
import type { Guide } from '../lessons/types';
import { PROJECT_FORMAT, cleanName, newProject, readProject, type Project } from './project';

export type SaveStatus = 'saved' | 'saving' | 'failed';

export interface EditorSnapshot {
  project: Project;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: SaveStatus;
}

/** What the editor needs from the outside world; tests swap these. */
export interface EditorDeps {
  put: (p: Project) => Promise<void>;
  get: (id: string) => Promise<Project | null>;
  writeJournal: (p: Project) => boolean;
  readJournal: () => unknown;
  log: (reason: unknown) => void;
  now: () => number;
  /** How long to wait before trying a failed save again. */
  retryMs: number;
}

export const defaultDeps: EditorDeps = {
  put: putProject,
  get: getProject,
  writeJournal,
  readJournal,
  log: (reason) => void recordError('error', reason),
  now: () => Date.now(),
  retryMs: 3000,
};

type Meta = Omit<Project, 'tree' | 'past' | 'future'>;

export type OpenResult =
  | { ok: true; editor: ProjectEditor; recovered: boolean }
  | { ok: false; reason: 'missing' | 'damaged' };

export class ProjectEditor {
  private meta: Meta;
  private h: UndoState;
  private status: SaveStatus = 'saved';
  private snap: EditorSnapshot;
  private listeners = new Set<(s: EditorSnapshot) => void>();
  private dirty = false;
  private saving: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private failing = false;
  private closed = false;

  private constructor(
    p: Project,
    private readonly deps: EditorDeps,
  ) {
    const { tree, past, future, ...meta } = p;
    this.meta = meta;
    this.h = startHistory(tree, past, future);
    this.snap = this.makeSnapshot();
  }

  // --- Opening -----------------------------------------------------------------

  /** A brand-new build, saved right away. */
  static create(
    opts: { name?: string; tree?: FeatureTree; guide?: Guide } = {},
    deps = defaultDeps,
  ): ProjectEditor {
    const e = new ProjectEditor(newProject({ ...opts, now: deps.now() }), deps);
    e.persistNow();
    return e;
  }

  /** A build read from a file (already checked by projectFromFile). Saved right away. */
  static adopt(p: Project, deps = defaultDeps): ProjectEditor {
    const e = new ProjectEditor(structuredClone(p), deps);
    e.persistNow();
    return e;
  }

  /**
   * Open a saved build. If the crash journal holds a newer copy of it (the app
   * closed before the last save finished), that copy wins and is saved.
   */
  static async open(id: string, deps = defaultDeps): Promise<OpenResult> {
    let saved: Project | null = null;
    let damaged = false;
    try {
      saved = await deps.get(id);
    } catch (e) {
      damaged = true;
      deps.log(e);
    }

    const j = readProject(deps.readJournal(), { keepId: true });
    const journal = j.ok && j.project.id === id ? j.project : null;

    if (journal && (!saved || journal.rev > saved.rev)) {
      track(`recovered build from journal (rev ${journal.rev} > ${saved?.rev ?? 'none'})`);
      const e = new ProjectEditor(journal, deps);
      e.persistNow();
      return { ok: true, editor: e, recovered: true };
    }
    if (saved) return { ok: true, editor: new ProjectEditor(saved, deps), recovered: false };
    return { ok: false, reason: damaged ? 'damaged' : 'missing' };
  }

  // --- Reading -----------------------------------------------------------------

  get snapshot(): EditorSnapshot {
    return this.snap;
  }

  get project(): Project {
    return this.snap.project;
  }

  get tree(): FeatureTree {
    return this.h.present;
  }

  subscribe(listener: (s: EditorSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // --- Changing ----------------------------------------------------------------

  /** Make a change. Changes with the same `mergeKey` in a row are one undo step. */
  change(tree: FeatureTree, mergeKey?: string): void {
    this.apply(commit(this.h, tree, mergeKey));
  }

  undo(): void {
    if (!canUndo(this.h)) return;
    track('undo');
    this.apply(undo(this.h));
  }

  redo(): void {
    if (!canRedo(this.h)) return;
    track('redo');
    this.apply(redo(this.h));
  }

  /** Where the build is in a lesson. Saved like any change, but it is not an undo step. */
  setGuide(guide: Guide): void {
    if (this.closed) return;
    this.meta = { ...this.meta, guide };
    this.touched();
  }

  rename(name: string): void {
    const clean = cleanName(name);
    if (clean === this.meta.name) return;
    this.meta = { ...this.meta, name: clean };
    this.touched();
  }

  // --- Saving ------------------------------------------------------------------

  /** Wait until everything so far is in the database (or saving failed). */
  async flush(): Promise<void> {
    while (this.saving) await this.saving;
  }

  /** Stop: save what's left, then stop listening and retrying. */
  async close(): Promise<void> {
    await this.flush();
    this.closed = true;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.listeners.clear();
  }

  // ---------------------------------------------------------------------------

  private apply(next: UndoState) {
    if (this.closed || next === this.h) return;
    this.h = next;
    this.touched();
  }

  private touched() {
    this.meta = { ...this.meta, rev: this.meta.rev + 1, updatedAt: this.deps.now() };
    this.persistNow();
  }

  /** Journal now (synchronous), then save to the database. */
  private persistNow() {
    this.snap = this.makeSnapshot();
    this.deps.writeJournal(this.snap.project);
    this.dirty = true;
    this.saving ??= this.saveLoop();
    this.emit();
  }

  private async saveLoop(): Promise<void> {
    this.setStatus('saving');
    try {
      while (this.dirty) {
        this.dirty = false;
        await this.deps.put(this.snap.project);
      }
      this.failing = false;
      this.setStatus('saved');
      askToKeepData();
    } catch (e) {
      this.dirty = true;
      // Log the first failure of a streak, not every retry.
      if (!this.failing) this.deps.log(e);
      this.failing = true;
      this.setStatus('failed');
      this.scheduleRetry();
    } finally {
      this.saving = null;
    }
  }

  private scheduleRetry() {
    if (this.closed || this.retryTimer !== null) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.dirty && !this.saving && !this.closed) this.saving = this.saveLoop();
    }, this.deps.retryMs);
  }

  private setStatus(s: SaveStatus) {
    if (s === this.status) return;
    this.status = s;
    this.snap = { ...this.snap, saveStatus: s };
    this.emit();
  }

  private makeSnapshot(): EditorSnapshot {
    const project: Project = {
      ...this.meta,
      format: PROJECT_FORMAT,
      tree: this.h.present,
      past: this.h.past,
      future: this.h.future,
    };
    return {
      project,
      canUndo: canUndo(this.h),
      canRedo: canRedo(this.h),
      saveStatus: this.status,
    };
  }

  private emit() {
    for (const l of this.listeners) l(this.snap);
  }
}
