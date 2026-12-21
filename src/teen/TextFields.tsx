// Milestone 9c: the panel's boxes and buttons for 3D text.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { QuarterTurn, TeenFeature, TextItem } from '../model/teenTypes';
import { cleanText, MAX_TEXT_LENGTH } from '../model/text';
import type { Unit } from '../state/settings';
import { Notes, type PlaceInfo } from './CopyFields';
import { Choice, LengthField } from './fields';

/** The word: only letters that can be made get through; an empty box keeps the last word. */
function WordField({ word, onWord }: { word: string; onWord: (w: string) => void }) {
  const [typed, setTyped] = useState(word);
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setTyped(word);
  }, [word]);
  const c = cleanText(typed);
  const note =
    c.text === ''
      ? `Type some letters. Until then it stays "${word}".`
      : c.droppedSymbols
        ? "Some symbols can't be made into letters, so they are left out."
        : c.tooLong
          ? `One text holds ${MAX_TEXT_LENGTH} letters. Use another Text for the rest.`
          : null;
  return (
    <label class="field">
      <strong>Text</strong>
      <input
        value={typed}
        autoComplete="off"
        autoCapitalize="off"
        spellcheck={false}
        enterKeyHint="done"
        aria-label="Text"
        data-testid="text-word"
        onFocus={(e) => {
          typing.current = true;
          e.currentTarget.select();
        }}
        onBlur={() => {
          typing.current = false;
          setTyped(c.text || word);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onInput={(e) => {
          const raw = e.currentTarget.value;
          setTyped(raw);
          const clean = cleanText(raw).text;
          if (clean !== '' && clean !== word) onWord(clean);
        }}
      />
      {note && (
        <span class="size-bad" role="status" data-testid="text-note">
          {note}
        </span>
      )}
    </label>
  );
}

const TURNS: [string, string][] = [
  ['0', 'Straight'],
  ['90', '90° left'],
  ['180', 'Half turn'],
  ['270', '90° right'],
];

export function TextFields({
  d,
  unit,
  place,
  onChange,
}: {
  d: TextItem;
  unit: Unit;
  place: PlaceInfo;
  onChange: (f: TeenFeature) => void;
}) {
  const where = !d.on || 'face' in d.on ? 'face' : d.on.base;
  return (
    <>
      <WordField word={d.text} onWord={(text) => onChange({ ...d, text })} />
      <Choice
        label="Letters"
        value={d.cut ? 'cut' : 'raised'}
        options={[
          ['raised', 'Raised'],
          ['cut', 'Cut in'],
        ]}
        onPick={(v) => {
          const next: TextItem = { ...d };
          delete next.cut;
          if (v === 'cut') next.cut = true;
          onChange(next);
        }}
      />
      <Choice
        label="Where"
        value={where}
        options={[
          ['face', 'A flat face'],
          ['top', 'Top plane'],
          ['front', 'Front plane'],
          ['right', 'Right plane'],
        ]}
        onPick={(v) => {
          if (v === where) return;
          const next: TextItem = { ...d };
          delete next.on;
          if (v !== 'face') next.on = { base: v };
          onChange(next);
        }}
      />
      <div class="field">
        <span class={d.on ? 'muted' : 'picks-none'} role="status" data-testid="text-status">
          {d.on ? 'Tap somewhere else to move it there.' : 'Tap a flat face where the text goes'}
        </span>
        {d.on && (
          <>
            <div class="two-fields">
              <LengthField
                label="Across"
                mm={d.x}
                unit={unit}
                testId="text-x"
                anywhere
                onMm={(x) => onChange({ ...d, x })}
              />
              <LengthField
                label="Up"
                mm={d.y}
                unit={unit}
                testId="text-y"
                anywhere
                onMm={(y) => onChange({ ...d, y })}
              />
            </div>
            <span class="muted">From the orange cross to the middle of the text.</span>
          </>
        )}
      </div>
      <Notes place={place} />
      <LengthField
        label="Letter height"
        hint="of a capital"
        mm={d.size}
        unit={unit}
        testId="text-size"
        onMm={(size) => onChange({ ...d, size })}
      />
      <LengthField
        label={d.cut ? 'How deep' : 'How thick'}
        mm={d.depth}
        unit={unit}
        testId="text-depth"
        onMm={(depth) => onChange({ ...d, depth })}
      />
      <Choice
        label="Turned"
        value={String(d.turn ?? 0)}
        options={TURNS}
        onPick={(v) => {
          const next: TextItem = { ...d };
          delete next.turn;
          if (v !== '0') next.turn = Number(v) as QuarterTurn;
          onChange(next);
        }}
      />
    </>
  );
}
