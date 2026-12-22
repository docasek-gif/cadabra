// The locked block in kid mode (Milestone 10): what was made in Cadabra Teen. A lock over it in
// the view, its own panel instead of sizes and colors, short notes, and the way to Cadabra Teen.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { Viewer } from '../view/Viewer';
import { LockIcon, WarnIcon } from '../components/Icons';
import './locked.css';

export const LOCKED_NAME = 'Locked block';

/** Two arrows: the other app, and back. */
export const SwitchIcon = ({ size = 26 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    stroke-width="2.4"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4 9h15M15 5l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
  </svg>
);

/**
 * The lock that floats over the top of the block. When the teen steps only changed kid shapes (a
 * cut, a rounded edge) the block has no surface of its own: then it is over the whole build.
 */
export function LockBadge({
  viewer,
  pressed,
  onTap,
}: {
  viewer: Viewer;
  pressed: boolean;
  onTap: () => void;
}) {
  const el = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      if (!el.current) return;
      const box = viewer.lockedBounds ?? viewer.currentModel?.bounds;
      if (!box) {
        el.current.style.display = 'none';
        return;
      }
      const { min, max } = box;
      const p = viewer.project({ x: (min[0] + max[0]) / 2, y: (min[1] + max[1]) / 2, z: max[2] });
      el.current.style.display = p.behind ? 'none' : '';
      el.current.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    };
    place();
    const off = viewer.onRender(place);
    viewer.draw();
    return off;
  }, [viewer]);
  return (
    <button
      type="button"
      ref={el}
      class="lock-badge"
      aria-label="Locked block, made in Cadabra Teen"
      aria-pressed={pressed}
      data-testid="lock-badge"
      onClick={onTap}
    >
      <LockIcon size={26} />
    </button>
  );
}

/** Takes the place of the shape settings while the locked block is selected. */
export function LockedPanel({
  shows,
  missing,
  onTeen,
}: {
  /** Is there anything of it in the build yet (not only a sketch)? */
  shows: boolean;
  /** Part of it can't be built right now. */
  missing: boolean;
  /** Missing in lessons and teacher builds: they stay in kid mode. */
  onTeen?: () => void;
}) {
  return (
    <aside class="props locked-props" data-testid="locked-panel" aria-label="Locked block">
      <span class="locked-pic">
        <LockIcon size={44} />
      </span>
      <h2>{LOCKED_NAME}</h2>
      <p class="locked-by">Made in Cadabra Teen</p>
      {missing && (
        <p class="locked-missing" data-testid="locked-missing">
          <WarnIcon size={26} />
          <span>Part of it can't be built, so it's missing here. Nothing is lost.</span>
        </p>
      )}
      <p>
        {shows
          ? 'Add shapes to it, cut holes in it, print it!'
          : "It's only a drawing so far, so there's nothing to see here yet."}
      </p>
      {onTeen && (
        <>
          <p>To change the block itself, open Cadabra Teen.</p>
          <button type="button" class="big-btn" data-testid="locked-open-teen" onClick={onTeen}>
            <SwitchIcon /> Open in Cadabra Teen
          </button>
        </>
      )}
    </aside>
  );
}

/** A short note over the view, with what to do about it. */
export function LockNote({
  text,
  testId,
  top = false,
  onUndo,
  onTeen,
  onClose,
}: {
  text: string;
  testId: string;
  /** At the top of the view, so the model stays in sight. */
  top?: boolean;
  onUndo?: () => void;
  onTeen?: () => void;
  onClose: () => void;
}) {
  return (
    <div class={`locked-note lock-note ${top ? 'at-top' : ''}`} role="status" data-testid={testId}>
      {top ? <WarnIcon size={30} /> : <LockIcon size={30} />}
      <span>{text}</span>
      <span class="lock-note-btns">
        {onUndo && (
          <button type="button" class="guide-btn" onClick={onUndo}>
            Undo
          </button>
        )}
        {onTeen && (
          <button type="button" class="guide-btn" onClick={onTeen}>
            Open Cadabra Teen
          </button>
        )}
        <button type="button" class="guide-btn" onClick={onClose}>
          OK
        </button>
      </span>
    </div>
  );
}

/** Asked before leaving kid mode, so a young child who taps it by accident stays put. */
export function TeenDoor({ onGo, onStay }: { onGo: () => void; onStay: () => void }) {
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    stay.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div
      class="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Open in Cadabra Teen?"
      data-testid="teen-door"
    >
      <div class="panel teen-door">
        <h2>Open in Cadabra Teen?</h2>
        <p>It has more tools, for bigger kids. Your build stays just the same.</p>
        <p>
          To come back, tap <strong class="kid-word">Kid</strong> at the top.
        </p>
        <button type="button" class="big-btn" data-testid="teen-door-go" onClick={onGo}>
          <SwitchIcon /> Open Cadabra Teen
        </button>
        <button
          type="button"
          class="big-btn stay-btn"
          ref={stay}
          data-testid="teen-door-stay"
          onClick={onStay}
        >
          Stay here
        </button>
      </div>
    </div>
  );
}
