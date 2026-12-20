// Tiny pictures for lesson steps (inline SVG, a few hundred bytes each).
import { ShapePicture } from '../components/Icons';
import type { IconId } from './types';

const stroke = {
  stroke: '#1f5fcc',
  'stroke-width': 3,
  'stroke-linecap': 'round' as const,
  'stroke-linejoin': 'round' as const,
};

export function StepIcon({ id, size = 44 }: { id: IconId; size?: number }) {
  if (id === 'box') return <ShapePicture kind="box" color="#ff7b54" size={size} />;
  if (id === 'tube') return <ShapePicture kind="cylinder" color="#3cc48d" size={size} />;
  if (id === 'ball') return <ShapePicture kind="sphere" color="#7fa6f0" size={size} />;
  if (id === 'cone') return <ShapePicture kind="cone" color="#ffc94d" size={size} />;
  if (id === 'letters') return <ShapePicture kind="text" color="#9b72ec" size={size} />;
  if (id === 'draw') return <ShapePicture kind="outline" color="#7fa6f0" size={size} />;
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} fill="none" aria-hidden="true">
      {id === 'hole' && (
        <>
          <rect
            x="9"
            y="9"
            width="30"
            height="30"
            rx="8"
            fill="#eaf1fd"
            stroke="#1f5fcc"
            stroke-width="3.5"
            stroke-dasharray="6 5"
          />
        </>
      )}
      {id === 'tall' && (
        <>
          <path d="M24 40V9M14 19l10-10 10 10" {...stroke} />
          <path d="M12 42h24" {...stroke} />
        </>
      )}
      {id === 'wide' && (
        <>
          <path d="M8 24h32M18 14L8 24l10 10M30 14l10 10-10 10" {...stroke} />
        </>
      )}
      {id === 'small' && (
        <>
          <path d="M8 8l10 10M40 8L30 18M8 40l10-10M40 40L30 30" {...stroke} />
          <circle cx="24" cy="24" r="4" fill="#1f5fcc" />
        </>
      )}
      {id === 'move' && (
        <path
          d="M24 6v36M6 24h36M18 12l6-6 6 6M18 36l6 6 6-6M12 18l-6 6 6 6M36 18l6 6-6 6"
          {...stroke}
        />
      )}
      {id === 'lift' && (
        <>
          <path d="M24 34V8M14 18L24 8l10 10" {...stroke} />
          <path d="M10 42h28" {...stroke} stroke-dasharray="1 7" />
        </>
      )}
      {id === 'pull' && (
        <>
          <path d="M24 38V10M14 20l10-10 10 10" {...stroke} stroke="#ff7b54" />
          <circle cx="24" cy="40" r="5" fill="#fff" stroke="#ff7b54" stroke-width="3.5" />
        </>
      )}
      {id === 'copy' && (
        <>
          <rect x="6" y="14" width="22" height="26" rx="5" fill="#eaf1fd" {...stroke} />
          <rect x="20" y="6" width="22" height="26" rx="5" fill="#fff" {...stroke} />
        </>
      )}
      {id === 'ruler' && (
        <>
          <rect
            x="5"
            y="16"
            width="38"
            height="16"
            rx="4"
            fill="#ffe9a8"
            {...stroke}
            stroke="#a05a00"
          />
          <path d="M13 16v7M21 16v10M29 16v7M37 16v10" {...stroke} stroke="#a05a00" />
        </>
      )}
      {id === 'join' && (
        <>
          <circle cx="17" cy="24" r="11" fill="#dff5ec" {...stroke} />
          <circle cx="31" cy="24" r="11" fill="#e3ebfd" {...stroke} />
        </>
      )}
      {id === 'print' && (
        <path d="M13 19V7h22v12M13 36H8V22h32v14h-5M13 30h22v12H13z" {...stroke} />
      )}
      {id === 'star' && (
        <path
          d="M24 6l5.4 11 12.1 1.7-8.8 8.5 2.1 12L24 33.5 13.2 39.2l2.1-12-8.8-8.5L18.6 17z"
          fill="#ffc94d"
          stroke="#e0a200"
          stroke-width="2.5"
          stroke-linejoin="round"
        />
      )}
    </svg>
  );
}
