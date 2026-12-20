// "Turn" (Polish 1b): three rows with − and + (tip forward/back, roll left/right, spin),
// 15° per tap, a "Lay it down" button for quick quarter turns, and "Straighten". Used by
// the kid properties panel (for the selected shape) and by teen mode's Check tab (for the
// whole part). Each button press is one change, so one undo step.
import { formatDeg, type Rot, type RotAxis } from '../model/rotation';
import { MinusIcon, PlusIcon } from '../components/Icons';
import './turn.css';

function Svg({ size = 24, children }: { size?: number; children: preact.ComponentChildren }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** A box with a curved arrow around it: "Turn". */
export const TurnIcon = ({ size }: { size?: number }) => (
  <Svg size={size}>
    <rect x="8" y="8" width="8" height="8" rx="1.5" />
    <path d="M4.5 13A8 8 0 0 1 17.5 5.5M17.5 5.5V2.5M17.5 5.5h-3" />
    <path d="M19.5 11A8 8 0 0 1 6.5 18.5M6.5 18.5v3M6.5 18.5h3" />
  </Svg>
);

/** Seen from the side: a block tipping toward you. */
const TipIcon = () => (
  <Svg>
    <path d="M3 21h18" />
    <path d="M9 21l-2-9 6-1.5 2 9" />
    <path d="M17 4a7 7 0 0 1 3 7M20 11l1.5-2.5M20 11l-2.8-.8" />
  </Svg>
);

/** From the front: a block leaning to one side. */
const RollIcon = () => (
  <Svg>
    <path d="M3 21h18" />
    <path d="M8 21l4-9 5 2.3-4 8.7" />
    <path d="M5 11a7 7 0 0 1 7-7M12 4l-2.5-1.5M12 4l-2 2.2" />
  </Svg>
);

/** From above: a turntable going round. */
const SpinIcon = () => (
  <Svg>
    <ellipse cx="12" cy="14" rx="8" ry="4" />
    <path d="M12 14V5" />
    <path d="M17.5 7.5A8 3.5 0 0 0 6.5 7.5M17.5 7.5l.5-2.6M17.5 7.5l-2.6-.3" />
  </Svg>
);

/** A tall block and the same block lying down. */
const LayIcon = () => (
  <Svg size={26}>
    <rect x="3" y="7" width="5" height="12" rx="1" />
    <rect x="12" y="14" width="10" height="5" rx="1" />
    <path d="M7 4a8 8 0 0 1 9 6M16 10l.4-2.8M16 10l-2.7-.7" />
  </Svg>
);

const ROWS: {
  axis: RotAxis;
  label: string;
  icon: preact.JSX.Element;
  minus: string;
  plus: string;
}[] = [
  { axis: 'x', label: 'Tip', icon: <TipIcon />, minus: 'Tip back', plus: 'Tip forward' },
  { axis: 'y', label: 'Roll', icon: <RollIcon />, minus: 'Roll left', plus: 'Roll right' },
  { axis: 'z', label: 'Spin', icon: <SpinIcon />, minus: 'Spin right', plus: 'Spin left' },
];

interface Props {
  rot: Rot;
  /** What "Lay it down" will do next, in words. */
  layLabel: string;
  onTurn: (axis: RotAxis, dir: 1 | -1) => void;
  onLayDown: () => void;
  onStraighten: () => void;
  /** Optional last button (kid panel: "Done"). */
  onDone?: () => void;
}

export function TurnControls({ rot, layLabel, onTurn, onLayDown, onStraighten, onDone }: Props) {
  const straight = rot.x === 0 && rot.y === 0 && rot.z === 0;
  return (
    <div class="turn-box" data-testid="turn-box">
      {ROWS.map((r) => (
        <div class="turn-row" key={r.axis} data-testid={`turn-${r.axis}`}>
          <span class="turn-label">
            {r.icon}
            <span>{r.label}</span>
          </span>
          <button
            type="button"
            class="step-btn"
            aria-label={r.minus}
            title={r.minus}
            onClick={() => onTurn(r.axis, -1)}
          >
            <MinusIcon />
          </button>
          <span class="turn-value" data-testid={`turn-value-${r.axis}`} data-deg={rot[r.axis]}>
            {formatDeg(rot[r.axis])}
          </span>
          <button
            type="button"
            class="step-btn"
            aria-label={r.plus}
            title={r.plus}
            onClick={() => onTurn(r.axis, 1)}
          >
            <PlusIcon />
          </button>
        </div>
      ))}
      <button type="button" class="lay-btn" data-testid="lay-down" onClick={onLayDown}>
        <LayIcon />
        <span>{layLabel}</span>
      </button>
      <div class={`turn-foot ${onDone ? 'two' : ''}`}>
        <button
          type="button"
          class="turn-small"
          data-testid="straighten"
          disabled={straight}
          onClick={onStraighten}
        >
          Straighten
        </button>
        {onDone && (
          <button type="button" class="turn-small done" data-testid="turn-done" onClick={onDone}>
            Done
          </button>
        )}
      </div>
    </div>
  );
}
