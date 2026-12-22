// Is the problem card open? Kept outside every screen so any of them (or none) can ask.
import { track } from '../log/breadcrumbs';

export interface Problem {
  /** Which part of the screen asked, when it knows better than the app. */
  screen?: string;
}

let show: ((p: Problem) => void) | null = null;

export function onProblem(listener: (p: Problem) => void): () => void {
  show = listener;
  return () => {
    if (show === listener) show = null;
  };
}

export function openProblem(screen?: string): void {
  track('something went wrong button');
  show?.({ screen });
}
