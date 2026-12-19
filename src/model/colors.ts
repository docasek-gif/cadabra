// The color palette for shapes. Features store the color's id (a short word), never
// a free-form value, so a damaged or hand-edited file can't put anything odd on screen.

export interface PaletteColor {
  id: string;
  name: string;
  hex: string;
}

export const PALETTE: readonly PaletteColor[] = [
  { id: 'green', name: 'Green', hex: '#3cc48d' },
  { id: 'blue', name: 'Blue', hex: '#7fa6f0' },
  { id: 'orange', name: 'Orange', hex: '#ff7b54' },
  { id: 'yellow', name: 'Yellow', hex: '#ffc94d' },
  { id: 'purple', name: 'Purple', hex: '#9b72ec' },
  { id: 'pink', name: 'Pink', hex: '#ff8fb8' },
];

export const DEFAULT_COLOR = 'green';

export function isColorId(v: unknown): v is string {
  return typeof v === 'string' && PALETTE.some((c) => c.id === v);
}

/** The color id to use: the shape's own, or the default when missing or unknown. */
export function colorIdOf(f: { color?: unknown }): string {
  return isColorId(f.color) ? f.color : DEFAULT_COLOR;
}

export function hexOf(f: { color?: unknown }): string {
  const id = colorIdOf(f);
  return (PALETTE.find((c) => c.id === id) ?? PALETTE[0]!).hex;
}
