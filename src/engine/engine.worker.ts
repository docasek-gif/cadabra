/// <reference lib="webworker" />
// The engine's background worker. OpenCascade runs here, off the main thread,
// so the screen never freezes while a model is built. If this worker crashes or
// hangs, the screen throws it away and starts a new one.
import opencascade, { type InitOpenCascadeOptions } from 'replicad-opencascadejs';
import wasmUrl from 'replicad-opencascadejs/wasm?url';
import fontUrl from '../assets/fonts/Fredoka-Bold.ttf?url';
import { setOC } from 'replicad';
import { buildTree, describeKernelError, heapBytes, partTopo, tryBuild } from './core';
import { fontInstalled, installFont } from './font';
import type { FeatureTree } from '../model/featureTree';
import { teenItems } from '../model/teenTree';
import { analyzeTree, exportTree } from './printCore';
import type { FromWorker, ToWorker } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const send = (msg: FromWorker, transfer: Transferable[] = []) => self.postMessage(msg, transfer);

/**
 * Download and start the engine ourselves, with the browser's HTTP cache turned off.
 * On a first visit the service worker downloads this same file at the same time
 * to save it for offline. If both downloads write the HTTP cache, the service
 * worker's copy fails (net::ERR_CACHE_WRITE_FAILURE) and offline never gets set
 * up. Once installed, the service worker answers this request from its copy.
 */
async function instantiateEngine(imports: WebAssembly.Imports): Promise<WebAssembly.Instance> {
  const res = await fetch(wasmUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`engine download failed: HTTP ${res.status}`);
  if (res.headers.get('content-type')?.startsWith('application/wasm')) {
    // Compile while it downloads.
    return (await WebAssembly.instantiateStreaming(res, imports)).instance;
  }
  return (await WebAssembly.instantiate(await res.arrayBuffer(), imports)).instance;
}

// The loader's own download can't be told to skip the HTTP cache (and this build
// ignores its `wasmBinary` option), so we use its `instantiateWasm` hook instead.
type LoaderOptions = InitOpenCascadeOptions & {
  instantiateWasm: (
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance) => void,
  ) => object;
};

function startEngine() {
  return new Promise<Awaited<ReturnType<typeof opencascade>>>((resolve, reject) => {
    const options: LoaderOptions = {
      locateFile: () => wasmUrl,
      instantiateWasm(imports, done) {
        instantiateEngine(imports).then(done, reject); // a failed download must not hang
        return {};
      },
    };
    opencascade(options).then(resolve, reject);
  });
}

const started = performance.now();
const ready = startEngine().then(
  (oc) => {
    setOC(oc);
    send({ type: 'ready', initMs: performance.now() - started, heapBytes: heapBytes() });
    return true;
  },
  (e: unknown) => {
    send({ type: 'init-failed', detail: describeKernelError(e) });
    return false;
  },
);

const hasLetters = (tree: FeatureTree): boolean =>
  tree.features.some((f) => f.kind === 'text') || teenItems(tree).some((x) => x.kind === 'text');

/**
 * The letters font is only downloaded when a build has letters in it (the font parser
 * is part of the engine, but the 35 kB file is not needed until then). It is saved for
 * offline use with the rest of the app. A failed download is simply tried again with the
 * next build; until then the letters report a friendly error instead of stopping the app.
 */
let fontLoading: Promise<void> | null = null;
async function ensureFont(tree: FeatureTree): Promise<void> {
  if (fontInstalled() || !hasLetters(tree)) return;
  fontLoading ??= (async () => {
    try {
      const res = await fetch(fontUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`letters font download failed: HTTP ${res.status}`);
      await installFont(await res.arrayBuffer());
    } catch {
      // Stay uninstalled: the build reports the letters as failed, the next build retries.
    }
  })().finally(() => (fontLoading = null));
  await fontLoading;
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (!(await ready)) return;
  await ensureFont(msg.tree);
  if (msg.type === 'build') {
    const result = buildTree(msg.tree, { skipBroken: msg.skipBroken });
    // Hand the mesh arrays over instead of copying them.
    const transfer = result.ok
      ? Object.values(result.model.mesh).map((a: Float32Array | Uint32Array) => a.buffer)
      : [];
    send({ type: 'built', id: msg.id, result, heapBytes: heapBytes() }, transfer);
  } else if (msg.type === 'check') {
    const result = analyzeTree(msg.tree, msg.bed, { skipBroken: msg.skipBroken });
    const transfer = result.ok
      ? [result.preview.vertices.buffer, result.preview.triangles.buffer]
      : [];
    send({ type: 'checked', id: msg.id, result }, transfer);
  } else if (msg.type === 'export') {
    const result = exportTree(msg.tree, msg.bed, msg.format, msg.title, {
      skipBroken: msg.skipBroken,
    });
    send({ type: 'exported', id: msg.id, result }, result.ok ? [result.bytes.buffer] : []);
  } else if (msg.type === 'topo') {
    send({ type: 'topo', id: msg.id, result: partTopo(msg.tree) });
  } else if (msg.type === 'try') {
    send({ type: 'try', id: msg.id, result: tryBuild(msg.tree) });
  }
};
