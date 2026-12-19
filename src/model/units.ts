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
