// The screen's side of the engine. It starts the background worker, sends it
// the newest feature tree, and keeps the last good model on screen whatever
// happens. Rules:
// - Only the newest tree matters. Taps that arrive mid-build are merged into one rebuild.
// - A build that crashes or hangs the worker: throw the worker away, start a fresh
//   one, report that build as failed, keep the last good model. Never stuck.
// - The engine can't start at all: status 'error' ("Something went wrong") until retry().
import { recordError } from '../log/errorLog';
import { track } from '../log/breadcrumbs';
import type { FeatureTree } from '../model/featureTree';
import type { Tried } from '../model/fixIts';
import { MESSAGES, type FeatureError } from '../model/validate';
import { applyResult, initialState, type EngineState } from './lastGood';
import type { BedVolume } from '../print/mesh';
import type { TopoResult } from './core';
import type { AnalyzeResult, ExportFormat, ExportResult } from './printCore';
import type { FromWorker, ToWorker } from './protocol';

export type EngineStatus = 'loading' | 'ready' | 'building' | 'error';

export interface EngineSnapshot extends EngineState {
  status: EngineStatus;
  /** How long the engine took to start, in ms. */
  initMs: number | null;
  /** How long the last good build took inside the worker, in ms. */
  lastBuildMs: number | null;
  /** The worker's kernel memory, in bytes. */
  heapBytes: number | null;
}

/** The parts of a Worker the client uses, so tests can pass a fake one. */
export interface WorkerLike {
  postMessage(msg: ToWorker): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
}

export interface EngineClientOptions {
  createWorker?: () => WorkerLike;
  /** The first start downloads the engine, which can be slow on school Wi-Fi. */
  initTimeoutMs?: number;
  buildTimeoutMs?: number;
  /** Printing jobs (check, export) give up after this long. */
  auxTimeoutMs?: number;
  /** A fix-it hint isn't worth waiting for longer than this. */
  tryTimeoutMs?: number;
  log?: (reason: unknown) => void;
  /** Kid mode: teen steps that can't be built are left out instead of stopping the build. */
  skipBroken?: boolean;
}

export function createEngineWorker(): WorkerLike {
  return new Worker(new URL('./engine.worker.ts', import.meta.url), {
    type: 'module',
    name: 'cadabra-engine',
  });
}

const defaultLog = (reason: unknown) => void recordError('engine', reason);

/** A printing job (check or export) waiting for, or running in, the worker. */
interface AuxJob {
  msg: ToWorker;
  sent: boolean;
  resolve: (r: never) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class EngineClient {
  private readonly createWorker: () => WorkerLike;
  private readonly initTimeoutMs: number;
  private readonly buildTimeoutMs: number;
  private readonly auxTimeoutMs: number;
  private readonly tryTimeoutMs: number;
  private readonly log: (reason: unknown) => void;
  private readonly skip: { skipBroken?: true };

  private worker: WorkerLike | null = null;
  private snap: EngineSnapshot;
  private listeners = new Set<(s: EngineSnapshot) => void>();
  private nextId = 1;
  private inFlight: { id: number; tree: FeatureTree } | null = null;
  private pending: FeatureTree | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private aux = new Map<number, AuxJob>();

  constructor(opts: EngineClientOptions = {}) {
    this.createWorker = opts.createWorker ?? createEngineWorker;
    this.initTimeoutMs = opts.initTimeoutMs ?? 120_000;
    this.buildTimeoutMs = opts.buildTimeoutMs ?? 30_000;
    this.auxTimeoutMs = opts.auxTimeoutMs ?? 60_000;
    this.tryTimeoutMs = opts.tryTimeoutMs ?? 12_000;
    this.log = opts.log ?? defaultLog;
    this.skip = opts.skipBroken ? { skipBroken: true } : {};
    this.snap = {
      ...initialState(),
      status: 'loading',
      initMs: null,
      lastBuildMs: null,
      heapBytes: null,
    };
    this.start();
  }

  get snapshot(): EngineSnapshot {
    return this.snap;
  }

  subscribe(listener: (s: EngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Ask for a rebuild. If one is running, this tree is built right after it. */
  build(tree: FeatureTree): void {
    this.pending = tree;
    this.pump();
  }

  /**
   * Measure a build for the printability check. Runs in the worker, after any build in
   * progress. Rejects (never hangs) if the engine fails; the screen keeps working.
   */
  check(tree: FeatureTree, bed: BedVolume): Promise<AnalyzeResult> {
    return this.request<AnalyzeResult>((id) => ({
      type: 'check',
      id,
      tree,
      bed,
      ...this.skip,
    })).then((r) => this.logFailure(r));
  }

  /** Make the bytes of an STL, 3MF or STEP file. Rejects if the engine fails. */
  exportFile(
    tree: FeatureTree,
    bed: BedVolume,
    format: ExportFormat,
    title: string,
  ): Promise<ExportResult> {
    return this.request<ExportResult>((id) => ({
      type: 'export',
      id,
      tree,
      bed,
      format,
      title,
      ...this.skip,
    })).then((r) => this.logFailure(r));
  }

  /** The part's edges and faces, to pick from. Rejects if the engine fails. */
  topo(tree: FeatureTree): Promise<TopoResult> {
    return this.request<TopoResult>((id) => ({ type: 'topo', id, tree })).then((r) =>
      this.logFailure(r),
    );
  }

  /** Does this build? For fix-it hints; failures are expected, so nothing is logged. Rejects
   * if the engine fails or takes too long. */
  tryBuild(tree: FeatureTree): Promise<Tried> {
    return this.request<Tried>((id) => ({ type: 'try', id, tree }));
  }

  /** "Try again" after the engine failed to start. */
  retry(): void {
    if (this.snap.status !== 'error') return;
    track('engine: try again');
    this.start();
  }

  dispose(): void {
    this.rejectAux(new Error('engine closed'), false);
    this.stopWorker();
    this.listeners.clear();
  }

  // ---------------------------------------------------------------------------

  /** Kernel failures in a printing job go to the local log, like failed builds. */
  private logFailure<T extends { ok: boolean }>(r: T): T {
    const errors = (r as unknown as { errors?: FeatureError[] }).errors ?? [];
    for (const err of r.ok ? [] : errors) {
      if (err.code === 'kernel-failed') this.log(new Error(`kernel failed: ${err.detail}`));
    }
    return r;
  }

  private request<T>(make: (id: number) => ToWorker): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      this.aux.set(id, {
        msg: make(id),
        sent: false,
        resolve: resolve as (r: never) => void,
        reject,
        timer: null,
      });
      this.flushAux();
    });
  }

  /** Send waiting printing jobs once the engine is up. */
  private flushAux() {
    const w = this.worker;
    if (!w || (this.snap.status !== 'ready' && this.snap.status !== 'building')) return;
    for (const [id, job] of this.aux) {
      if (job.sent) continue;
      job.sent = true;
      try {
        w.postMessage(job.msg);
      } catch (e) {
        this.aux.delete(id);
        job.reject(e instanceof Error ? e : new Error(String(e)));
        continue;
      }
      const limit = job.msg.type === 'try' ? this.tryTimeoutMs : this.auxTimeoutMs;
      job.timer = setTimeout(
        () => this.onAuxTimeout(w, `${job.msg.type} took longer than ${limit} ms`),
        limit,
      );
    }
  }

  /** Fail printing jobs. `onlySent`: keep the ones that are still waiting to be sent. */
  private rejectAux(reason: Error, onlySent: boolean) {
    for (const [id, job] of [...this.aux]) {
      if (onlySent && !job.sent) continue;
      if (job.timer !== null) clearTimeout(job.timer);
      this.aux.delete(id);
      job.reject(reason);
    }
  }

  private finishAux(id: number, result: unknown): boolean {
    const job = this.aux.get(id);
    if (!job) return false;
    if (job.timer !== null) clearTimeout(job.timer);
    this.aux.delete(id);
    job.resolve(result as never);
    return true;
  }

  private onAuxTimeout(w: WorkerLike, detail: string) {
    if (w !== this.worker) return;
    this.onCrash(w, detail);
  }

  private set(patch: Partial<EngineSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l(this.snap);
  }

  private clearTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private stopWorker() {
    this.clearTimer();
    const w = this.worker;
    this.worker = null;
    if (w) {
      w.onmessage = null;
      w.onerror = null;
      w.onmessageerror = null;
      w.terminate();
    }
  }

  private start() {
    this.stopWorker();
    this.set({ status: 'loading' });
    let w: WorkerLike;
    try {
      w = this.createWorker();
    } catch (e) {
      this.startFailed(e);
      return;
    }
    this.worker = w;
    w.onmessage = (e) => this.onMessage(w, e.data);
    w.onerror = (e) => {
      e.preventDefault?.(); // handled here, so it isn't logged twice
      this.onCrash(w, e.message || 'worker error');
    };
    w.onmessageerror = () => this.onCrash(w, 'message could not be read');
    this.timer = setTimeout(
      () => this.startFailed(new Error('engine took too long to start')),
      this.initTimeoutMs,
    );
  }

  private onMessage(w: WorkerLike, msg: FromWorker) {
    if (w !== this.worker) return; // a message from a worker we already threw away
    switch (msg.type) {
      case 'ready':
        this.clearTimer();
        this.set({ status: 'ready', initMs: msg.initMs, heapBytes: msg.heapBytes });
        this.pump();
        this.flushAux();
        return;
      case 'init-failed':
        this.startFailed(new Error(`engine failed to start: ${msg.detail}`));
        return;
      case 'checked':
      case 'exported':
      case 'topo':
      case 'try':
        this.finishAux(msg.id, msg.result);
        return;
      case 'built': {
        if (!this.inFlight || msg.id !== this.inFlight.id) return;
        this.clearTimer();
        const { tree } = this.inFlight;
        this.inFlight = null;
        for (const err of msg.result.ok ? [] : msg.result.errors) {
          // Bad sizes are normal while building; kernel failures are worth a log entry.
          if (err.code === 'kernel-failed') this.log(new Error(`kernel failed: ${err.detail}`));
        }
        const state = applyResult(this.snap, tree, msg.result);
        this.set({
          ...state,
          status: 'ready',
          heapBytes: msg.heapBytes,
          ...(msg.result.ok ? { lastBuildMs: msg.result.model.buildMs } : {}),
        });
        this.pump();
        return;
      }
    }
  }

  private pump() {
    const w = this.worker;
    if (!w || this.inFlight || !this.pending) return;
    if (this.snap.status !== 'ready') return;
    const tree = this.pending;
    this.pending = null;
    const id = this.nextId++;
    this.inFlight = { id, tree };
    this.set({ status: 'building' });
    try {
      w.postMessage({ type: 'build', id, tree, ...this.skip });
    } catch (e) {
      // e.g. the tree can't be copied: that tree fails, the engine carries on.
      this.inFlight = null;
      this.buildFailed(tree, e, false);
      return;
    }
    this.timer = setTimeout(
      () => this.onCrash(w, `build took longer than ${this.buildTimeoutMs} ms`),
      this.buildTimeoutMs,
    );
  }

  private onCrash(w: WorkerLike, detail: string) {
    if (w !== this.worker) return;
    const job = this.inFlight;
    this.inFlight = null;
    // Printing jobs that were running die with the worker; the screen just shows a message.
    const hadAux = [...this.aux.values()].some((j) => j.sent);
    // The worker takes its jobs in order. If it died while only trying out a fix, the build
    // waiting behind that did nothing wrong: it is built by the fresh worker.
    const trying = [...this.aux].some(
      ([id, j]) => j.sent && j.msg.type === 'try' && job !== null && id < job.id,
    );
    if (hadAux) {
      this.log(new Error(`engine crashed during a printing job: ${detail}`));
      this.rejectAux(new Error('engine crashed'), true);
    }
    if (job && trying) {
      this.pending ??= job.tree;
      this.start();
      return;
    }
    if (!job && hadAux) {
      this.start(); // a fresh worker; the model on screen is untouched
      return;
    }
    if (job)
      this.buildFailed(job.tree, new Error(`engine crashed while building: ${detail}`), true);
    else this.startFailed(new Error(`engine crashed: ${detail}`));
  }

  /** One tree broke the engine: report it, keep the last good model, carry on. */
  private buildFailed(tree: FeatureTree, reason: unknown, restart: boolean) {
    this.log(reason);
    const error: FeatureError = {
      featureId: '',
      code: 'kernel-failed',
      message: MESSAGES['kernel-failed'],
      detail: reason instanceof Error ? reason.message : String(reason),
    };
    this.set(applyResult(this.snap, tree, { ok: false, errors: [error] }));
    if (restart) {
      this.start(); // a fresh worker; anything pending builds once it's ready
    } else {
      this.set({ status: 'ready' });
      this.pump();
    }
  }

  private startFailed(reason: unknown) {
    this.stopWorker();
    this.rejectAux(new Error('engine could not start'), false);
    if (this.inFlight) {
      // Build it again after "Try again", unless something newer is waiting.
      this.pending ??= this.inFlight.tree;
      this.inFlight = null;
    }
    this.log(reason);
    this.set({ status: 'error' });
  }
}
