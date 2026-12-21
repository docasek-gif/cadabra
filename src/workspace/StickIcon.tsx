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
    <rect x="6.5" y="11" width="11" height="6.6" rx="1.2" />
    <path d="M12 2.5v5.5M9.6 5.8 12 8.2l2.4-2.4" />
  </svg>
);
