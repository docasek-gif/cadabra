/// <reference lib="webworker" />
// The engine's background worker. OpenCascade runs here, off the main thread,
// so the screen never freezes while a model is built. If this worker crashes or
// hangs, the screen throws it away and starts a new one.
import opencascade from 'replicad-opencascadejs';
import wasmUrl from 'replicad-opencascadejs/wasm?url';
import { setOC } from 'replicad';
import { buildTree, describeKernelError, heapBytes } from './core';
import type { FromWorker, ToWorker } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const send = (msg: FromWorker, transfer: Transferable[] = []) => self.postMessage(msg, transfer);

/**
 * Download the engine ourselves with the browser's HTTP cache turned off.
 * On a first visit the service worker downloads this same file at the same time
 * to save it for offline. If both downloads write the HTTP cache, the service
 * worker's copy fails (net::ERR_CACHE_WRITE_FAILURE) and offline never gets set
 * up. Once installed, the service worker answers this request from its copy.
 */
async function downloadEngine(): Promise<ArrayBuffer> {
  const res = await fetch(wasmUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`engine download failed: HTTP ${res.status}`);
  return res.arrayBuffer();
}

const started = performance.now();
const ready = downloadEngine()
  .then((wasmBinary) => opencascade({ wasmBinary, locateFile: () => wasmUrl }))
  .then(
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

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type !== 'build' || !(await ready)) return;
  const result = buildTree(msg.tree);
  // Hand the mesh arrays over instead of copying them.
  const transfer = result.ok
    ? Object.values(result.model.mesh).map((a: Float32Array | Uint32Array) => a.buffer)
    : [];
  send({ type: 'built', id: msg.id, result, heapBytes: heapBytes() }, transfer);
};
