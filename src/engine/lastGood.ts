// "The last version that built successfully is always kept; a failed rebuild
// never replaces it." (SPEC, Reliability.) This is that rule, as plain code.
import type { FeatureTree } from '../model/featureTree';
import type { FeatureError } from '../model/validate';
import type { BuildResult, BuiltModel } from './core';

export interface EngineState {
  /** What the screen shows: always the last model that built, or nothing yet. */
  model: BuiltModel | null;
  /** The tree that made `model`. */
  goodTree: FeatureTree | null;
  /** Problems with the newest tree. Empty when it built. */
  errors: FeatureError[];
  /** Teen steps left out of `model` because they can't be built (kid mode only). */
  skipped?: FeatureError[];
}

export function initialState(): EngineState {
  return { model: null, goodTree: null, errors: [] };
}

export function applyResult(
  state: EngineState,
  tree: FeatureTree,
  result: BuildResult,
): EngineState {
  if (result.ok) {
    return { model: result.model, goodTree: tree, errors: [], skipped: result.skipped };
  }
  // Nothing shown yet (just opened a part whose later feature is broken): show the part as
  // it was just before the broken feature, rather than an empty view.
  if (state.model === null && result.fallback) {
    return { ...state, model: result.fallback, errors: result.errors };
  }
  return { ...state, errors: result.errors };
}
