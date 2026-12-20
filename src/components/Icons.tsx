export function CubeLogo() {
  return (
    <svg class="logo" viewBox="0 0 64 64" width="44" height="44" aria-hidden="true">
      <polygon points="32,6 54,18 32,30 10,18" fill="#ffe08a" />
      <polygon points="10,18 32,30 32,58 10,46" fill="#f5a83a" />
      <polygon points="54,18 32,30 32,58 54,46" fill="#ffc94d" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="28"
      height="28"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="26"
      height="26"
      fill="none"
      stroke="currentColor"
      stroke-width="3"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" />
    </svg>
  );
}

interface IconProps {
  size?: number;
}

function Stroke({ size = 28, children }: IconProps & { children: preact.ComponentChildren }) {
  return (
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
      {children}
    </svg>
  );
}

export const HomeIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />
  </Stroke>
);
export const UndoIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
  </Stroke>
);
export const RedoIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
  </Stroke>
);
export const PrintIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2M7 14h10v6H7z" />
  </Stroke>
);
export const PlusIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M12 5v14M5 12h14" />
  </Stroke>
);
export const MinusIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M5 12h14" />
  </Stroke>
);
export const FolderIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Stroke>
);
export const LockIcon = (p: IconProps) => (
  <Stroke {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Stroke>
);
export const ResetViewIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5" />
  </Stroke>
);
export const CopyIcon = (p: IconProps) => (
  <Stroke {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h8" />
  </Stroke>
);
export const TrashIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Stroke>
);

/** The little colored shape pictures for the tray, the shape chips and build tiles. */
export function ShapePicture({
  kind,
  color,
  size = 48,
}: {
  kind: 'box' | 'cylinder' | 'sphere' | 'cone' | 'text' | 'outline';
  color: string;
  size?: number;
}) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      {kind === 'box' && (
        <>
          <polygon points="24,6 41,15 24,24 7,15" fill={color} opacity="0.75" />
          <polygon points="7,15 24,24 24,43 7,34" fill={color} />
          <polygon points="41,15 24,24 24,43 41,34" fill={color} opacity="0.88" />
        </>
      )}
      {kind === 'cylinder' && (
        <>
          <path d="M10 12v22c0 4 6 7 14 7s14-3 14-7V12z" fill={color} />
          <ellipse cx="24" cy="12" rx="14" ry="6" fill={color} opacity="0.6" />
        </>
      )}
      {kind === 'sphere' && (
        <>
          <circle cx="24" cy="25" r="17" fill={color} />
          <circle cx="18" cy="18" r="5" fill="#fff" opacity="0.4" />
        </>
      )}
      {kind === 'cone' && (
        <>
          <path d="M24 5L40 36c0 4-7 7-16 7S8 40 8 36z" fill={color} />
        </>
      )}
      {kind === 'text' && (
        <>
          {/* chunky "Ab" letters */}
          <path d="M5 38L14 10h5l9 28h-6l-1.6-6h-7.8L10.8 38zm9.6-11h5.2L17.2 17z" fill={color} />
          <path
            d="M30 14h6c5 0 8 2.6 8 6.6 0 2.4-1.2 4.2-3.2 5.2 2.6.9 4.2 3 4.2 6 0 4.4-3.4 6.2-8.4 6.2H30zm5.6 5.4v4.6h.8c1.8 0 2.8-.8 2.8-2.3s-1-2.3-2.8-2.3zm0 9.4v4.4h1.4c2 0 3.2-.8 3.2-2.2s-1.2-2.2-3.2-2.2z"
            fill={color}
            opacity="0.8"
          />
        </>
      )}
      {kind === 'outline' && (
        <>
          <path d="M8 36l4-22 12 6 10-12 6 20-10 8z" fill={color} />
          <circle cx="8" cy="36" r="3.2" fill="#fff" stroke={color} stroke-width="2" />
          <circle cx="12" cy="14" r="3.2" fill="#fff" stroke={color} stroke-width="2" />
          <circle cx="34" cy="8" r="3.2" fill="#fff" stroke={color} stroke-width="2" />
        </>
      )}
    </svg>
  );
}

export const WarnIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M12 4l9 16H3zM12 10v4M12 17.2v.1" />
  </Stroke>
);
export const CheckCircleIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM8 12.5l3 3 5-6" />
  </Stroke>
);
export const EyeIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
  </Stroke>
);

export const BackIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M15 5l-7 7 7 7" />
  </Stroke>
);
export const CheckIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M5 12.5l4.5 4.5L19 7" />
  </Stroke>
);
export const LineToolIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M5 19L19 5" />
  </Stroke>
);
export const CurveToolIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M6 19C6 11 11 6 19 6" />
  </Stroke>
);
export const CircleToolIcon = (p: IconProps) => (
  <Stroke {...p}>
    <circle cx="12" cy="12" r="7.5" />
  </Stroke>
);
export const EraseToolIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M8 20h11M5.5 14.5l8-8.5 5 5-6 6.5H8.5z" />
  </Stroke>
);
export const InfoIcon = (p: IconProps) => (
  <Stroke {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8v.1" />
  </Stroke>
);

export const RestartIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" />
  </Stroke>
);
