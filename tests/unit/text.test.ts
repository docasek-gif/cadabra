import { describe, expect, it } from 'vitest';
import { FONT_CHARS } from '../../src/model/fontMetrics';
import {
  MAX_TEXT_LENGTH,
  cleanText,
  isGoodText,
  isSupportedChar,
  textWidthMm,
} from '../../src/model/text';

describe('cleanText', () => {
  it('keeps plain words', () => {
    expect(cleanText('Hello')).toEqual({ text: 'Hello', droppedSymbols: false, tooLong: false });
  });
  it('drops emoji and other scripts and says so', () => {
    expect(cleanText('Hi 😀!')).toEqual({ text: 'Hi !', droppedSymbols: true, tooLong: false });
    expect(cleanText('日本語').text).toBe('');
    expect(cleanText('日本語').droppedSymbols).toBe(true);
    expect(cleanText('😀😀😀').text).toBe('');
    // family emoji = several code points joined; all dropped
    expect(cleanText('👨‍👩‍👧').text).toBe('');
  });
  it('empty and spaces-only become empty', () => {
    expect(cleanText('').text).toBe('');
    expect(cleanText('   \t\n ').text).toBe('');
    expect(cleanText(undefined).text).toBe('');
    expect(cleanText(42).text).toBe('');
  });
  it('collapses and trims spaces, turns line breaks into spaces', () => {
    expect(cleanText('  a   b\nc  ').text).toBe('a b c');
  });
  it('cuts long words', () => {
    const c = cleanText('Supercalifragilisticexpialidocious');
    expect([...c.text]).toHaveLength(MAX_TEXT_LENGTH);
    expect(c.tooLong).toBe(true);
  });
  it('a cut never leaves a trailing space', () => {
    const c = cleanText('abcdefghijklm nopqrs');
    expect(c.text.endsWith(' ')).toBe(false);
  });
  it('keeps accented letters the font has, drops combining marks', () => {
    expect(cleanText('Café Ñandú').text).toBe('Café Ñandú');
    expect(cleanText('e\u0301').text).toBe('é'); // NFC joins them into one letter
    expect(cleanText('\u0301').text).toBe('');
  });
  it('control characters and zero-width things are removed', () => {
    expect(cleanText('a\u0000b\u200Bc').text).toBe('abc');
  });
  it('isGoodText is true only for text that cleanText keeps unchanged', () => {
    expect(isGoodText('Hi')).toBe(true);
    expect(isGoodText('Hi ')).toBe(false);
    expect(isGoodText('')).toBe(false);
    expect(isGoodText('😀')).toBe(false);
    expect(isGoodText(5)).toBe(false);
  });
  it('every character in the table counts as supported', () => {
    for (const c of FONT_CHARS) expect(isSupportedChar(c)).toBe(true);
    expect(isSupportedChar(' ')).toBe(true);
    expect(isSupportedChar('😀')).toBe(false);
  });
});

describe('textWidthMm', () => {
  it('grows with the word and with the letter height', () => {
    expect(textWidthMm('ab', 25.4)).toBeGreaterThan(textWidthMm('a', 25.4));
    expect(textWidthMm('ab', 50.8)).toBeCloseTo(textWidthMm('ab', 25.4) * 2, 6);
    expect(textWidthMm('', 25.4)).toBe(0);
  });
});
