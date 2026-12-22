// Thin line icons for teen mode's CAD tools (calmer than the kid icons).
import type { ComponentChildren } from 'preact';

interface P {
  size?: number;
}

function Svg({ size = 26, children }: P & { children: ComponentChildren }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

// Polish 1c: the plane choices when a sketch is started (the chosen plane is filled in).
export const TopPlaneIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 15l9-4.5 9 4.5-9 4.5z" fill="currentColor" fill-opacity="0.18" />
  </Svg>
);
export const FrontPlaneIcon = (p: P) => (
  <Svg {...p}>
    <rect x="5" y="5" width="14" height="14" fill="currentColor" fill-opacity="0.18" />
  </Svg>
);
export const RightPlaneIcon = (p: P) => (
  <Svg {...p}>
    <path d="M8 4l9 4v12l-9-4z" fill="currentColor" fill-opacity="0.18" />
  </Svg>
);
export const FacePickIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8.5l8-4 8 4-8 4z" fill="currentColor" fill-opacity="0.35" />
    <path d="M4 8.5v8l8 4 8-4v-8M12 12.5v8" />
  </Svg>
);

export const SelectIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 3l12 8-5.5 1.5L15 19l-2.5 1.2-2.6-6.4L6 17z" />
  </Svg>
);
export const LineIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 19L19 5" />
    <circle cx="5" cy="19" r="1.6" fill="currentColor" />
    <circle cx="19" cy="5" r="1.6" fill="currentColor" />
  </Svg>
);
export const RectIcon = (p: P) => (
  <Svg {...p}>
    <rect x="4" y="6" width="16" height="12" rx="0.5" />
  </Svg>
);
export const CircleIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
  </Svg>
);
export const ArcIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 17a9 9 0 0 1 16 0" />
  </Svg>
);
export const DimIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8v8M20 8v8M4 12h16M7 9.5L4 12l3 2.5M17 9.5l3 2.5-3 2.5" />
  </Svg>
);
export const TrimIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 5l14 14M19 5L5 19" />
  </Svg>
);
/** The constraint marks (24 × 24): used on buttons and, smaller, on the sketch. */
export const conPath = (t: 'h' | 'v' | 'par' | 'perp' | 'eq' | 'ang'): string =>
  ({
    h: 'M3 12h18',
    v: 'M12 3v18',
    par: 'M10 3L5 21M19 3l-5 18',
    perp: 'M12 4v16M4 20h16',
    eq: 'M4 9h16M4 15h16',
    ang: 'M20 20H4L16 5M12 20a8 8 0 0 0-3-6.2',
  })[t];
export const ConIcon = ({ t, ...p }: P & { t: Parameters<typeof conPath>[0] }) => (
  <Svg {...p}>
    <path d={conPath(t)} />
  </Svg>
);
export const ConstrainIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 4v15h15M5 14h5v5M12 4l8 8" />
  </Svg>
);
export const SketchIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 17l6 3 12-6-6-3z" />
    <path d="M8 13l7-7 2 2-7 7-3 1z" />
  </Svg>
);
export const ExtrudeIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 15l8 4 8-4-8-4z" />
    <path d="M4 15V9l8-4 8 4v6" />
    <path d="M12 11V3M9.5 5.5L12 3l2.5 2.5" />
  </Svg>
);
export const CutIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 10l9-4 9 4v7l-9 4-9-4z" />
    <ellipse cx="12" cy="10" rx="3.5" ry="1.6" stroke-dasharray="2 1.6" />
    <path d="M12 3v5" />
  </Svg>
);
export const RevolveIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v18" stroke-dasharray="2 2" />
    <path d="M5 9a7 3 0 1 0 14 0" />
    <path d="M17 6.5L19 9l-2.8 1" />
  </Svg>
);
// Milestone 9.
export const FilletIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 20.5V5h1.5A14.5 14.5 0 0 1 20 19.5v1z" fill="currentColor" fill-opacity="0.18" />
    <path d="M14 5h6v6" stroke-width="1.3" stroke-dasharray="1.8 2.2" />
  </Svg>
);
export const ChamferIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 20.5V5h4l12 12v3.5z" fill="currentColor" fill-opacity="0.18" />
    <path d="M14 5h6v6" stroke-width="1.3" stroke-dasharray="1.8 2.2" />
  </Svg>
);
export const ShellIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 5v15h16V5h-3.5v11.5h-9V5z" />
  </Svg>
);
export const HoleIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="1" />
    <circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity="0.18" />
  </Svg>
);
export const TextIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4.5 7V4.5h15V7M12 4.5v15M9 19.5h6" stroke-width="2.4" />
  </Svg>
);
export const PatternIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="6.5" height="6.5" fill="currentColor" fill-opacity="0.35" />
    <rect x="14" y="3.5" width="6.5" height="6.5" />
    <rect x="3.5" y="14" width="6.5" height="6.5" />
    <rect x="14" y="14" width="6.5" height="6.5" />
  </Svg>
);
export const CircularIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="5" r="2.6" fill="currentColor" fill-opacity="0.35" />
    <circle cx="19" cy="12" r="2.6" />
    <circle cx="12" cy="19" r="2.6" />
    <circle cx="5" cy="12" r="2.6" />
    <path d="M12 11v2M11 12h2" stroke-width="1.3" />
  </Svg>
);
export const MirrorIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v18" stroke-dasharray="2 2" />
    <path d="M9 6v12H2.5z" fill="currentColor" fill-opacity="0.35" />
    <path d="M15 6v12h6.5z" />
  </Svg>
);
export const PlaneIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 15l7-8h11l-7 8z" />
  </Svg>
);
export const KidShapesIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="11" width="8" height="8" />
    <circle cx="16.5" cy="8" r="4" />
  </Svg>
);
export const KeysIcon = (p: P) => (
  <Svg {...p}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <path d="M6 10h1M9.5 10h1M13 10h1M16.5 10h1M7 14h10" />
  </Svg>
);
export const FitIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
  </Svg>
);
export const OffIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M6.5 17.5l11-11" />
  </Svg>
);
export const ExportIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" />
  </Svg>
);

/** The tree icon for an item. */
export function ItemIcon({ kind, size = 20 }: { kind: string; size?: number }) {
  if (kind === 'sketch') return <SketchIcon size={size} />;
  if (kind === 'extrude') return <ExtrudeIcon size={size} />;
  if (kind === 'cut') return <CutIcon size={size} />;
  if (kind === 'revolve') return <RevolveIcon size={size} />;
  if (kind === 'fillet') return <FilletIcon size={size} />;
  if (kind === 'chamfer') return <ChamferIcon size={size} />;
  if (kind === 'shell') return <ShellIcon size={size} />;
  if (kind === 'hole') return <HoleIcon size={size} />;
  if (kind === 'text') return <TextIcon size={size} />;
  if (kind === 'pattern') return <PatternIcon size={size} />;
  if (kind === 'circular') return <CircularIcon size={size} />;
  if (kind === 'mirror') return <MirrorIcon size={size} />;
  return <PlaneIcon size={size} />;
}
