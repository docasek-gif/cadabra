// Milestone 11, in the sketch panel: the constraints of the picked line (or two lines), the
// buttons that add them, the angle to type, and the list of every constraint in the sketch.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  CON_LABELS,
  conOn,
  degText,
  formatAngle,
  parseAngle,
  whyAngle,
  type ConKind,
} from '../model/sketchCons';
import { entityName } from '../model/sketchNames';
import { angleNow, isRuleKind } from '../model/sketchRules';
import type { SketchItem, SkConstraint } from '../model/teenTypes';
import { ConIcon } from './TeenIcons';

/** What two lines are being picked for. */
export type PairKind = 'par' | 'perp' | 'eq' | 'ang';

const HINTS: Record<ConKind, string> = {
  h: 'keep it flat',
  v: 'keep it upright',
  par: 'same direction',
  perp: 'square, 90°',
  eq: 'same length',
  ang: 'type degrees',
};

const known = (c: SkConstraint): c is SkConstraint & { t: ConKind } =>
  c.t === 'h' || c.t === 'v' || isRuleKind(c.t);

export interface ConActions {
  onAdd: (t: Exclude<ConKind, 'ang'>) => void;
  /** One line is picked and this needs two: the next tapped line is the other one. */
  onPair: (t: PairKind) => void;
  onAngle: (deg: number) => void;
  onRemove: (id: string) => void;
}

function AngleRow({
  sketch,
  e,
  f,
  autoFocus,
  onAngle,
  onRemove,
}: {
  sketch: SketchItem;
  e: string;
  f?: string;
  autoFocus: boolean;
  onAngle: (deg: number) => void;
  onRemove: (id: string) => void;
}) {
  const con = conOn(sketch, 'ang', e, f);
  const why = con ? null : whyAngle(sketch, e, f);
  const shown = formatAngle(con?.v ?? angleNow(sketch, e, f)?.deg ?? 0);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // The angle changed (another size moved it): show the new one. Typing is never overwritten.
  const last = useRef(shown);
  useEffect(() => {
    if (last.current === shown) return;
    last.current = shown;
    setText(shown);
    setBad(false);
  }, [shown]);
  useLayoutEffect(() => {
    if (!autoFocus) return;
    input.current?.focus();
    input.current?.select();
  }, [autoFocus, e, f]);
  const apply = () => {
    const deg = parseAngle(text);
    setBad(deg === null);
    if (deg !== null) onAngle(deg);
    return deg !== null;
  };
  const label = f ? 'Angle between' : 'Angle from flat';
  return (
    <div class={`size-row state-${con ? 'set' : why ? 'fixed' : 'free'}`}>
      <label>
        <span class="size-label">{label}</span>
        <span class="size-input">
          <input
            ref={input}
            value={text}
            inputMode="decimal"
            disabled={why !== null}
            aria-invalid={bad}
            aria-label={label}
            data-testid="con-angle"
            onInput={(ev) => setText(ev.currentTarget.value)}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter') {
                ev.preventDefault();
                if (apply()) ev.currentTarget.blur();
              } else if (ev.key === 'Escape') ev.currentTarget.blur();
            }}
          />
          <span class="unit">°</span>
        </span>
      </label>
      {!why && (
        <span class="con-act">
          <button type="button" class="panel-btn" onClick={apply}>
            {con ? 'Change' : 'Set'}
          </button>
          {con && (
            <button
              type="button"
              class="panel-btn"
              aria-label={`Remove ${label}`}
              onClick={() => onRemove(con.id)}
            >
              Remove
            </button>
          )}
        </span>
      )}
      {bad && <span class="size-bad">Type degrees, like 60 or 22.5.</span>}
      {why && (
        <span class="size-why" data-testid="angle-why">
          {why}
        </span>
      )}
    </div>
  );
}

/** For the picked line, or the two picked lines. */
export function ConstraintCard({
  sketch,
  lines,
  waiting,
  focusAngle,
  act,
}: {
  sketch: SketchItem;
  lines: [string] | [string, string];
  waiting: PairKind | null;
  focusAngle: boolean;
  act: ConActions;
}) {
  const [e, f] = lines;
  const flat = !f && (conOn(sketch, 'h', e) ?? conOn(sketch, 'v', e));
  const button = (t: ConKind) => {
    const pair = t !== 'h' && t !== 'v';
    const on = pair && !f ? undefined : conOn(sketch, t, e, pair ? f : undefined);
    const wait = pair && !f && waiting === t;
    return (
      <button
        type="button"
        key={t}
        class="con-btn"
        aria-pressed={!!on || wait}
        data-testid={`con-${t}`}
        onClick={() => {
          if (on) act.onRemove(on.id);
          else if (pair && !f) act.onPair(t);
          else if (t !== 'ang') act.onAdd(t);
        }}
      >
        <ConIcon t={t} />
        <span>
          {CON_LABELS[t]}
          {pair && !f ? '…' : ''}
        </span>
        <small>{HINTS[t]}</small>
      </button>
    );
  };
  return (
    <section class="panel-card con-card" data-testid="con-card">
      <h3>{f ? `${entityName(sketch, e)} + ${entityName(sketch, f)}` : 'Constraints'}</h3>
      {waiting && !f ? (
        <p class="con-wait" role="status">
          Now tap the other line.
        </p>
      ) : null}
      <div class="con-grid">
        {(f
          ? (['par', 'perp', 'eq'] as const)
          : (['h', 'v', 'par', 'perp', 'eq', 'ang'] as const)
        ).map(button)}
      </div>
      {!flat && (
        <AngleRow
          key={`${e}|${f ?? ''}`}
          sketch={sketch}
          e={e}
          f={f}
          autoFocus={focusAngle}
          onAngle={act.onAngle}
          onRemove={act.onRemove}
        />
      )}
    </section>
  );
}

/** Every constraint of the sketch: tap one to see its lines, or take it away. */
export function ConstraintList({
  sketch,
  onPick,
  onRemove,
}: {
  sketch: SketchItem;
  onPick: (c: SkConstraint) => void;
  onRemove: (id: string) => void;
}) {
  const cons = sketch.cons.filter(known);
  if (cons.length === 0) return null;
  return (
    <section class="dim-list con-list" data-testid="con-list">
      <h3>Constraints</h3>
      <ul>
        {cons.map((c) => {
          const what = c.t === 'ang' ? degText(c.v ?? 0) : CON_LABELS[c.t];
          const on = [c.e, c.f].filter((x) => x !== undefined).map((x) => entityName(sketch, x));
          return (
            <li key={c.id} data-testid={`con-row-${c.id}`}>
              <button type="button" class="dim-item" onClick={() => onPick(c)}>
                <ConIcon t={c.t} size={20} />
                <span class="con-what">
                  <strong>{what}</strong>
                  <span>{on.join(' + ')}</span>
                </span>
              </button>
              <button
                type="button"
                class="con-x"
                aria-label={`Remove ${what} on ${on.join(' and ')}`}
                onClick={() => onRemove(c.id)}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
