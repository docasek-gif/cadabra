import type { Mode } from '../state/settings';

interface Props {
  mode: Mode;
  onChange: (m: Mode) => void;
}

export function ModeSwitch({ mode, onChange }: Props) {
  return (
    <div class="mode-switch" role="group" aria-label="Mode">
      <button type="button" aria-pressed={mode === 'kid'} onClick={() => onChange('kid')}>
        Kid
      </button>
      <button type="button" aria-pressed={mode === 'teen'} onClick={() => onChange('teen')}>
        Teen
      </button>
    </div>
  );
}
