import { useEffect, useState } from 'preact/hooks';
import { CubeLogo, GearIcon } from './components/Icons';
import { ModeSwitch } from './components/ModeSwitch';
import { SettingsPanel } from './components/SettingsPanel';
import { track } from './log/breadcrumbs';
import {
  appName,
  loadSettings,
  saveSettings,
  type Mode,
  type Settings,
  type Unit,
} from './state/settings';

export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.mode = settings.mode;
    document.title = appName(settings.mode);
  }, [settings]);

  // Save to the device right away, inside the tap itself. Waiting for the screen to
  // redraw first could lose the change if the app is closed or reloaded just after.
  const update = (next: Settings) => {
    saveSettings(next);
    setSettings(next);
  };
  const setMode = (mode: Mode) => {
    track(`mode: ${mode}`);
    update({ ...settings, mode });
  };
  const setUnit = (unit: Unit) => {
    track(`unit: ${unit}`);
    update({ ...settings, unit });
  };

  return (
    <main class="home">
      <header class="top">
        <div class="brand">
          <CubeLogo />
          <h1 data-testid="app-name">{appName(settings.mode)}</h1>
        </div>
        <div class="controls">
          <ModeSwitch mode={settings.mode} onChange={setMode} />
          <button
            type="button"
            class="icon-btn"
            aria-label="Settings"
            onClick={() => {
              track('open settings');
              setShowSettings(true);
            }}
          >
            <GearIcon />
          </button>
        </div>
      </header>

      <section class="placeholder">
        <p>Coming soon</p>
      </section>

      {showSettings && (
        <SettingsPanel
          unit={settings.unit}
          onUnit={setUnit}
          onClose={() => {
            track('close settings');
            setShowSettings(false);
          }}
        />
      )}
    </main>
  );
}
