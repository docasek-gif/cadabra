// Messages between the screen (main thread) and the engine worker.
import type { FeatureTree } from '../model/featureTree';
import type { BuildResult } from './core';

export type ToWorker = { type: 'build'; id: number; tree: FeatureTree };

export type FromWorker =
  | { type: 'ready'; initMs: number; heapBytes: number }
  | { type: 'init-failed'; detail: string }
  | { type: 'built'; id: number; result: BuildResult; heapBytes: number };
