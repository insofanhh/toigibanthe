/** Shared bowl and steam geometry for the app icon and its loading animation. */
export function AppIcon({ size = 48 }: { size?: number }) {
  return (
    <svg
      className="app-icon"
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      stroke="currentColor"
      strokeWidth="6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path
        className="app-icon-bowl"
        pathLength="1"
        d="M99 72c-3 20-14 30-35 30S32 92 29 72"
      />
      <path className="app-icon-rim" pathLength="1" d="M22 72h84" />
      <g className="app-icon-steam app-icon-steam-one">
        <path pathLength="1" d="M44 54c-9-9 9-14 0-23" />
      </g>
      <g className="app-icon-steam app-icon-steam-two">
        <path pathLength="1" d="M64 54c-9-9 9-14 0-23" />
      </g>
      <g className="app-icon-steam app-icon-steam-three">
        <path pathLength="1" d="M84 54c-9-9 9-14 0-23" />
      </g>
    </svg>
  );
}
