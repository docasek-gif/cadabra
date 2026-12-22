// The printability check, in two parts:
//  1. The engine measures the real model (PrintAnalysis): its size, its separate
//     pieces, and where walls are thin. That needs the kernel.
//  2. These rules turn the measurements into short kid-safe issues for one printer.
//     Pure, so they are easy to test and a printer change needs no re-measuring.
import { TEEN_BLOCK } from '../model/lockedBlock';
import type { PrinterPreset } from './presets';

/** Thinnest wall that prints reliably: two lines of a 0.4 mm nozzle (~0.42 mm each) plus a little. */
export const MIN_WALL_MM = 1;
/** The mesh is only accurate to ~0.05 mm, so a 1 mm wall must not be flagged. */
export const WALL_SLACK_MM = 0.05;
/** A piece counts as touching the plate if its lowest point is within this of the model's lowest. */
export const TOUCH_TOLERANCE_MM = 0.05;
/** Size tolerance when comparing to the printer's build volume. */
export const FIT_TOLERANCE_MM = 0.01;

export interface PieceFact {
  /** Lowest and highest point of this separate piece (mm, before dropping flat). */
  minZ: number;
  maxZ: number;
  /** A solid shape in the build that this piece is made of, when known. */
  featureId: string;
  /** The piece is a letter (or part of one): the letters of one word may be separate pieces. */
  letters?: boolean;
}

export interface ThinSpot {
  featureId: string;
  /** Thinnest wall measured there (mm). */
  thickness: number;
}

export interface PrintAnalysis {
  empty: boolean;
  /** Width, depth, height of the whole model (mm). */
  size: { x: number; y: number; z: number };
  pieces: PieceFact[];
  thin: ThinSpot[];
  /** The shape that makes the model biggest, to point at when it is too big. */
  biggestFeatureId: string;
  /** Kid mode: a teen step can't be built, so part of the locked block is left out. */
  missing?: boolean;
}

export const EMPTY_ANALYSIS: PrintAnalysis = {
  empty: true,
  size: { x: 0, y: 0, z: 0 },
  pieces: [],
  thin: [],
  biggestFeatureId: '',
};

export type IssueKind = 'empty' | 'too-big' | 'floating' | 'pieces' | 'thin' | 'missing';

export interface PrintIssue {
  kind: IssueKind;
  /** Shape to select to show where the problem is. '' when it is the whole build. */
  featureId: string;
  /** Short and child-safe. */
  message: string;
}

export const ISSUE_MESSAGES: Record<IssueKind, string> = {
  empty: 'Nothing to print yet. Add a shape!',
  'too-big': "It's too big for the printer. Make it smaller.",
  floating: 'A piece is floating. Make it touch the floor.',
  pieces: 'Your build is in separate pieces.',
  thin: 'A wall is very thin. Make it thicker.',
  missing: 'Part of the locked block is missing.',
};

/** Separate pieces, where all the letters of one word count as one (a word is meant to be several pieces). */
function separateGroups(pieces: PieceFact[]): number {
  const groups = new Set(pieces.map((p, i) => (p.letters ? `word:${p.featureId}` : `piece:${i}`)));
  return groups.size;
}

export function checkPrintable(a: PrintAnalysis, printer: PrinterPreset): PrintIssue[] {
  if (a.empty) return [{ kind: 'empty', featureId: '', message: ISSUE_MESSAGES.empty }];
  const issues: PrintIssue[] = [];
  if (a.missing) {
    issues.push({ kind: 'missing', featureId: TEEN_BLOCK, message: ISSUE_MESSAGES.missing });
  }
  const v = printer.volume;
  if (
    a.size.x > v.x + FIT_TOLERANCE_MM ||
    a.size.y > v.y + FIT_TOLERANCE_MM ||
    a.size.z > v.z + FIT_TOLERANCE_MM
  ) {
    issues.push({
      kind: 'too-big',
      featureId: a.biggestFeatureId,
      message: ISSUE_MESSAGES['too-big'],
    });
  }

  if (a.pieces.length > 1) {
    const lowest = Math.min(...a.pieces.map((p) => p.minZ));
    const floating = a.pieces.filter((p) => p.minZ > lowest + TOUCH_TOLERANCE_MM);
    if (floating.length > 0) {
      issues.push({
        kind: 'floating',
        featureId: floating[0]!.featureId,
        message: ISSUE_MESSAGES.floating,
      });
    } else if (separateGroups(a.pieces) > 1) {
      issues.push({
        kind: 'pieces',
        featureId: a.pieces[1]!.featureId,
        message: ISSUE_MESSAGES.pieces,
      });
    }
  }

  const thin = a.thin.filter((t) => t.thickness < MIN_WALL_MM - WALL_SLACK_MM);
  if (thin.length > 0) {
    issues.push({ kind: 'thin', featureId: thin[0]!.featureId, message: ISSUE_MESSAGES.thin });
  }
  return issues;
}
