// The right panel while a sketch is open: what is still missing, the sizes of what is picked
// (type a number, press Enter), and every size the sketch has.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { NewDim } from '../model/sketchEdit';
import { looseAngles } from '../model/sketchCons';
import type { SketchStatus } from '../model/sketchSolve';
import type { SketchItem, SkConstraint } from '../model/teenTypes';
import { formatPlain, parseLength } from '../model/units';
import type { Unit } from '../state/settings';
import { ConstraintCard, ConstraintList, type ConActions, type PairKind } from './ConstraintCard';
import type { DimAsk, Pick } from './SketchInteraction';
import { dimAbout, dimRows, dimText, entityName, pointName, type DimRow } from './sizes';

interface Props {
  sketch: SketchItem;
  status: SketchStatus;
  ask: DimAsk | null;
  selection: Pick;
  unit: Unit;
  note: string | null;
  /** Typed value in mm (already divided by the row's factor). */
  onSet: (target: NewDim, mm: number) => void;
  onRemoveDim: (id: string) => void;
  onAsk: (ask: DimAsk) => void;
  onDelete: () => void;
  onFinish: () => void;
  where: string;
  /** Shown while the Line tool is drawing (Fix 1). */
  drawLength?: DrawLength | null;
  /** Milestone 11: constraints. */
  con: ConActions & {
    waiting: PairKind | null;
    focusAngle: boolean;
    /** The Constrain tool is on. */
    tool: boolean;
    onPick: (c: SkConstraint) => void;
  };
}

function SizeRow({
  row,
  unit,
  autoFocus,
  onSet,
  onRemove,
}: {
  row: DimRow;
  unit: Unit;
  autoFocus: boolean;
  onSet: (mm: number) => void;
  onRemove: () => void;
}) {
  const shown = formatPlain(row.value, unit);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // When the sketch changes the value (another size moved it), show the new value. Only on a
  // real change, so what the teen is typing is never overwritten.
  const lastShown = useRef(`${shown}|${row.state}`);
  useEffect(() => {
    const now = `${shown}|${row.state}`;
    if (now === lastShown.current) return;
    lastShown.current = now;
    setText(shown);
    setBad(false);
  }, [shown, row.state]);
  useLayoutEffect(() => {
    if (autoFocus) {
      input.current?.focus();
      input.current?.select();
    }
  }, [autoFocus, row.label]);
  const apply = () => {
    const mm = parseLength(text, unit);
    if (mm === null || !(mm > 0)) {
      setBad(true);
      return false;
    }
    setBad(false);
    onSet(mm / row.factor);
    return true;
  };
  const fixed = row.state === 'fixed';
  return (
    <div class={`size-row state-${row.state}`}>
      <label>
        <span class="size-label">{row.label}</span>
        <span class="size-input">
          <input
            ref={input}
            value={text}
            inputMode="decimal"
            disabled={fixed}
            aria-invalid={bad}
            aria-label={row.label}
            data-testid={`size-${row.target.t}`}
            onInput={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                // Done typing: give the keys back to the tools (L, R, C, D…).
                if (apply()) e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.currentTarget.blur();
              }
            }}
          />
          <span class="unit">{unit}</span>
        </span>
      </label>
      <span class="size-state">
        {row.state === 'set' && 'set'}
        {row.state === 'fixed' && 'fixed by the other sizes'}
        {row.state === 'free' && (
          <button type="button" class="link-btn" onClick={apply}>
            Set
          </button>
        )}
        {row.state === 'set' && (
          <>
            {' · '}
            <button type="button" class="link-btn" onClick={apply}>
              Change
            </button>
            {' · '}
            <button
              type="button"
              class="link-btn"
              aria-label={`Remove ${row.label}`}
              onClick={onRemove}
            >
              Remove
            </button>
          </>
        )}
      </span>
      {bad && <span class="size-bad">Type a number, like 0.875 or 22 mm.</span>}
      {row.why && (
        <span class="size-why" data-testid="size-why">
          {row.why}
        </span>
      )}
    </div>
  );
}

/** Fix 1: while a line is being drawn, its length can be typed before its end is placed. */
export interface DrawLength {
  text: string;
  /** The rubber band's length now (mm), shown greyed in the empty box. */
  live: number | null;
  bad: boolean;
  inputRef: preact.RefObject<HTMLInputElement | null>;
  onText: (t: string) => void;
  /** Enter: place the line now (true), or keep the length for the next click (false). */
  onEnter: () => void;
  onClear: () => void;
}

function DrawLengthCard({ d, unit }: { d: DrawLength; unit: Unit }) {
  return (
    <section class="panel-card draw-length" data-testid="draw-length-card">
      <h3>Next line</h3>
      <div class="size-row">
        <label>
          <span class="size-label">Length</span>
          <span class="size-input">
            <input
              ref={d.inputRef}
              value={d.text}
              inputMode="decimal"
              placeholder={d.live !== null ? formatPlain(d.live, unit) : ''}
              aria-label="Length of the next line"
              aria-invalid={d.bad}
              data-testid="draw-length"
              onInput={(e) => d.onText(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  d.onEnter();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  d.onClear();
                  e.currentTarget.blur();
                }
              }}
            />
            <span class="unit">{unit}</span>
          </span>
        </label>
        {d.bad && <span class="size-bad">Type a number, like 0.875 or 22 mm.</span>}
      </div>
      <p class="hint">
        Type a length, then click where the line goes (or press Enter). Or just click to place its
        end.
      </p>
    </section>
  );
}

export function SketchPanel({
  sketch,
  status,
  ask,
  selection,
  unit,
  note,
  onSet,
  onRemoveDim,
  onAsk,
  onDelete,
  onFinish,
  where,
  drawLength,
  con,
}: Props) {
  const rows = ask ? dimRows(sketch, ask) : [];
  const title =
    ask?.kind === 'entity'
      ? entityName(sketch, ask.id)
      : ask
        ? `${pointName(sketch, ask.a)} → ${pointName(sketch, ask.b)}`
        : null;
  const isLine = (id: string | undefined) =>
    id !== undefined && sketch.entities.some((e) => e.id === id && e.t === 'line');
  const picked = selection && 'entity' in selection ? selection : null;
  const lines: [string] | [string, string] | null =
    picked && isLine(picked.entity)
      ? isLine(picked.more)
        ? [picked.entity, picked.more!]
        : [picked.entity]
      : null;
  const loose = useMemo(
    () => (status.missing === 0 ? looseAngles(sketch) : 0),
    [sketch, status.missing],
  );
  const firstFree = rows.findIndex((r) => r.state !== 'fixed');
  return (
    <aside class="side-panel" aria-label="Sketch" data-testid="sketch-panel">
      <h2>
        {sketch.name} <span class="muted">· {where}</span>
      </h2>
      <p
        class={`sketch-status ${status.missing === 0 ? 'ok' : 'missing'}`}
        data-testid="sketch-status"
      >
        <span class="dot" aria-hidden="true" />
        {sketch.entities.length === 0
          ? 'Empty sketch · draw with the tools above'
          : status.missing === 0
            ? 'Fully sized'
            : `${status.missing} size${status.missing === 1 ? '' : 's'} missing`}
      </p>

      {loose > 0 && sketch.entities.length > 0 && (
        <p class="hint" data-testid="loose-angles">
          {loose === 1 ? '1 angle is' : `${loose} angles are`} as drawn. Pick a line (or two) to set
          one.
        </p>
      )}

      {drawLength && <DrawLengthCard d={drawLength} unit={unit} />}

      {title && (
        <section class="panel-card" data-testid="size-card">
          <h3>{title}</h3>
          {rows.map((r, i) => (
            <SizeRow
              key={`${title}-${r.label}`}
              row={r}
              unit={unit}
              autoFocus={i === firstFree}
              onSet={(mm) => onSet(r.target, mm)}
              onRemove={() => r.dimId && onRemoveDim(r.dimId)}
            />
          ))}
          {ask?.kind === 'points' && (
            <p class="hint">Sizes between points are measured straight across and straight up.</p>
          )}
        </section>
      )}

      {note && (
        <p class="panel-note" role="alert" data-testid="sketch-note">
          {note}
        </p>
      )}

      {lines && !drawLength ? (
        <ConstraintCard
          sketch={sketch}
          lines={lines}
          waiting={con.waiting}
          focusAngle={con.focusAngle}
          act={con}
        />
      ) : (
        con.tool && (
          <section class="panel-card con-card" data-testid="con-start">
            <h3>Constrain</h3>
            <p class="hint">
              Tap a line to keep it flat, upright or at an angle. Tap a second line to keep the two
              parallel, square (90°), the same length, or at an angle.
            </p>
          </section>
        )
      )}

      {picked && !picked.more && (
        <button
          type="button"
          class="panel-btn danger"
          onClick={onDelete}
          data-testid="delete-entity"
        >
          Delete {entityName(sketch, picked.entity)}
        </button>
      )}

      {sketch.dims.length > 0 && (
        <section class="dim-list">
          <h3>Sizes</h3>
          <ul>
            {sketch.dims.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  class="dim-item"
                  onClick={() =>
                    onAsk(
                      d.t === 'len' || d.t === 'r'
                        ? { kind: 'entity', id: d.e }
                        : { kind: 'points', a: d.a, b: d.b },
                    )
                  }
                >
                  <span>{dimAbout(sketch, d)}</span>
                  <strong>{dimText(sketch, d, unit)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConstraintList sketch={sketch} onPick={con.onPick} onRemove={con.onRemove} />

      <p class="hint">
        {status.hint
          ? `Next: ${status.hint}. Pick a line or circle (or two points) to size it.`
          : 'Click to place points. A line keeps going until you click its first point, double-click, or press Esc.'}
      </p>
      <div class="panel-foot">
        <button
          type="button"
          class="panel-btn primary"
          onClick={onFinish}
          data-testid="finish-sketch-panel"
        >
          Finish sketch
        </button>
      </div>
    </aside>
  );
}
