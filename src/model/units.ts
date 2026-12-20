// Every size in a project is stored in millimeters. Inches are only for showing
// sizes on screen. One fixed unit means a model never changes size by accident.
import type { Mode, Unit } from '../state/settings';

export const MM_PER_INCH = 25.4;
export const QUARTER_INCH_MM = MM_PER_INCH / 4; // 6.35

export function toMm(value: number, unit: Unit): number {
  return unit === 'in' ? value * MM_PER_INCH : value;
}

export function fromMm(mm: number, unit: Unit): number {
  return unit === 'in' ? mm / MM_PER_INCH : mm;
}

/** Round a length to the nearest quarter inch (kid mode's + / − step). */
export function snapToQuarterInch(mm: number): number {
  const quarters = Math.round(mm / QUARTER_INCH_MM);
  // Multiply before dividing so common sizes like 2 ¾ in come out exact.
  return quarters === 0 ? 0 : (quarters * MM_PER_INCH) / 4;
}

const FRACTIONS = ['', '¼', '½', '¾'];
const MINUS = '−'; // a real minus sign, easier to read than a hyphen

/** Kid mode: "2 ¾ in". Rounds to the nearest quarter inch. */
export function formatInchesFraction(mm: number): string {
  const quarters = Math.round(mm / QUARTER_INCH_MM);
  if (quarters === 0) return '0 in';
  const sign = quarters < 0 ? MINUS : '';
  const abs = Math.abs(quarters);
  const whole = Math.floor(abs / 4);
  const frac = FRACTIONS[abs % 4] ?? '';
  const parts = [whole > 0 ? String(whole) : '', frac].filter(Boolean).join(' ');
  return `${sign}${parts} in`;
}

function trimNumber(value: number, decimals: number): string {
  const s = value.toFixed(decimals);
  const trimmed = s.includes('.') ? s.replace(/\.?0+$/, '') : s;
  return trimmed === '-0' ? '0' : trimmed.replace('-', MINUS);
}

/** Teen mode: "0.875 in". */
export function formatInchesDecimal(mm: number, decimals = 3): string {
  return `${trimNumber(mm / MM_PER_INCH, decimals)} in`;
}

/** "70 mm", "12.5 mm". */
export function formatMm(mm: number, decimals = 1): string {
  return `${trimNumber(mm, decimals)} mm`;
}

export function formatLength(mm: number, unit: Unit, mode: Mode): string {
  if (unit === 'mm') return formatMm(mm);
  return mode === 'kid' ? formatInchesFraction(mm) : formatInchesDecimal(mm);
}

/**
 * A length the teen typed, in mm. Accepts "0.875", "7/8", "1 3/4", "2.5 in", '2"', "22 mm",
 * "2,5" (decimal comma). A number with no unit is in `unit`. Null when it can't be read.
 */
export function parseLength(text: string, unit: Unit): number | null {
  const t = text.trim().toLowerCase().replace(/,/g, '.').replace(/\s+/g, ' ');
  const m = /^(.*?)\s*(mm|millimeters?|in|inch|inches|")?$/.exec(t);
  if (!m) return null;
  const body = (m[1] ?? '').trim();
  const u: Unit = m[2] ? (m[2] === 'mm' || m[2].startsWith('milli') ? 'mm' : 'in') : unit;
  let value: number | null = null;
  const mixed = /^(\d+) (\d+)\/(\d+)$/.exec(body);
  const frac = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(body);
  if (mixed) value = Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  else if (frac) value = Number(frac[1]) / Number(frac[2]);
  else if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(body)) value = Number(body);
  if (value === null || !Number.isFinite(value)) return null;
  return toMm(value, u);
}

/** A length for a teen text box: "0.875" (inches) or "22.2" (mm), without the unit. */
export function formatPlain(mm: number, unit: Unit): string {
  const v = fromMm(mm, unit);
  const s = v.toFixed(unit === 'in' ? 3 : 2);
  const t = s.includes('.') ? s.replace(/\.?0+$/, '') : s;
  return t === '-0' ? '0' : t;
}
