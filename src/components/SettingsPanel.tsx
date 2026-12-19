import { track } from '../log/breadcrumbs';
import { downloadLog } from '../log/exportLog';
import type { Unit } from '../state/settings';
import { CloseIcon, DownloadIcon } from './Icons';

interface Props {
  unit: Unit;
  onUnit: (u: Unit) => void;
  onClose: () => void;
}

export function SettingsPanel({ unit, onUnit, onClose }: Props) {
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Settings">
      <div class="panel">
        <button type="button" class="icon-btn close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        <h2>Settings</h2>

        <h3>Units</h3>
        <div class="unit-switch" role="group" aria-label="Units">
          <button type="button" aria-pressed={unit === 'in'} onClick={() => onUnit('in')}>
            in
          </button>
          <button type="button" aria-pressed={unit === 'mm'} onClick={() => onUnit('mm')}>
            mm
          </button>
        </div>

        <h3>Grown-up</h3>
        <p class="hint">If something broke, save the log and send it to the app maker.</p>
        <button
          type="button"
          class="big-btn"
          onClick={() => {
            track('export error log');
            void downloadLog();
          }}
        >
          <DownloadIcon /> Export error log
        </button>
      </div>
    </div>
  );
}
