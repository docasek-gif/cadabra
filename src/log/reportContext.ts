// What the app is showing right now, for a problem report. The app notes it on every
// redraw, so it is still known when a screen breaks. Cheap: nothing is read until asked.
import type { Project } from '../project/project';

export interface ReportContext {
  /** Cadabra Teen's screens (they may say what they were trying to do). */
  teen: boolean;
  screen: string;
  /** The open build, or null on the home screen. */
  build: () => { project: Project; saveStatus: string } | null;
}

let context: ReportContext = { teen: false, screen: 'Starting up', build: () => null };

export function setReportContext(next: ReportContext): void {
  context = next;
}

export function getReportContext(): ReportContext {
  return context;
}
