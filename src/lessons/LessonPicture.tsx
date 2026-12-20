// The pictures on the Home lesson cards: tiny inline SVGs, no image files.
import type { Lesson } from './types';

export function LessonPicture({ kind }: { kind: Lesson['picture'] }) {
  return (
    <svg viewBox="0 0 120 90" width="120" height="90" aria-hidden="true">
      {kind === 'cup' && (
        <>
          <path
            d="M42 30l4-14M56 28l1-16M70 30l-3-14"
            stroke="#f5a83a"
            stroke-width="5"
            stroke-linecap="round"
          />
          <path d="M34 34h52l-5 46c0 3-6 5-21 5s-21-2-21-5z" fill="#3cc48d" />
          <ellipse cx="60" cy="34" rx="26" ry="8" fill="#7fdab4" />
          <ellipse cx="60" cy="35" rx="19" ry="5" fill="#1e8e62" />
        </>
      )}
      {kind === 'hook' && (
        <>
          <rect x="38" y="10" width="40" height="16" rx="6" fill="#7fa6f0" />
          <path
            d="M52 22v36c0 18 26 18 26-4v-8"
            stroke="#1f5fcc"
            stroke-width="12"
            stroke-linecap="round"
            fill="none"
          />
        </>
      )}
      {kind === 'die' && (
        <>
          <polygon points="60,10 92,28 60,46 28,28" fill="#ffab94" />
          <polygon points="28,28 60,46 60,82 28,64" fill="#ff7b54" />
          <polygon points="92,28 60,46 60,82 92,64" fill="#e2573a" />
          <circle cx="60" cy="28" r="4" fill="#fff" />
          <circle cx="42" cy="56" r="4" fill="#fff" />
          <circle cx="78" cy="52" r="4" fill="#fff" />
          <circle cx="78" cy="68" r="4" fill="#fff" />
        </>
      )}
      {kind === 'spinner' && (
        <>
          <path d="M60 46L60 22M60 46L36 62M60 46L84 62" stroke="#9b72ec" stroke-width="10" />
          <circle cx="60" cy="22" r="13" fill="#9b72ec" />
          <circle cx="34" cy="64" r="13" fill="#9b72ec" />
          <circle cx="86" cy="64" r="13" fill="#9b72ec" />
          <circle cx="60" cy="48" r="12" fill="#fff" />
          <circle cx="60" cy="48" r="5" fill="#5b36b8" />
        </>
      )}
      {kind === 'cap' && (
        <>
          <path
            d="M70 18h26M70 14v8M96 14v8"
            stroke="#a05a00"
            stroke-width="3.5"
            stroke-linecap="round"
          />
          <rect x="14" y="40" width="58" height="24" rx="6" fill="#f2a63c" />
          <rect
            x="68"
            y="30"
            width="30"
            height="44"
            rx="8"
            fill="#ffd25e"
            stroke="#a05a00"
            stroke-width="3.5"
            stroke-dasharray="6 4"
          />
        </>
      )}
    </svg>
  );
}
