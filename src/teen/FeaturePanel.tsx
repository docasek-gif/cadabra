// The right panel for a feature: a new one (Cancel / OK) or one picked in the tree (its
// numbers change the part right away while the panel is open; OK keeps them).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { FeatureTree } from '../model/featureTree';
import { pickCount } from '../model/partPicks';
import { isEditFeature, sketchesBefore, teenItems } from '../model/teenTree';
import {
  AXIS_X,
  AXIS_Y,
  type CutItem,
  type EditFeature,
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
  fillet: 'Fillet',
  chamfer: 'Chamfer',
  shell: 'Shell',
};
export const KIND_HINT: Record<TeenFeature['kind'], string> = {
  extrude: 'pull a sketch into 3D',
  cut: 'take material away',
  revolve: 'spin a sketch around a line',
  fillet: 'round the edge',
  chamfer: 'cut the edge at a slant',
  shell: 'hollow it out',
};

/** What is picked for a fillet, chamfer or shell, and how that is going. */
export interface PicksInfo {
  status: 'loading' | 'ready' | 'failed';
  /** Picks that aren't in the part any more. */
  lost: number;
  note: string | null;
  onClear: () => void;
  onDropLost: () => void;
}

const EDIT_SIZE: Record<EditFeature['kind'], [label: string, hint: string]> = {
  fillet: ['Radius', 'how round it gets'],
  chamfer: ['Size', 'how much is cut off'],
  shell: ['Walls', 'how thick they stay'],
};

interface Props {
  tree: FeatureTree;
  draft: TeenFeature;
  isNew: boolean;
  unit: Unit;
  /** The engine's message for this feature, if it failed. */
  error: string | null;
  /** Only for a fillet, chamfer or shell. */
  picks?: PicksInfo | null;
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
  picks,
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
  const edits = isEditFeature(draft);
  const sketch: SketchItem | undefined = edits
    ? undefined
    : sketches.find((s) => s.id === draft.sketch);
  const picked = edits ? pickCount(draft) : 0;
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

  const edit = (d: EditFeature) => {
    const thing = d.kind === 'shell' ? 'face' : 'edge';
    const lost = picks?.lost ?? 0;
    const there = picked - lost;
    const [label, hint] = EDIT_SIZE[d.kind];
    const mm = d.kind === 'fillet' ? d.r : d.kind === 'chamfer' ? d.d : d.t;
    return (
      <>
        <div class="field">
          <strong>{d.kind === 'shell' ? 'Open faces' : 'Edges'}</strong>
          <div class="picks-row">
            <span class={there === 0 ? 'picks-none' : ''} data-testid="picks-count" role="status">
              {there === 0
                ? `Tap ${d.kind === 'shell' ? 'the faces to open' : 'the edges'} on the part`
                : `${there} ${thing}${there === 1 ? '' : 's'} picked`}
            </span>
            {picked > 0 && (
              <button
                type="button"
                class="panel-btn"
                onClick={picks?.onClear}
                data-testid="picks-clear"
              >
                Clear
              </button>
            )}
          </div>
          <span class="muted">
            {d.kind === 'shell'
              ? 'Tap a face again to close it.'
              : 'Tap an edge again to leave it out. Tap a face for all its edges.'}
          </span>
        </div>
        {picks?.status === 'failed' && (
          <p class="panel-note" role="alert" data-testid="picks-failed">
            Nothing can be picked, because the part before this step can't be built. Fix the earlier
            step first.
          </p>
        )}
        {picks?.note && (
          <p class="panel-note" role="alert" data-testid="picks-note">
            {picks.note}
          </p>
        )}
        {lost > 0 && (
          <div class="panel-note" data-testid="picks-lost">
            <p>
              {lost === 1 ? `1 picked ${thing} isn't` : `${lost} picked ${thing}s aren't`} there any
              more. Tap the ones you want now, and drop the old {lost === 1 ? 'one' : 'ones'}.
            </p>
            <button
              type="button"
              class="panel-btn"
              onClick={picks?.onDropLost}
              data-testid="picks-drop"
            >
              Drop {lost === 1 ? 'it' : 'them'}
            </button>
          </div>
        )}
        <LengthField
          label={label}
          hint={hint}
          mm={mm}
          unit={unit}
          testId="edit-size"
          onMm={(v) =>
            onChange(
              d.kind === 'fillet'
                ? { ...d, r: v }
                : d.kind === 'chamfer'
                  ? { ...d, d: v }
                  : { ...d, t: v },
            )
          }
        />
      </>
    );
  };

  return (
    <aside class="side-panel" aria-label={draft.name} data-testid="feature-panel">
      {isNew || !onRename ? (
        <h2>
          {isNew ? 'Next step: ' : ''}
          {draft.name}
        </h2>
      ) : (
        <input
          class="title-input"
          key={draft.id}
          defaultValue={draft.name}
          maxLength={30}
          aria-label="Name"
          title="Rename"
          data-testid="item-name"
          onChange={(e) => onRename(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      )}
      <p class="muted kind-hint">
        {KIND_TITLE[draft.kind]} ({KIND_HINT[draft.kind]})
      </p>
      {!isEditFeature(draft) && (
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
      )}
      {isEditFeature(draft) && edit(draft)}
      {draft.kind === 'extrude' && extrude(draft)}
      {draft.kind === 'cut' && cut(draft)}
      {draft.kind === 'revolve' && revolve(draft)}

      {/* A lost pick has its own note above, with the way to fix it. */}
      {error && !(edits && (picks?.lost ?? 0) > 0) && (
        <div class="fail-box" role="alert" data-testid="feature-error">
          <strong>This step can't be built</strong>
          <p>{error}</p>
        </div>
      )}

      {!isNew && (
        <section class="item-tools">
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
        <button
          type="button"
          class="panel-btn primary"
          onClick={onOk}
          disabled={edits && picked === 0}
          data-testid="feature-ok"
        >
          OK
        </button>
      </div>
    </aside>
  );
}
