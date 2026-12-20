// The shape tray on the left: tap a shape to put it on the floor. Letters adds a word;
// Draw opens the drawing screen.
import { PALETTE } from '../model/colors';
import { LockIcon, ShapePicture } from '../components/Icons';
import { TRAY, type TrayKind } from './actions';

const hex = (id: string) => PALETTE.find((c) => c.id === id)?.hex ?? '#3cc48d';

export function Tray({
  onAdd,
  onDraw,
  drawingInProgress,
  drawLocked,
}: {
  onAdd: (kind: TrayKind) => void;
  onDraw: () => void;
  /** A drawing was left half done: Draw picks it up again. */
  drawingInProgress: boolean;
  /** Draw isn't open yet (it unlocks after the Pencil cup lesson): tapping explains how. */
  drawLocked: boolean;
}) {
  return (
    <nav class="tray" aria-label="Shapes">
      {TRAY.map((t) => (
        <button
          type="button"
          key={t.kind}
          class={`tray-btn tray-${t.kind}`}
          data-testid={`add-${t.kind}`}
          aria-label={`Add ${t.label}`}
          onClick={() => onAdd(t.kind)}
        >
          <ShapePicture kind={t.kind} color={hex(t.color)} size={52} />
          <span>{t.label}</span>
        </button>
      ))}
      <button
        type="button"
        class={`tray-btn tray-outline${drawLocked ? ' tray-locked' : ''}`}
        data-testid="open-draw"
        aria-label={drawLocked ? 'Draw, locked' : drawingInProgress ? 'Draw, keep going' : 'Draw'}
        aria-disabled={drawLocked}
        onClick={onDraw}
      >
        <ShapePicture kind="outline" color={hex('blue')} size={52} />
        <span>Draw</span>
        {drawLocked && (
          <i class="tray-lock" aria-hidden="true">
            <LockIcon size={18} />
          </i>
        )}
        {drawingInProgress && <i class="tray-dot" aria-hidden="true" />}
      </button>
    </nav>
  );
}
