import { describe, expect, it } from 'vitest';
import {
  MM_PER_INCH,
  QUARTER_INCH_MM,
  formatInchesDecimal,
  formatInchesFraction,
  formatLength,
  formatMm,
  fromMm,
  snapToQuarterInch,
  toMm,
} from '../../src/model/units';

describe('units', () => {
  it('stores everything in millimeters', () => {
    expect(MM_PER_INCH).toBe(25.4);
    expect(QUARTER_INCH_MM).toBe(6.35);
    expect(toMm(1, 'in')).toBe(25.4);
    expect(toMm(12, 'mm')).toBe(12);
    expect(fromMm(50.8, 'in')).toBeCloseTo(2, 12);
    expect(fromMm(50.8, 'mm')).toBe(50.8);
  });

  it('snaps to the nearest quarter inch', () => {
    expect(snapToQuarterInch(0)).toBe(0);
    expect(snapToQuarterInch(25.4)).toBeCloseTo(25.4, 9);
    expect(snapToQuarterInch(70)).toBeCloseTo(69.85, 9); // 2 ¾ in
    expect(snapToQuarterInch(3.2)).toBeCloseTo(6.35, 9); // just over ⅛ in rounds up
    expect(snapToQuarterInch(3.1)).toBe(0);
    expect(snapToQuarterInch(-7)).toBeCloseTo(-6.35, 9);
  });

  it('shows kid sizes as simple fractions', () => {
    expect(formatInchesFraction(69.85)).toBe('2 ¾ in');
    expect(formatInchesFraction(95.25)).toBe('3 ¾ in');
    expect(formatInchesFraction(12.7)).toBe('½ in');
    expect(formatInchesFraction(6.35)).toBe('¼ in');
    expect(formatInchesFraction(76.2)).toBe('3 in');
    expect(formatInchesFraction(0)).toBe('0 in');
    expect(formatInchesFraction(-31.75)).toBe('−1 ¼ in');
    expect(formatInchesFraction(70.1)).toBe('2 ¾ in'); // rounds to the nearest quarter
  });

  it('shows teen sizes as decimal inches', () => {
    expect(formatInchesDecimal(22.225)).toBe('0.875 in');
    expect(formatInchesDecimal(69.85)).toBe('2.75 in');
    expect(formatInchesDecimal(25.4)).toBe('1 in');
  });

  it('shows millimeters without needless decimals', () => {
    expect(formatMm(70)).toBe('70 mm');
    expect(formatMm(12.5)).toBe('12.5 mm');
    expect(formatMm(12.04)).toBe('12 mm');
  });

  it('picks the right style for each mode and unit', () => {
    expect(formatLength(69.85, 'in', 'kid')).toBe('2 ¾ in');
    expect(formatLength(69.85, 'in', 'teen')).toBe('2.75 in');
    expect(formatLength(70, 'mm', 'kid')).toBe('70 mm');
  });
});
