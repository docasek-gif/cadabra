// Printer presets. To add a printer, add one line to PRINTER_PRESETS: nothing else
// needs to change (Settings lists them, the print check reads the build volume).
// Build volumes are in mm: x (left-right) × y (front-back) × z (up).

export interface PrinterPreset {
  id: string;
  name: string;
  volume: { x: number; y: number; z: number };
}

export const PRINTER_PRESETS: readonly PrinterPreset[] = [
  { id: 'bambu-p1s', name: 'Bambu P1S', volume: { x: 256, y: 256, z: 256 } },
  { id: 'bambu-x1c', name: 'Bambu X1 Carbon', volume: { x: 256, y: 256, z: 256 } },
  { id: 'bambu-a1', name: 'Bambu A1', volume: { x: 256, y: 256, z: 256 } },
  { id: 'bambu-a1-mini', name: 'Bambu A1 mini', volume: { x: 180, y: 180, z: 180 } },
];

export const DEFAULT_PRINTER_ID = 'bambu-p1s';

/** The preset with this id; an unknown or missing id gives the default (P1S). */
export function presetById(id: unknown): PrinterPreset {
  return (
    PRINTER_PRESETS.find((p) => p.id === id) ??
    PRINTER_PRESETS.find((p) => p.id === DEFAULT_PRINTER_ID) ??
    PRINTER_PRESETS[0]!
  );
}
