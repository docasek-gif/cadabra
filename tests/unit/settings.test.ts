import { beforeEach, describe, expect, it } from 'vitest';
import { appName, DEFAULTS, loadSettings, saveSettings } from '../../src/state/settings';

describe('settings', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to kid mode and inches', () => {
    expect(loadSettings()).toEqual({ mode: 'kid', unit: 'in' });
    expect(DEFAULTS.unit).toBe('in');
  });

  it('remembers what was saved', () => {
    saveSettings({ mode: 'teen', unit: 'mm' });
    expect(loadSettings()).toEqual({ mode: 'teen', unit: 'mm' });
  });

  it('falls back to defaults on junk data', () => {
    localStorage.setItem('cadabra.settings.v1', '{not json');
    expect(loadSettings()).toEqual(DEFAULTS);
    localStorage.setItem('cadabra.settings.v1', JSON.stringify({ mode: 'x', unit: 'y' }));
    expect(loadSettings()).toEqual(DEFAULTS);
  });

  it('names the app by mode', () => {
    expect(appName('kid')).toBe('Cadabra');
    expect(appName('teen')).toBe('Cadabra Teen');
  });
});
