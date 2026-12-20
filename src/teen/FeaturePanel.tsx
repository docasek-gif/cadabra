// The right panel for a feature: a new one (Cancel / OK) or one picked in the tree (its
// numbers change the part right away while the panel is open; OK keeps them).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { FeatureTree } from '../model/featureTree';
import { sketchesBefore, teenItems } from '../model/teenTree';
import {
  AXIS_X,
  AXIS_Y,
  type CutItem,
  type ExtrudeItem,
  type RevolveItem,
  type SketchItem,
  type TeenFeature,
} from '../model/teenTypes';
import { formatPlain, parseLength } from '../model/units';
import type { Unit } from '../state/settings';
import { entityName } from './sizes';

export const KIND_TITLE: Record<TeenFeature['kind'], string> = {
  extrude: 'Extrude',
  cut: 'Cut',
  revolve: 'Revolve',
};
export const KIND_HINT: Record<TeenFeature['kind'], string> = {
  extrude: 'pull a sketch into 3D',
  cut: 'take material away',
  revolve: 'spin a sketch around a line',
};

interface Props {
  tree: FeatureTree;
  draft: TeenFeature;
  isNew: boolean;
  unit: Unit;
  /** The engine's message for this feature, if it failed. */
  error: string | null;
  onChange: (f: TeenFeature) => void;
  onOk: () => void;
  onCancel: () => void;
  onDelete?: () => void;
  onRename?: (name: string) => void;
  onSuppress?: (off: boolean) => void;
}

function LengthField({
  label,
  hint,
  mm,
  unit,
  testId,
  onMm,
}: {
  label: string;
  hint: string;
  mm: number;
  unit: Unit;
  testId: string;
  onMm: (mm: number) => void;
}) {
  const shown = formatPlain(mm, unit);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  // Follow outside changes (units, undo) without overwriting what is being typed.
  const lastShown = useRef(shown);
  useEffect(() => {
    if (shown === lastShown.current) return;
    lastShown.current = shown;
    setText((t) => {
      const v = parseLength(t, unit);
      return v !== null && Math.abs(v - mm) < 1e-6 ? t : shown;
    });
  }, [shown]);
  return (
    <label class="field">
      <span>
        <strong>{label}</strong> <span class="muted">({hint})</span>
      </span>
      <span class="size-input">
        <input
          value={text}
          inputMode="decimal"
          aria-label={label}
          aria-invalid={bad}
          data-testid={testId}
          onInput={(e) => {
            const t = e.currentTarget.value;
            setText(t);
            const v = parseLength(t, unit);
            setBad(v === null || !(v > 0));
            if (v !== null && v > 0) onMm(v);
          }}
        />
        <span class="unit">{unit}</span>
      </span>
      {bad && <span class="size-bad">Type a number, like 0.5 or 12 mm.</span>}
    </label>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
}) {
  return (
    <div class="field">
      <strong>{label}</strong>
      <div class="choice" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button
            type="button"
            key={v}
            aria-pressed={value === v}
            onClick={() => onPick(v)}
            data-testid={`choice-${v}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FeaturePanel({
  tree,
  draft,
  isNew,
  unit,
  error,
  onChange,
  onOk,
  onCancel,
  onDelete,
  onRename,
  onSuppress,
}: Props) {
  const items = teenItems(tree);
  const at = items.findIndex((x) => x.id === draft.id);
  const sketches = sketchesBefore(tree, at < 0 ? items.length : at);
  const sketch: SketchItem | undefined = sketches.find((s) => s.id === draft.sketch);
  const [angleText, setAngleText] = useState(
    draft.kind === 'revolve' ? String(draft.angle) : '360',
  );

  const extrude = (d: ExtrudeItem) => (
    <>
      <LengthField
        label="Depth"
        hint="how far it pulls"
        mm={d.depth}
        unit={unit}
        testId="depth"
        onMm={(depth) => onChange({ ...d, depth })}
      />
      <Choice
        label="Direction"
        value={d.both ? 'both' : d.flip ? 'flip' : 'one'}
        options={[
          ['one', 'Out of the plane'],
          ['flip', 'The other way'],
          ['both', 'Both sides'],
        ]}
        onPick={(v) => {
          const next: ExtrudeItem = { ...d };
          delete next.both;
          delete next.flip;
          if (v === 'both') next.both = true;
          if (v === 'flip') next.flip = true;
          onChange(next);
        }}
      />
    </>
  );
  const cut = (d: CutItem) => (
    <>
      <Choice
        label="Direction"
        value={d.through ? 'through' : d.flip ? 'up' : 'down'}
        options={[
          ['down', 'Down into part'],
          ['through', 'Through all'],
          ['up', 'The other way'],
        ]}
        onPick={(v) => {
          const next: CutItem = { ...d, through: v === 'through' };
          delete next.flip;
          if (v === 'up') next.flip = true;
          onChange(next);
        }}
      />
      {!d.through && (
        <LengthField
          label="Depth"
          hint="how deep the cut goes"
          mm={d.depth}
          unit={unit}
          testId="depth"
          onMm={(depth) => onChange({ ...d, depth })}
        />
      )}
    </>
  );
  const revolve = (d: RevolveItem) => {
    const lines = sketch?.entities.filter((e) => e.t === 'line') ?? [];
    return (
      <>
        <label class="field">
          <strong>Axis</strong> <span class="muted">(the line it spins around)</span>
          <select
            value={d.axis}
            data-testid="axis"
            onChange={(e) => onChange({ ...d, axis: e.currentTarget.value })}
          >
            <option value={AXIS_Y}>The sketch's up/down axis</option>
            <option value={AXIS_X}>The sketch's across axis</option>
            {sketch &&
              lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {entityName(sketch, l.id)}
                </option>
              ))}
          </select>
        </label>
        <label class="field">
          <span>
            <strong>Angle</strong> <span class="muted">(360° is a full turn)</span>
          </span>
          <span class="size-input">
            <input
              value={angleText}
              inputMode="decimal"
              aria-label="Angle"
              data-testid="angle"
              onInput={(e) => {
                const t = e.currentTarget.value;
                setAngleText(t);
                const v = Number(t.replace(',', '.').replace('°', '').trim());
                if (t.trim() !== '' && Number.isFinite(v)) onChange({ ...d, angle: v });
              }}
            />
            <span class="unit">°</span>
          </span>
        </label>
      </>
    );
  };

  return (
    <aside class="side-panel" aria-label={draft.name} data-testid="feature-panel">
      <h2>
        {isNew ? 'Next step: ' : ''}
        {draft.name}
      </h2>
      <p class="muted kind-hint">
        {KIND_TITLE[draft.kind]} ({KIND_HINT[draft.kind]})
      </p>
      <label class="field">
        <strong>Sketch</strong>
        <select
          value={draft.sketch}
          data-testid="feature-sketch"
          onChange={(e) => onChange({ ...draft, sketch: e.currentTarget.value })}
        >
          {!sketch && <option value={draft.sketch}>(missing sketch)</option>}
          {sketches.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {draft.kind === 'extrude' && extrude(draft)}
      {draft.kind === 'cut' && cut(draft)}
      {draft.kind === 'revolve' && revolve(draft)}

      {error && (
        <div class="fail-box" role="alert" data-testid="feature-error">
          <strong>This step can't be built</strong>
          <p>{error}</p>
        </div>
      )}

      {!isNew && (
        <section class="item-tools">
          {onRename && (
            <label class="field">
              <strong>Name</strong>
              <input
                defaultValue={draft.name}
                maxLength={30}
                data-testid="item-name"
                onChange={(e) => onRename(e.currentTarget.value)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
            </label>
          )}
          <div class="row-btns">
            {onSuppress && (
              <button
                type="button"
                class="panel-btn"
                aria-pressed={draft.suppressed === true}
                onClick={() => onSuppress(!draft.suppressed)}
                data-testid="suppress"
              >
                {draft.suppressed ? 'Switch on' : 'Switch off'}
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                class="panel-btn danger"
                onClick={onDelete}
                data-testid="delete-item"
              >
                Delete
              </button>
            )}
          </div>
        </section>
      )}

      <div class="panel-foot two">
        <button type="button" class="panel-btn" onClick={onCancel} data-testid="feature-cancel">
          Cancel
        </button>
        <button type="button" class="panel-btn primary" onClick={onOk} data-testid="feature-ok">
          OK
        </button>
      </div>
    </aside>
  );
}
