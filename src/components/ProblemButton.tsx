// The "Something went wrong" button. It only opens the card (ProblemCard), which sits
// outside the screens, so it still works when a screen has broken.
import { openProblem } from './problemState';

export function ProblemIcon({ size = 28 }: { size?: number }) {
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
      <path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
      <path d="M12 7.5v3.5M12 14v.01" />
    </svg>
  );
}

export function ProblemButton({ class: cls, screen }: { class: string; screen?: string }) {
  return (
    <button
      type="button"
      class={`problem-btn ${cls}`}
      aria-label="Something went wrong"
      title="Something went wrong"
      data-testid="problem-button"
      onClick={() => openProblem(screen)}
    >
      <ProblemIcon />
    </button>
  );
}
