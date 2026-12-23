import React from "react";

export type IconName =
  | "launch"
  | "discovered"
  | "ports"
  | "guide"
  | "settings"
  | "feedback"
  | "pin"
  | "pinned";

/** Drawn for this app on a 24 by 24 grid, in the colour of the text. */
const shapes: Record<IconName, React.ReactNode> = {
  launch: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  discovered: (
    <>
      <path d="M3 18V6a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v3" />
      <path d="M3 18a1 1 0 0 0 1 1h7" />
      <circle cx="16.5" cy="15.5" r="3" />
      <path d="m18.7 17.7 2.3 2.3" />
    </>
  ),
  ports: (
    <>
      <path d="M9 3v5M15 3v5" />
      <path d="M6 8h12v3a6 6 0 0 1-12 0z" />
      <path d="M12 17v4" />
    </>
  ),
  guide: (
    <>
      <path d="M3 18V6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      <path d="M12 10v6M9.5 13.5 12 16l2.5-2.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
      <circle cx="12" cy="12" r="6.5" />
    </>
  ),
  feedback: (
    <>
      <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
      <path d="M8 10h8M8 13h5" />
    </>
  ),
  // Off: an outline pin lying at a slant, nothing under its point.
  pin: (
    <g transform="rotate(45 12 12)">
      <path d="M9 3h6M10 3v5l-3 4h10l-3-4V3" />
      <path d="M12 12v8" />
    </g>
  ),
  // On: the pin stands upright, its head filled, its point in a base line.
  pinned: (
    <>
      <path d="M9 3h6M10 3v5l-3 4h10l-3-4V3z" fill="currentColor" />
      <path d="M12 12v7M7 21h10" />
    </>
  ),
};

/** Decorative: the button around it carries the name. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {shapes[name]}
    </svg>
  );
}
