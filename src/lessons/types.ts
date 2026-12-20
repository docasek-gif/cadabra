// The shapes of lesson data. Lessons and teacher instructions are plain data (no code),
// so they can be written as JSON, saved with a build and shared in a .cadabra file.
import type { FeatureTree } from '../model/featureTree';
import type { Check } from './checks';

/** Names of the small step pictures (see components/StepIcon.tsx). */
export const ICON_IDS = [
  'tube',
  'box',
  'ball',
  'cone',
  'hole',
  'tall',
  'wide',
  'small',
  'move',
  'lift',
  'draw',
  'pull',
  'copy',
  'ruler',
  'join',
  'letters',
  'print',
  'star',
] as const;
export type IconId = (typeof ICON_IDS)[number];

export interface Step {
  /** A few words. Teacher steps may leave it out (the sentence is shown big instead). */
  title?: string;
  /** One short sentence. `{1.5 in}` is shown as "1 ½ in" or "38 mm" to match Settings. */
  text: string;
  icon?: IconId;
  check: Check;
}

export interface Lesson {
  id: string;
  /** The name of the lesson, and the name of the build made for it. */
  title: string;
  /** A tiny picture for the Home screen (lessons/LessonPicture.tsx). */
  picture: 'cup' | 'hook' | 'die' | 'spinner' | 'cap';
  /** Background color of the picture tile. */
  tint: string;
  steps: Step[];
}

/** Where a build is in a lesson (or in a teacher's instructions). Saved with the build. */
export interface Guide {
  kind: 'lesson' | 'teacher';
  /** Which lesson (kind 'lesson'). */
  lessonId?: string;
  /** The teacher's title and steps (kind 'teacher'). */
  title?: string;
  steps?: Step[];
  /** Index of the current step. */
  step: number;
  done: boolean;
  /** How the build looked when this step began ("Start this step over" goes back to it). */
  stepStart: FeatureTree | null;
  /** What the child measured, in mm. */
  measuredMm?: number;
}

/** A teacher's instructions as stored in a .cadabra file. */
export interface Teacher {
  title: string;
  steps: Step[];
}
