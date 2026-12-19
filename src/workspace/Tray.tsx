// The shape tray on the left: tap a shape to put it on the floor.
import type { FeatureKind } from '../model/featureTree';
import { PALETTE } from '../model/colors';
import { LockIcon, ShapePicture } from '../components/Icons';
import { TRAY } from './actions';

const hex = (id: string) => PALETTE.find((c) => c.id === id)?.hex ?? '#3cc48d';

export function Tray({ onAdd }: { onAdd: (kind: FeatureKind) => void }) {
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
      {/* Letters and Draw come in a later version: shown, but locked. */}
      <button type="button" class="tray-btn tray-locked" disabled aria-label="Letters, coming soon">
        <LockIcon size={30} />
        <span>Letters</span>
      </button>
      <button type="button" class="tray-btn tray-locked" disabled aria-label="Draw, coming soon">
        <LockIcon size={30} />
        <span>Draw</span>
      </button>
    </nav>
  );
}
