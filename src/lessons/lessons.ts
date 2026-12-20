// The five lessons that ship with Cadabra, as plain data. Sizes are in mm
// (1 in = 25.4 mm). A `{3 in}` in a sentence is shown in the child's unit.
import type { Lesson } from './types';

const IN = 25.4;

export const LESSONS: readonly Lesson[] = [
  {
    id: 'pencil-cup',
    title: 'Pencil cup',
    picture: 'cup',
    tint: '#dff5ec',
    steps: [
      {
        title: 'Add a tube',
        text: 'Tap Tube on the left.',
        icon: 'tube',
        check: { type: 'has', kind: 'cylinder', mode: 'solid' },
      },
      {
        title: 'Make it tall',
        text: 'Tap + next to Tall until it is {3 in} tall.',
        icon: 'tall',
        check: { type: 'has', kind: 'cylinder', mode: 'solid', minHeight: 3 * IN },
      },
      {
        title: 'Make it wide',
        text: 'Tap + next to Wide until it is {2 in} wide.',
        icon: 'wide',
        check: {
          type: 'has',
          kind: 'cylinder',
          mode: 'solid',
          minHeight: 3 * IN,
          minWidth: 2 * IN,
        },
      },
      {
        title: 'Add a second tube',
        text: 'Tap Tube again. This one is the inside.',
        icon: 'tube',
        check: { type: 'has', kind: 'cylinder', count: 2 },
      },
      {
        title: 'Make it a hole',
        text: 'Tap the new tube, then tap Hole.',
        icon: 'hole',
        check: { type: 'has', kind: 'cylinder', mode: 'hole' },
      },
      {
        title: 'Slide it inside',
        text: 'Drag the hole into the middle of the cup.',
        icon: 'move',
        check: {
          type: 'holeIn',
          holeKind: 'cylinder',
          solidKind: 'cylinder',
          fit: 'whole',
        },
      },
      {
        title: 'Open the top',
        text: 'Lift the hole a little and make it tall, so it opens at the top.',
        icon: 'lift',
        check: {
          type: 'holeIn',
          holeKind: 'cylinder',
          solidKind: 'cylinder',
          fit: 'whole',
          opensTop: true,
          leaveFloor: true,
        },
      },
    ],
  },
  {
    id: 'wall-hook',
    title: 'Wall hook',
    picture: 'hook',
    tint: '#e3ebfd',
    steps: [
      {
        title: 'Draw a hook',
        text: 'Tap Draw. Tap dots on the floor, then tap the first dot to close it.',
        icon: 'draw',
        check: { type: 'has', kind: 'outline', minSpan: IN },
      },
      {
        title: 'Pull it up',
        text: 'Tap + until it is {0.75 in} thick.',
        icon: 'pull',
        check: { type: 'has', kind: 'outline', minHeight: 0.75 * IN },
      },
      {
        title: 'Add a tube',
        text: 'Tap Tube. It is for the screw hole.',
        icon: 'tube',
        check: { type: 'has', kind: 'cylinder' },
      },
      {
        title: 'Make it a hole',
        text: 'Tap the tube, then tap Hole.',
        icon: 'hole',
        check: { type: 'has', kind: 'cylinder', mode: 'hole' },
      },
      {
        title: 'Make it small',
        text: 'Tap − next to Wide until it is {0.5 in} or less.',
        icon: 'small',
        check: { type: 'has', kind: 'cylinder', mode: 'hole', maxWidth: 0.5 * IN },
      },
      {
        title: 'Put it in the hook',
        text: 'Drag the hole onto the flat top of your hook.',
        icon: 'move',
        check: {
          type: 'holeIn',
          holeKind: 'cylinder',
          solidKind: 'outline',
          fit: 'center',
          through: true,
        },
      },
    ],
  },
  {
    id: 'game-die',
    title: 'Game die',
    picture: 'die',
    tint: '#ffe6e0',
    steps: [
      {
        title: 'Add a box',
        text: 'Tap Box on the left.',
        icon: 'box',
        check: { type: 'has', kind: 'box', mode: 'solid' },
      },
      {
        title: 'Make it a cube',
        text: 'Make Wide, Deep and Tall the same. At least {1.5 in}.',
        icon: 'wide',
        check: {
          type: 'has',
          kind: 'box',
          mode: 'solid',
          cube: true,
          minWidth: 1.5 * IN,
          minHeight: 1.5 * IN,
        },
      },
      {
        title: 'Add a ball',
        text: 'Tap Ball. It will make the dots.',
        icon: 'ball',
        check: { type: 'has', kind: 'sphere' },
      },
      {
        title: 'Make it a hole',
        text: 'Tap the ball, then tap Hole.',
        icon: 'hole',
        check: { type: 'has', kind: 'sphere', mode: 'hole' },
      },
      {
        title: 'Make it small',
        text: 'Tap − next to Size until it is {0.5 in} or less.',
        icon: 'small',
        check: { type: 'has', kind: 'sphere', mode: 'hole', maxWidth: 0.5 * IN },
      },
      {
        title: 'Dent the top',
        text: 'Lift the ball with Up. Slide it onto the top of the die.',
        icon: 'lift',
        check: {
          type: 'holeIn',
          holeKind: 'sphere',
          solidKind: 'box',
          fit: 'center',
          dent: true,
        },
      },
      {
        title: 'Make more dots',
        text: 'Tap Copy and slide each ball onto the top. Make 3 dots.',
        icon: 'copy',
        check: {
          type: 'holeIn',
          holeKind: 'sphere',
          solidKind: 'box',
          fit: 'center',
          dent: true,
          count: 3,
        },
      },
    ],
  },
  {
    id: 'spinner',
    title: 'Spinner',
    picture: 'spinner',
    tint: '#ece6fb',
    steps: [
      {
        title: 'Add a tube',
        text: 'Tap Tube on the left.',
        icon: 'tube',
        check: { type: 'has', kind: 'cylinder', mode: 'solid' },
      },
      {
        title: 'Make it flat',
        text: 'Tap − next to Tall until it is {0.5 in} or less.',
        icon: 'small',
        check: { type: 'has', kind: 'cylinder', mode: 'solid', maxHeight: 0.5 * IN },
      },
      {
        title: 'Make it wide',
        text: 'Tap + next to Wide until it is {2 in} wide.',
        icon: 'wide',
        check: {
          type: 'has',
          kind: 'cylinder',
          mode: 'solid',
          maxHeight: 0.5 * IN,
          minWidth: 2 * IN,
        },
      },
      {
        title: 'Make 3 more',
        text: 'Tap Copy 3 times. You need 4 flat tubes.',
        icon: 'copy',
        check: {
          type: 'has',
          kind: 'cylinder',
          mode: 'solid',
          maxHeight: 0.5 * IN,
          minWidth: 2 * IN,
          count: 4,
        },
      },
      {
        title: 'Join them',
        text: 'Drag the tubes so they all touch each other.',
        icon: 'join',
        check: { type: 'joined', min: 4 },
      },
      {
        title: 'Make a hole',
        text: 'Tap Tube, then tap Hole.',
        icon: 'hole',
        check: { type: 'has', kind: 'cylinder', mode: 'hole' },
      },
      {
        title: 'Hole in the middle',
        text: 'Drag the hole into the middle of the spinner.',
        icon: 'move',
        check: {
          type: 'holeIn',
          holeKind: 'cylinder',
          solidKind: 'cylinder',
          fit: 'whole',
          through: true,
        },
      },
    ],
  },
  {
    id: 'fit-a-cap',
    title: 'Fit a cap',
    picture: 'cap',
    tint: '#fff3d4',
    steps: [
      {
        title: 'Measure it',
        text: 'Measure how wide your marker or bottle is. Set it here.',
        icon: 'ruler',
        check: { type: 'measure' },
      },
      {
        title: 'Add a tube',
        text: 'Tap Tube. It is the cap.',
        icon: 'tube',
        check: { type: 'has', kind: 'cylinder', mode: 'solid' },
      },
      {
        title: 'Make the cap wide',
        text: 'Make it at least {0.5 in} wider than your thing, for strong walls.',
        icon: 'wide',
        check: {
          type: 'has',
          kind: 'cylinder',
          mode: 'solid',
          overMeasured: { min: 0.5 * IN },
        },
      },
      {
        title: 'Add a second tube',
        text: 'Tap Tube again. It is the pocket.',
        icon: 'tube',
        check: { type: 'has', kind: 'cylinder', count: 2 },
      },
      {
        title: 'Make it a hole',
        text: 'Tap the new tube, then tap Hole.',
        icon: 'hole',
        check: { type: 'has', kind: 'cylinder', mode: 'hole' },
      },
      {
        title: 'Not too tight!',
        text: 'Make the hole one step bigger than your thing, so it slides in.',
        icon: 'wide',
        check: {
          type: 'has',
          kind: 'cylinder',
          mode: 'hole',
          overMeasured: { min: 0.5, max: 8 },
        },
      },
      {
        title: 'Put it in the cap',
        text: 'Slide the hole into the cap. Lift it a little, so the cap has a floor.',
        icon: 'lift',
        check: {
          type: 'holeIn',
          holeKind: 'cylinder',
          solidKind: 'cylinder',
          fit: 'whole',
          opensTop: true,
          leaveFloor: true,
        },
      },
    ],
  },
];

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}
