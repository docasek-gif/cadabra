import { track } from '../log/breadcrumbs';
import { APP_VERSION } from '../log/errorLog';
import { downloadLog } from '../log/exportLog';
import type { Unit } from '../state/settings';
import { PRINTER_PRESETS } from '../print/presets';
import { CloseIcon, DownloadIcon } from './Icons';
import { lazy, Suspense } from 'preact/compat';

// Only grown-ups who open it need this part.
const TeacherMaker = lazy(() =>
  import('./TeacherMaker').then((m) => ({ default: m.TeacherMaker })),
);

interface Props {
  unit: Unit;
  onUnit: (u: Unit) => void;
  printer: string;
  onPrinter: (id: string) => void;
  drawUnlocked: boolean;
  onDrawUnlocked: (on: boolean) => void;
  onClose: () => void;
}

export function SettingsPanel({
  unit,
  onUnit,
  printer,
  onPrinter,
  drawUnlocked,
  onDrawUnlocked,
  onClose,
}: Props) {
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

        <h3>Printer</h3>
        <div class="printer-list" role="group" aria-label="Printer">
          {PRINTER_PRESETS.map((p) => (
            <button
              type="button"
              key={p.id}
              aria-pressed={printer === p.id}
              data-testid={`printer-${p.id}`}
              onClick={() => onPrinter(p.id)}
            >
              {p.name}
            </button>
          ))}
        </div>

        <h3>Grown-up</h3>
        <div class="switch-row">
          <p class="hint">Draw unlocks after the Pencil cup lesson. Switch it on now:</p>
          <button
            type="button"
            class="big-btn"
            aria-pressed={drawUnlocked}
            data-testid="draw-switch"
            onClick={() => onDrawUnlocked(!drawUnlocked)}
          >
            {drawUnlocked ? 'Draw: on' : 'Draw: off'}
          </button>
        </div>
        <p class="hint">Teachers can make a starter file with steps for the class.</p>
        <Suspense fallback={null}>
          <TeacherMaker />
        </Suspense>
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

        <h3>About</h3>
        <div class="about" data-testid="about">
          <p>
            <strong>Cadabra</strong> version {APP_VERSION}. Free and open source (MIT license). It
            works without the internet and sends nothing anywhere.
          </p>
          <p>
            This app uses <strong>Open CASCADE Technology</strong>, licensed under the GNU LGPL 2.1,
            shipped unmodified as a separate file. Source code:{' '}
            <a href="https://github.com/Open-Cascade-SAS/OCCT" target="_blank" rel="noopener">
              Open CASCADE (OCCT)
            </a>
            ; the build used here:{' '}
            <a href="https://github.com/sgenoud/replicad" target="_blank" rel="noopener">
              replicad-opencascadejs
            </a>
            .
          </p>
          <p>
            Also made with: replicad (MIT), Three.js (MIT), Preact (MIT) and the Fredoka font (SIL
            Open Font License 1.1), which also shapes the 3D letters.
          </p>
        </div>
      </div>
    </div>
  );
}
