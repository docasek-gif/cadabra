// The right-hand panel for the selected shape: Solid/Hole, size rows with − and +,
// colors, Copy and Remove.
import { useEffect, useRef, useState } from 'preact/hooks';
import { PALETTE, colorIdOf } from '../model/colors';
import { MAX_TEXT_LENGTH, cleanText } from '../model/text';
import type { Feature } from '../model/featureTree';
import { rowLimits, sizeRows, type SizeKey } from '../model/geometry';
import { formatLength } from '../model/units';
import type { Unit } from '../state/settings';
import { CopyIcon, MinusIcon, PlusIcon, TrashIcon } from '../components/Icons';
import { isRotated, rotOf, type RotAxis } from '../model/rotation';
import { layDownLabel, shapeName } from './actions';
import { TurnControls, TurnIcon } from './TurnControls';
import { StickIcon } from './StickIcon';

interface Props {
  feature: Feature | null;
  unit: Unit;
  onMode: (m: 'solid' | 'hole') => void;
  onStep: (key: SizeKey, dir: 1 | -1) => void;
  onTurn: (axis: RotAxis, dir: 1 | -1) => void;
  onLayDown: () => void;
  onStraighten: () => void;
  onColor: (id: string) => void;
  onCopy: () => void;
  onRemove: () => void;
  /** New word for a letters shape (already cleaned, never empty). */
  onText: (word: string) => void;
  /** Id of letters just added: their word box takes the keyboard. */
  focusId: string | null;
  /** "Stick" is waiting for a tap on another shape (Polish 1d). */
  sticking?: boolean;
  /** Press "Stick" (pressed again: stop). */
  onStick?: () => void;
}

/** The word box for letters. Keeps what was typed; only a good word reaches the build. */
function WordBox({
  id,
  word,
  focus,
  onText,
}: {
  id: string;
  word: string;
  focus: boolean;
  onText: (w: string) => void;
}) {
  const [typed, setTyped] = useState(word);
  const input = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  // Undo/redo or another change moved the word: show it (unless the child is mid-word).
  useEffect(() => {
    if (!typing.current) setTyped(word);
  }, [word, id]);
  useEffect(() => {
    if (focus) {
      input.current?.focus();
      input.current?.select();
    }
  }, [focus, id]);
  const c = cleanText(typed);
  const note =
    c.text === ''
      ? 'Type some letters!'
      : c.droppedSymbols
        ? "Some pictures and symbols can't be made into letters."
        : c.tooLong
          ? `That's long! Letters stop at ${MAX_TEXT_LENGTH}.`
          : '';
  return (
    <div class="word-box">
      <label for="word-input">Word</label>
      <input
        id="word-input"
        ref={input}
        data-testid="word-input"
        type="text"
        value={typed}
        autoComplete="off"
        autoCapitalize="off"
        spellcheck={false}
        enterKeyHint="done"
        onFocus={() => (typing.current = true)}
        onBlur={() => {
          typing.current = false;
          setTyped(c.text || word);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onInput={(e) => {
          const raw = e.currentTarget.value;
          setTyped(raw);
          const cleaned = cleanText(raw).text;
          if (cleaned !== '' && cleaned !== word) onText(cleaned);
        }}
      />
      <p class="word-note" data-testid="word-note" role="status">
        {note}
      </p>
    </div>
  );
}

export function PropertiesPanel({
  feature,
  unit,
  onMode,
  onStep,
  onTurn,
  onLayDown,
  onStraighten,
  onColor,
  onCopy,
  onRemove,
  onText,
  focusId,
  sticking = false,
  onStick,
}: Props) {
  // "Turn" swaps the size rows and colors for the turn rows (the panel keeps its size).
  // Picking another shape closes it again. (Hooks stay above the early return.)
  const [turnFor, setTurnFor] = useState<string | null>(null);
  if (!feature) {
    return (
      <aside class="props props-empty" data-testid="props" aria-label="Shape settings">
        <p>Tap a shape to change it.</p>
        <p class="props-sub">Or pick one from the left to add it.</p>
      </aside>
    );
  }
  const color = colorIdOf(feature);
  const turning = turnFor === feature.id;
  const rot = rotOf(feature) ?? { x: 0, y: 0, z: 0 };
  return (
    <aside class="props" data-testid="props" aria-label="Shape settings">
      <div class="props-head">
        <h2 data-testid="props-name">{shapeName(feature)}</h2>
        {onStick && (
          <button
            type="button"
            class="turn-btn stick-btn"
            aria-label="Stick to a face"
            aria-pressed={sticking}
            data-testid="stick-button"
            onClick={onStick}
          >
            <StickIcon size={26} />
            <span>Stick</span>
          </button>
        )}
        <button
          type="button"
          class={`turn-btn ${isRotated(feature) ? 'turned' : ''}`}
          aria-label="Turn"
          aria-pressed={turning}
          data-testid="turn-button"
          onClick={() => setTurnFor(turning ? null : feature.id)}
        >
          <TurnIcon size={26} />
          <span>Turn</span>
        </button>
      </div>

      {feature.kind === 'text' && (
        <WordBox
          id={feature.id}
          word={feature.text}
          focus={focusId === feature.id}
          onText={onText}
        />
      )}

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

      {turning && (
        <TurnControls
          rot={rot}
          layLabel={layDownLabel(feature)}
          onTurn={onTurn}
          onLayDown={onLayDown}
          onStraighten={onStraighten}
          onDone={() => setTurnFor(null)}
        />
      )}

      {!turning && (
        <SizesAndColors
          feature={feature}
          unit={unit}
          color={color}
          onStep={onStep}
          onColor={onColor}
        />
      )}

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

function SizesAndColors({
  feature,
  unit,
  color,
  onStep,
  onColor,
}: {
  feature: Feature;
  unit: Unit;
  color: string;
  onStep: (key: SizeKey, dir: 1 | -1) => void;
  onColor: (id: string) => void;
}) {
  return (
    <>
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
    </>
  );
}
