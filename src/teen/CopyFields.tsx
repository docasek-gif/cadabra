// Milestone 9b: the panel's boxes and buttons for a hole, a pattern (line or grid), a circular
// pattern and a mirror.
import { TOWARD } from '../model/copies';
import type { FaceNow } from '../model/placing';
import { isCopyFeature } from '../model/teenTree';
import type {
  CircularItem,
  CopyFeature,
  HoleItem,
  MirrorItem,
  PatternItem,
  RowStep,
  TeenFeature,
  TeenItem,
  Toward,
  V3,
} from '../model/teenTypes';
import type { Unit } from '../state/settings';
import { AngleField, Choice, CountField, LengthField } from './fields';
import { ItemIcon } from './TeenIcons';

/** What the 3D view and the feature list know that these panels need. */
export interface PlaceInfo {
  status: 'loading' | 'ready' | 'failed';
  /** The face the holes go into, as the part is now. */
  face: FaceNow | null;
  /** The hole whose distances are shown. */
  spot: string | null;
  onSpot: (id: string) => void;
  /** Features that can be repeated here. */
  copyable: TeenItem[];
  /** Said after a tap that couldn't be used. */
  note: string | null;
  /** First guess for the space between copies. */
  gap: (of: string[], to: Toward) => number;
  /** The mirror waits for a tap on a flat face. */
  wantsFace: boolean;
  onWantFace: (on: boolean) => void;
}

interface Of<T> {
  d: T;
  unit: Unit;
  place: PlaceInfo;
  onChange: (f: TeenFeature) => void;
}

export function Notes({ place }: { place: PlaceInfo }) {
  return (
    <>
      {place.status === 'failed' && (
        <p class="panel-note" role="alert" data-testid="place-failed">
          Nothing can be tapped, because the part before this step can't be built. Fix the earlier
          step first.
        </p>
      )}
      {place.note && (
        <p class="panel-note" role="alert" data-testid="place-note">
          {place.note}
        </p>
      )}
    </>
  );
}

const TOP_HINT = {
  none: 'The same width all the way.',
  bore: 'A wide round pocket, so a flat screw head sinks in.',
  sink: 'A slope, for a screw with a cone-shaped head.',
} as const;

export function HoleFields({ d, unit, place, onChange }: Of<HoleItem>) {
  const n = d.at.length;
  const spot = d.at.find((s) => s.id === place.spot) ?? d.at[0];
  const move = (patch: { x?: number; y?: number }) =>
    onChange({ ...d, at: d.at.map((s) => (s === spot ? { ...s, ...patch } : s)) });
  const top = d.top?.t ?? 'none';
  return (
    <>
      <div class="field">
        <strong>{n > 1 ? 'Holes' : 'Place'}</strong>
        <span class={n === 0 ? 'picks-none' : 'muted'} data-testid="hole-status" role="status">
          {n === 0
            ? 'Tap a flat face where the hole goes'
            : 'Tap the face for one more hole, or tap a hole to pick it.'}
        </span>
        {n > 1 && (
          <div class="spot-btns" role="group" aria-label="Pick a hole">
            {d.at.map((s, i) => (
              <button
                type="button"
                key={s.id}
                aria-pressed={s === spot}
                aria-label={`Hole number ${i + 1}`}
                data-testid={`spot-${s.id}`}
                onClick={() => place.onSpot(s.id)}
              >
                {i + 1}
              </button>
            ))}
          </div>
        )}
        {spot && (
          <>
            <div class="two-fields" key={spot.id}>
              <LengthField
                label="Across"
                mm={spot.x}
                unit={unit}
                testId="hole-x"
                anywhere
                onMm={(x) => move({ x })}
              />
              <LengthField
                label="Up"
                mm={spot.y}
                unit={unit}
                testId="hole-y"
                anywhere
                onMm={(y) => move({ y })}
              />
            </div>
            <span class="muted">From the orange cross to the middle of the hole.</span>
          </>
        )}
        {n > 1 && spot && (
          <button
            type="button"
            class="panel-btn"
            data-testid="spot-remove"
            onClick={() => {
              const at = d.at.filter((s) => s !== spot);
              onChange({ ...d, at });
              place.onSpot(at.at(-1)!.id);
            }}
          >
            Remove hole {d.at.indexOf(spot) + 1}
          </button>
        )}
      </div>
      <Notes place={place} />
      <LengthField
        label="Diameter"
        hint="how wide it is"
        mm={d.d}
        unit={unit}
        testId="hole-d"
        onMm={(v) => onChange({ ...d, d: v })}
      />
      <Choice
        label="Depth"
        value={d.through ? 'all' : 'deep'}
        options={[
          ['all', 'Through all'],
          ['deep', 'Set a depth'],
        ]}
        onPick={(v) => onChange({ ...d, through: v === 'all' })}
      />
      {!d.through && (
        <LengthField
          label="How deep"
          mm={d.depth}
          unit={unit}
          testId="hole-depth"
          onMm={(depth) => onChange({ ...d, depth })}
        />
      )}
      <Choice
        label="Screw head"
        value={top}
        options={[
          ['none', 'None'],
          ['bore', 'Counterbore'],
          ['sink', 'Countersink'],
        ]}
        onPick={(t) => {
          const next: HoleItem = { ...d };
          delete next.top;
          const wide = d.top?.d ?? d.d * 2;
          if (t === 'bore') next.top = { t, d: wide, h: d.d };
          if (t === 'sink') next.top = { t, d: wide };
          onChange(next);
        }}
      />
      <span class="muted top-hint">{TOP_HINT[top]}</span>
      {d.top && (
        <div class="two-fields">
          <LengthField
            label="Head width"
            mm={d.top.d}
            unit={unit}
            testId="head-d"
            onMm={(v) => onChange({ ...d, top: { ...d.top!, d: v } })}
          />
          {d.top.t === 'bore' && (
            <LengthField
              label="Head depth"
              mm={d.top.h}
              unit={unit}
              testId="head-h"
              onMm={(h) => d.top?.t === 'bore' && onChange({ ...d, top: { ...d.top, h } })}
            />
          )}
        </div>
      )}
    </>
  );
}

/** The steps to copy, as buttons to press in and out. */
function Sources({
  d,
  place,
  label,
  onChange,
}: {
  d: CopyFeature;
  place: PlaceInfo;
  label: string;
  onChange: (f: TeenFeature) => void;
}) {
  const known = new Set(place.copyable.map((x) => x.id));
  const old = d.of.filter((id) => !known.has(id));
  return (
    <div class="field">
      <strong>{label}</strong>
      <div class="source-list" role="group" aria-label={label}>
        {place.copyable.map((x) => {
          const on = d.of.includes(x.id);
          return (
            <button
              type="button"
              key={x.id}
              aria-pressed={on}
              data-testid={`copy-${x.id}`}
              onClick={() =>
                onChange({
                  ...d,
                  // In list order, whatever order they were pressed in.
                  of: place.copyable
                    .filter((y) => (y.id === x.id ? !on : d.of.includes(y.id)))
                    .map((y) => y.id),
                })
              }
            >
              <ItemIcon kind={x.kind} />
              <span>{x.name}</span>
              <span class="tick" aria-hidden="true">
                {on ? '✓' : ''}
              </span>
            </button>
          );
        })}
      </div>
      {place.copyable.length === 0 && (
        <span class="muted">There is no step above that can be copied.</span>
      )}
      {d.of.length === 0 && place.copyable.length > 0 && (
        <span class="picks-none">Press the steps to copy</span>
      )}
      {old.length > 0 && (
        <button
          type="button"
          class="panel-btn"
          data-testid="copy-drop"
          onClick={() => onChange({ ...d, of: d.of.filter((id) => known.has(id)) })}
        >
          Drop {old.length === 1 ? 'the one that is' : 'those that are'} gone
        </button>
      )}
    </div>
  );
}

const DIRECTIONS: [Toward, string][] = [
  ['left', 'Left'],
  ['front', 'Front'],
  ['down', 'Down'],
  ['right', 'Right'],
  ['back', 'Back'],
  ['up', 'Up'],
];

function RowFields({
  r,
  second,
  unit,
  onRow,
}: {
  r: RowStep;
  second?: boolean;
  unit: Unit;
  onRow: (r: RowStep) => void;
}) {
  const id = second ? 'row2' : 'row1';
  return (
    <div class="row-fields" data-testid={id}>
      <Choice
        label={second ? 'Then toward' : 'Toward'}
        value={r.to}
        options={DIRECTIONS}
        columns={3}
        onPick={(to) => onRow({ ...r, to })}
      />
      <CountField
        label="How many"
        hint="with the first one"
        value={r.n}
        testId={`${id}-n`}
        onCount={(n) => onRow({ ...r, n })}
      />
      <LengthField
        label="Space"
        hint="from one to the next"
        mm={r.gap}
        unit={unit}
        testId={`${id}-gap`}
        onMm={(gap) => onRow({ ...r, gap })}
      />
    </div>
  );
}

const along = (to: Toward) => TOWARD[to].findIndex((v) => v !== 0);

export function PatternFields({ d, unit, place, onChange }: Of<PatternItem>) {
  return (
    <>
      <Sources d={d} place={place} label="What to repeat" onChange={onChange} />
      <RowFields r={d.a} unit={unit} onRow={(a) => onChange({ ...d, a })} />
      <button
        type="button"
        class="panel-btn"
        aria-pressed={!!d.b}
        data-testid="grid"
        onClick={() => {
          const next: PatternItem = { ...d };
          delete next.b;
          const to: Toward = along(d.a.to) === 1 ? 'right' : 'back';
          if (!d.b) next.b = { to, n: 2, gap: place.gap(d.of, to) };
          onChange(next);
        }}
      >
        {d.b ? 'Back to one line' : 'Make it a grid'}
      </button>
      {d.b && <RowFields r={d.b} second unit={unit} onRow={(b) => onChange({ ...d, b })} />}
    </>
  );
}

const AXES = {
  up: { x: [0, 0, 1], label: 'Up–down', names: ['Middle, across', 'Middle, back'], at: [0, 1] },
  side: { x: [1, 0, 0], label: 'Left–right', names: ['Middle, back', 'Middle, up'], at: [1, 2] },
  front: {
    x: [0, 1, 0],
    label: 'Front–back',
    names: ['Middle, across', 'Middle, up'],
    at: [0, 2],
  },
} as const;
type AxisName = keyof typeof AXES;

export function CircularFields({ d, unit, place, onChange }: Of<CircularItem>) {
  const picked = (d.axis.s?.length ?? 0) > 0;
  const name =
    (Object.keys(AXES) as AxisName[]).find((k) =>
      AXES[k].x.every((v, i) => Math.abs(Math.abs(d.axis.x[i]!) - v) < 1e-6),
    ) ?? null;
  const typed = !picked && name ? AXES[name] : null;
  return (
    <>
      <Sources d={d} place={place} label="What to repeat" onChange={onChange} />
      <div class="field">
        <strong>Turn around</strong>
        {picked ? (
          <div class="picks-row">
            <span data-testid="axis-picked" role="status">
              The round side you tapped
            </span>
            <button
              type="button"
              class="panel-btn"
              data-testid="axis-type"
              onClick={() => onChange({ ...d, axis: { o: d.axis.o, x: d.axis.x } })}
            >
              Type it
            </button>
          </div>
        ) : (
          <span class="picks-none">Tap a round side, or set the line here</span>
        )}
      </div>
      <Notes place={place} />
      {!picked && (
        <Choice
          label="Which way the line goes"
          value={name ?? 'none'}
          options={(Object.keys(AXES) as AxisName[]).map((k) => [k, AXES[k].label])}
          onPick={(k) =>
            k !== 'none' && onChange({ ...d, axis: { o: d.axis.o, x: [...AXES[k].x] as V3 } })
          }
        />
      )}
      {typed && (
        <div class="two-fields" key={name}>
          {([0, 1] as const).map((i) => (
            <LengthField
              key={i}
              label={typed.names[i]}
              mm={d.axis.o[typed.at[i]]}
              unit={unit}
              testId={`axis-${i}`}
              anywhere
              onMm={(v) => {
                const o: V3 = [...d.axis.o];
                o[typed.at[i]] = v;
                onChange({ ...d, axis: { o, x: d.axis.x } });
              }}
            />
          ))}
        </div>
      )}
      <CountField
        label="How many"
        hint="with the first one"
        value={d.n}
        testId="circular-n"
        onCount={(n) => onChange({ ...d, n })}
      />
      <AngleField
        label="Angle"
        hint="360° is all the way round"
        value={d.angle}
        testId="circular-angle"
        onDegrees={(angle) => onChange({ ...d, angle })}
      />
    </>
  );
}

export function MirrorFields({ d, place, onChange }: Omit<Of<MirrorItem>, 'unit'>) {
  const across = place.wantsFace || 'face' in d.plane ? 'face' : d.plane.base;
  return (
    <>
      <Choice
        label="What to mirror"
        value={d.whole ? 'whole' : 'steps'}
        options={[
          ['whole', 'Whole part'],
          ['steps', 'Some steps'],
        ]}
        onPick={(v) => {
          const next: MirrorItem = { ...d };
          delete next.whole;
          if (v === 'whole') next.whole = true;
          onChange(next);
        }}
      />
      {!d.whole && <Sources d={d} place={place} label="Steps to mirror" onChange={onChange} />}
      <Choice
        label="Mirror across"
        value={across}
        options={[
          ['right', 'Right plane'],
          ['front', 'Front plane'],
          ['top', 'Top plane'],
          ['face', 'A flat face'],
        ]}
        onPick={(v) => {
          place.onWantFace(v === 'face');
          if (v !== 'face') onChange({ ...d, plane: { base: v } });
        }}
      />
      {across === 'face' && (
        <span
          class={place.wantsFace ? 'picks-none' : 'muted'}
          role="status"
          data-testid="mirror-face"
        >
          {place.wantsFace ? 'Tap a flat face of the part' : 'Tap another face to change it.'}
        </span>
      )}
      <Notes place={place} />
    </>
  );
}

/** Is there something it can't do without that hasn't been picked yet? */
export const nothingPicked = (f: TeenFeature): boolean =>
  f.kind === 'hole'
    ? !f.face || f.at.length === 0
    : f.kind === 'text'
      ? !f.on
      : isCopyFeature(f) && !(f.kind === 'mirror' && f.whole) && f.of.length === 0;
