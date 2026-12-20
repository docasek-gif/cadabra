import { beforeEach, describe, expect, it } from 'vitest';
import { appName, DEFAULTS, loadSettings, saveSettings } from '../../src/state/settings';

describe('settings', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to kid mode and inches', () => {
    expect(loadSettings()).toEqual({
      mode: 'kid',
      unit: 'in',
      printer: 'bambu-p1s',
      drawUnlocked: false,
    });
    expect(DEFAULTS.unit).toBe('in');
  });

  it('remembers what was saved', () => {
    saveSettings({ mode: 'teen', unit: 'mm', printer: 'bambu-a1-mini', drawUnlocked: true });
    expect(loadSettings()).toEqual({
      mode: 'teen',
      unit: 'mm',
      printer: 'bambu-a1-mini',
      drawUnlocked: true,
    });
  });

  it('falls back to defaults on junk data', () => {
    localStorage.setItem('cadabra.settings.v1', '{not json');
    expect(loadSettings()).toEqual(DEFAULTS);
    localStorage.setItem('cadabra.settings.v1', JSON.stringify({ mode: 'x', unit: 'y' }));
    expect(loadSettings()).toEqual(DEFAULTS);
  });

  it('uses the P1S when the saved printer is unknown or missing', () => {
    localStorage.setItem('cadabra.settings.v1', JSON.stringify({ mode: 'kid', unit: 'in' }));
    expect(loadSettings().printer).toBe('bambu-p1s');
    localStorage.setItem('cadabra.settings.v1', JSON.stringify({ printer: 'nope' }));
    expect(loadSettings().printer).toBe('bambu-p1s');
  });

  it('names the app by mode', () => {
    expect(appName('kid')).toBe('Cadabra');
    expect(appName('teen')).toBe('Cadabra Teen');
  });
});
