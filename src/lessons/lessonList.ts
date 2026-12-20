// The five lessons as the Home screen needs them: name, picture and how many steps.
// (The steps themselves are in lessons.ts and only load with the workspace.)
// A unit test keeps `stepCount` equal to the real number of steps.
import type { Lesson } from './types';

export type LessonInfo = Pick<Lesson, 'id' | 'title' | 'picture' | 'tint'> & { stepCount: number };

export const LESSON_LIST: readonly LessonInfo[] = [
  { id: 'pencil-cup', title: 'Pencil cup', picture: 'cup', tint: '#dff5ec', stepCount: 7 },
  { id: 'wall-hook', title: 'Wall hook', picture: 'hook', tint: '#e3ebfd', stepCount: 6 },
  { id: 'game-die', title: 'Game die', picture: 'die', tint: '#ffe6e0', stepCount: 7 },
  { id: 'spinner', title: 'Spinner', picture: 'spinner', tint: '#ece6fb', stepCount: 7 },
  { id: 'fit-a-cap', title: 'Fit a cap', picture: 'cap', tint: '#fff3d4', stepCount: 7 },
];

export function lessonInfo(id: string): LessonInfo | undefined {
  return LESSON_LIST.find((l) => l.id === id);
}
