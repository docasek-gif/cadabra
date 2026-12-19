// Settings live on the device (localStorage). Nothing is ever sent anywhere.
import { DEFAULT_PRINTER_ID, presetById } from '../print/presets';

export type Mode = 'kid' | 'teen';
export type Unit = 'in' | 'mm';

export interface Settings {
  mode: Mode;
  unit: Unit;
  /** Id of the printer preset (print/presets.ts). */
  printer: string;
}

const KEY = 'cadabra.settings.v1';
export const DEFAULTS: Settings = { mode: 'kid', unit: 'in', printer: DEFAULT_PRINTER_ID };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      mode: parsed.mode === 'teen' ? 'teen' : 'kid',
      unit: parsed.unit === 'mm' ? 'mm' : 'in',
      printer: presetById(parsed.printer).id,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage full or blocked: the app still works, it just won't remember.
  }
}

export function appName(mode: Mode): string {
  return mode === 'teen' ? 'Cadabra Teen' : 'Cadabra';
}
