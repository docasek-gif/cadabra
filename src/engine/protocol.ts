// Messages between the screen (main thread) and the engine worker.
import type { FeatureTree } from '../model/featureTree';
import type { Tried } from '../model/fixIts';
import type { BedVolume } from '../print/mesh';
import type { BuildResult, TopoResult } from './core';
import type { AnalyzeResult, ExportFormat, ExportResult } from './printCore';

export type ToWorker =
  | { type: 'build'; id: number; tree: FeatureTree; skipBroken?: boolean }
  // Printing: measure a build for the printability check, or make an STL / 3MF / STEP file.
  // `skipBroken` (kid mode): leave out teen steps that can't be built.
  | { type: 'check'; id: number; tree: FeatureTree; bed: BedVolume; skipBroken?: boolean }
  | {
      type: 'export';
      id: number;
      tree: FeatureTree;
      bed: BedVolume;
      format: ExportFormat;
      title: string;
      skipBroken?: boolean;
    }
  // Teen mode: the part's edges and faces, to pick from (fillet, chamfer, shell).
  | { type: 'topo'; id: number; tree: FeatureTree }
  // Fix-it hints: does this build? Nothing is shown.
  | { type: 'try'; id: number; tree: FeatureTree };

export type FromWorker =
  | { type: 'ready'; initMs: number; heapBytes: number }
  | { type: 'init-failed'; detail: string }
  | { type: 'built'; id: number; result: BuildResult; heapBytes: number }
  | { type: 'checked'; id: number; result: AnalyzeResult }
  | { type: 'exported'; id: number; result: ExportResult }
  | { type: 'topo'; id: number; result: TopoResult }
  | { type: 'try'; id: number; result: Tried };
