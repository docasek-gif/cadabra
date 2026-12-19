// The right-hand panel for the selected shape: Solid/Hole, size rows with − and +,
// colors, Copy and Remove.
import { PALETTE, colorIdOf } from '../model/colors';
import type { Feature } from '../model/featureTree';
import { rowLimits, sizeRows, type SizeKey } from '../model/geometry';
import { formatLength } from '../model/units';
import type { Unit } from '../state/settings';
import { CopyIcon, MinusIcon, PlusIcon, TrashIcon } from '../components/Icons';
import { shapeName } from './actions';

interface Props {
  feature: Feature | null;
  unit: Unit;
  onMode: (m: 'solid' | 'hole') => void;
  onStep: (key: SizeKey, dir: 1 | -1) => void;
  onColor: (id: string) => void;
  onCopy: () => void;
  onRemove: () => void;
}

export function PropertiesPanel({
  feature,
  unit,
  onMode,
  onStep,
  onColor,
  onCopy,
  onRemove,
}: Props) {
  if (!feature) {
    return (
      <aside class="props props-empty" data-testid="props" aria-label="Shape settings">
        <p>Tap a shape to change it.</p>
        <p class="props-sub">Or pick one from the left to add it.</p>
      </aside>
    );
  }
  const color = colorIdOf(feature);
  return (
    <aside class="props" data-testid="props" aria-label="Shape settings">
      <h2 data-testid="props-name">{shapeName(feature)}</h2>

      <div class="solid-hole" role="group" aria-label="Solid or hole">
        <button
          type="button"
          aria-pressed={feature.mode === 'solid'}
          onClick={() => onMode('solid')}
        >
          <span class="sh-icon sh-solid" aria-hidden="true" />
          Solid
        </button>
        <button type="button" aria-pressed={feature.mode === 'hole'} onClick={() => onMode('hole')}>
          <span class="sh-icon sh-hole" aria-hidden="true" />
          Hole
        </button>
      </div>

      <div class="size-rows">
        {sizeRows(feature).map((row) => {
          const { min, max } = rowLimits(feature, row.key);
          return (
            <div class="size-row" key={row.key} data-testid={`row-${row.key}`}>
              <span class="size-label">{row.label}</span>
              <button
                type="button"
                class="step-btn"
                aria-label={`${row.label} smaller`}
                disabled={row.mm <= min + 1e-6}
                onClick={() => onStep(row.key, -1)}
              >
                <MinusIcon />
              </button>
              <span class="size-value" data-mm={row.mm.toFixed(3)} data-testid={`value-${row.key}`}>
                {formatLength(row.mm, unit, 'kid')}
              </span>
              <button
                type="button"
                class="step-btn"
                aria-label={`${row.label} bigger`}
                disabled={row.mm >= max - 1e-6}
                onClick={() => onStep(row.key, 1)}
              >
                <PlusIcon />
              </button>
            </div>
          );
        })}
      </div>

      <h3>Color</h3>
      <div class="swatches" role="group" aria-label="Color">
        {PALETTE.map((c) => (
          <button
            type="button"
            key={c.id}
            class="swatch"
            style={{ background: c.hex }}
            aria-label={c.name}
            aria-pressed={c.id === color}
            onClick={() => onColor(c.id)}
          />
        ))}
      </div>

      <div class="props-actions">
        <button type="button" class="copy-btn" onClick={onCopy}>
          <CopyIcon size={22} /> Copy
        </button>
        <button type="button" class="remove-btn" onClick={onRemove}>
          <TrashIcon size={22} /> Remove
        </button>
      </div>
    </aside>
  );
}
