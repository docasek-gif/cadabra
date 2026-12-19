import { useEffect, useState } from 'preact/hooks';
import { CubeLogo, GearIcon } from './components/Icons';
import { ModeSwitch } from './components/ModeSwitch';
import { SettingsPanel } from './components/SettingsPanel';
import { track } from './log/breadcrumbs';
import { appName, loadSettings, saveSettings, type Mode, type Unit } from './state/settings';

export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    saveSettings(settings);
    document.documentElement.dataset.mode = settings.mode;
    document.title = appName(settings.mode);
  }, [settings]);

  const setMode = (mode: Mode) => {
    track(`mode: ${mode}`);
    setSettings((s) => ({ ...s, mode }));
  };
  const setUnit = (unit: Unit) => {
    track(`unit: ${unit}`);
    setSettings((s) => ({ ...s, unit }));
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
