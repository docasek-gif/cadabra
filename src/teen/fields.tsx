// The boxes and buttons the feature panels are made of.
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatPlain, parseLength } from '../model/units';
import type { Unit } from '../state/settings';

export function LengthField({
  label,
  hint,
  mm,
  unit,
  testId,
  anywhere = false,
  onMm,
}: {
  label: string;
  hint?: string;
  mm: number;
  unit: Unit;
  testId: string;
  /** A place, not a size: 0 and less are fine. */
  anywhere?: boolean;
  onMm: (mm: number) => void;
}) {
  const shown = formatPlain(mm, unit);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  const usable = (v: number | null): v is number => v !== null && (anywhere || v > 0);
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
        <strong>{label}</strong> {hint && <span class="muted">({hint})</span>}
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
            setBad(!usable(v));
            if (usable(v)) onMm(v);
          }}
        />
        <span class="unit">{unit}</span>
      </span>
      {bad && <span class="size-bad">Type a number, like 0.5 or 12 mm.</span>}
    </label>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  columns,
  onPick,
}: {
  label: string;
  value: T;
  options: [T, string][];
  /** Fixed columns (otherwise two, or as they fit). */
  columns?: 3;
  onPick: (v: T) => void;
}) {
  return (
    <div class="field">
      <strong>{label}</strong>
      <div class={`choice ${columns ? 'three' : ''}`} role="group" aria-label={label}>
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

/** An angle in degrees; whatever number is typed is passed on (the engine explains bad ones). */
export function AngleField({
  label,
  hint,
  value,
  testId,
  onDegrees,
}: {
  label: string;
  hint: string;
  value: number;
  testId: string;
  onDegrees: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const typed = Number(text.replace(',', '.').replace('°', '').trim());
  useEffect(() => {
    if (typed !== value) setText(String(value)); // changed by something else (a fix-it hint)
  }, [value]);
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
          data-testid={testId}
          onInput={(e) => {
            const t = e.currentTarget.value;
            setText(t);
            const v = Number(t.replace(',', '.').replace('°', '').trim());
            if (t.trim() !== '' && Number.isFinite(v)) onDegrees(v);
          }}
        />
        <span class="unit">°</span>
      </span>
    </label>
  );
}

/** How many: − and + around a number that can be typed too. */
export function CountField({
  label,
  hint,
  value,
  testId,
  onCount,
}: {
  label: string;
  hint: string;
  value: number;
  testId: string;
  onCount: (n: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const set = (n: number) => {
    setText(String(n));
    onCount(n);
  };
  const typed = /^\d{1,6}$/.test(text.trim()) ? Number(text) : null;
  useEffect(() => {
    if (typed !== value) setText(String(value)); // changed by something else (a fix-it hint)
  }, [value]);
  return (
    <div class="field">
      <span>
        <strong>{label}</strong> <span class="muted">({hint})</span>
      </span>
      <span class="count-input">
        <button
          type="button"
          class="panel-btn"
          aria-label={`${label}: one less`}
          disabled={value <= 2}
          onClick={() => set(Math.max(2, value - 1))}
          data-testid={`${testId}-less`}
        >
          −
        </button>
        <input
          value={text}
          inputMode="numeric"
          aria-label={label}
          aria-invalid={typed === null || typed < 2}
          data-testid={testId}
          onInput={(e) => {
            const t = e.currentTarget.value;
            setText(t);
            if (/^\d{1,6}$/.test(t.trim())) onCount(Number(t));
          }}
        />
        <button
          type="button"
          class="panel-btn"
          aria-label={`${label}: one more`}
          onClick={() => set(value + 1)}
          data-testid={`${testId}-more`}
        >
          +
        </button>
      </span>
      {(typed === null || typed < 2) && (
        <span class="size-bad">Type a whole number, 2 or more.</span>
      )}
    </div>
  );
}
