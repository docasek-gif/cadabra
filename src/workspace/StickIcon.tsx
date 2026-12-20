// "Stick" (Polish 1d): a little block going onto a curved surface.
export const StickIcon = ({ size = 24 }: { size?: number }) => (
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
    <path d="M3 21.5a12 12 0 0 1 18 0" />
    <rect x="8.5" y="8" width="7" height="6" rx="1.2" />
    <path d="M12 2v3.5M10.2 3.8 12 5.6l1.8-1.8" />
  </svg>
);
