// The screen-side engine client, tested with a pretend worker (no WASM needed).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuildResult, BuiltModel } from '../../src/engine/core';
import { EngineClient, type WorkerLike } from '../../src/engine/client';
import type { FromWorker, ToWorker } from '../../src/engine/protocol';
import { box, type FeatureTree } from '../../src/model/featureTree';

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  terminated = false;
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  onmessageerror: WorkerLike['onmessageerror'] = null;
  postMessage(msg: ToWorker) {
    this.sent.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
  reply(msg: FromWorker) {
    this.onmessage?.({ data: msg } as MessageEvent<FromWorker>);
  }
  ready() {
    this.reply({ type: 'ready', initMs: 5, heapBytes: 1000 });
  }
  crash(message = 'boom') {
    this.onerror?.({ message, preventDefault() {} } as ErrorEvent);
  }
  get lastBuild() {
    const m = this.sent.at(-1);
    if (!m) throw new Error('nothing sent');
    return m;
  }
  finish(result: BuildResult) {
    this.reply({ type: 'built', id: this.lastBuild.id, result, heapBytes: 2000 });
  }
}

const model = (volume: number): BuiltModel => ({
  mesh: {
    vertices: new Float32Array(),
    normals: new Float32Array(),
    triangles: new Uint32Array(),
    edges: new Float32Array(),
  },
  volume,
  bounds: null,
  buildMs: 7,
});
const ok = (volume: number): BuildResult => ({ ok: true, model: model(volume) });
const tree = (): FeatureTree => ({ version: 1, features: [box()] });

let workers: FakeWorker[];
let logs: unknown[];
let client: EngineClient;
const current = () => workers.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  workers = [];
  logs = [];
  client = new EngineClient({
    createWorker: () => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
    initTimeoutMs: 1000,
    buildTimeoutMs: 500,
    log: (r) => logs.push(r),
  });
});

afterEach(() => {
  client.dispose();
  vi.useRealTimers();
});

describe('engine client', () => {
  it('says "loading" until the engine is ready, then builds', () => {
    expect(client.snapshot.status).toBe('loading');
    client.build(tree());
    expect(current().sent).toHaveLength(0); // waits for ready
    current().ready();
    expect(client.snapshot.status).toBe('building');
    current().finish(ok(42));
    expect(client.snapshot.status).toBe('ready');
    expect(client.snapshot.model?.volume).toBe(42);
    expect(client.snapshot.lastBuildMs).toBe(7);
    expect(client.snapshot.heapBytes).toBe(2000);
  });

  it('only builds the newest tree when taps come in fast', () => {
    current().ready();
    const [a, b, c] = [tree(), tree(), tree()];
    client.build(a);
    client.build(b);
    client.build(c);
    expect(current().sent.map((m) => m.tree)).toEqual([a]);
    current().finish(ok(1));
    expect(current().sent.map((m) => m.tree)).toEqual([a, c]); // b was skipped
  });

  it('keeps the last good model when a build fails', () => {
    current().ready();
    client.build(tree());
    current().finish(ok(10));
    const good = client.snapshot.model;
    client.build(tree());
    current().finish({
      ok: false,
      errors: [{ featureId: 'x', code: 'too-small', message: 'too small' }],
    });
    expect(client.snapshot.model).toBe(good);
    expect(client.snapshot.errors[0]?.featureId).toBe('x');
    expect(logs).toHaveLength(0); // a too-small shape is normal, not a bug
  });

  it('logs kernel failures', () => {
    current().ready();
    client.build(tree());
    current().finish({
      ok: false,
      errors: [{ featureId: 'x', code: 'kernel-failed', message: 'm', detail: 'BRep oops' }],
    });
    expect(String(logs[0])).toContain('BRep oops');
  });

  it('a worker crash mid-build: new worker, last good model kept, not stuck', () => {
    current().ready();
    client.build(tree());
    current().finish(ok(10));
    const good = client.snapshot.model;
    const first = current();

    client.build(tree());
    first.crash('out of memory');
    expect(first.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(client.snapshot.status).toBe('loading');
    expect(client.snapshot.model).toBe(good);
    expect(client.snapshot.errors[0]?.code).toBe('kernel-failed');
    expect(String(logs[0])).toContain('out of memory');

    // The new worker works; the tree that crashed is not sent again.
    current().ready();
    expect(client.snapshot.status).toBe('ready');
    expect(current().sent).toHaveLength(0);
    client.build(tree());
    current().finish(ok(20));
    expect(client.snapshot.model?.volume).toBe(20);
  });

  it('a hung build is treated like a crash', () => {
    current().ready();
    client.build(tree());
    vi.advanceTimersByTime(600);
    expect(workers).toHaveLength(2);
    expect(workers[0]?.terminated).toBe(true);
    expect(String(logs[0])).toContain('took longer');
  });

  it('ignores late messages from a worker it already replaced', () => {
    current().ready();
    client.build(tree());
    const old = current();
    old.crash();
    old.reply({ type: 'built', id: 1, result: ok(99), heapBytes: 0 });
    expect(client.snapshot.model).toBeNull();
  });

  it('engine that will not start: "Something went wrong", then Try again works', () => {
    client.build(tree());
    current().reply({ type: 'init-failed', detail: 'no wasm' });
    expect(client.snapshot.status).toBe('error');
    expect(String(logs[0])).toContain('no wasm');

    client.retry();
    expect(client.snapshot.status).toBe('loading');
    current().ready();
    expect(current().sent).toHaveLength(1); // the waiting tree builds after retry
  });

  it('engine that takes too long to start also shows the error', () => {
    vi.advanceTimersByTime(1100);
    expect(client.snapshot.status).toBe('error');
    expect(workers[0]?.terminated).toBe(true);
  });

  it('a worker that cannot even be created shows the error', () => {
    const c = new EngineClient({
      createWorker: () => {
        throw new Error('no workers here');
      },
      log: (r) => logs.push(r),
    });
    expect(c.snapshot.status).toBe('error');
    c.dispose();
  });

  it('tells listeners about every change', () => {
    const seen: string[] = [];
    client.subscribe((s) => seen.push(s.status));
    current().ready();
    client.build(tree());
    current().finish(ok(1));
    expect(seen).toEqual(['ready', 'building', 'ready']);
  });
});
