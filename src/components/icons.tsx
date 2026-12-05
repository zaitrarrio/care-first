// One icon set for the whole site: thin-stroke inline SVG, 1.75px stroke,
// 24px grid, round caps/joins, stroke="currentColor", fill none unless
// noted. Never render these below 18px — at 16px the 1.75px stroke
// vanishes. No emoji, no dingbats, no text glyphs anywhere in the UI.
import type { CSSProperties } from 'react';

export type IconProps = {
  size?: number;
  className?: string;
  style?: CSSProperties;
};

function Svg({ size = 20, className, style, children, filled }: IconProps & { children: React.ReactNode; filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={filled ? undefined : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      {children}
    </svg>
  );
}

/** The guide's presence mark: three vertical sound bars. Static — the bars
 * never animate; state changes use a single 140ms opacity/background
 * transition on the surrounding button. */
export function SoundLineIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="6" y1="9" x2="6" y2="15" />
      <line x1="12" y1="6" x2="12" y2="18" />
      <line x1="18" y1="9" x2="18" y2="15" />
    </Svg>
  );
}

/** Care: a plain heart outline — the personal-care motif. Thin stroke,
 * same set as everything else; never filled, never paired with a face. */
export function HeartIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 20.5C7 16.6 3.8 13.6 3.8 9.9 3.8 7.3 5.9 5.3 8.4 5.3c1.5 0 2.8.8 3.6 2 .8-1.2 2.1-2 3.6-2 2.5 0 4.6 2 4.6 4.6 0 3.7-3.2 6.7-8.2 10.6Z" />
    </Svg>
  );
}

/** Send: a diagonal up-right arrow. */
export function SendIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="5" y1="19" x2="19" y2="5" />
      <polyline points="8 5 19 5 19 16" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </Svg>
  );
}

/** Directions: two dots joined by one bent route line. */
export function DirectionsIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="6" cy="18" r="2.25" />
      <circle cx="18" cy="6" r="2.25" />
      <path d="M8.25 18 H14 A2 2 0 0 0 16 16 V8.25" />
    </Svg>
  );
}

export function CallIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 4h4l1.5 4.5L8 10.5a12 12 0 0 0 5.5 5.5l2-2.5L20 15v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
    </Svg>
  );
}

/** A person: circle head + shoulder arc. */
export function PersonIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c1.2-3.2 3.8-5 7-5s5.8 1.8 7 5" />
    </Svg>
  );
}

/** A building / organisation: outline with windows. */
export function BuildingIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5" y="4" width="14" height="16" rx="1" />
      <line x1="9" y1="8" x2="11" y2="8" />
      <line x1="13" y1="8" x2="15" y2="8" />
      <line x1="9" y1="12" x2="11" y2="12" />
      <line x1="13" y1="12" x2="15" y2="12" />
      <line x1="10" y1="20" x2="14" y2="20" />
    </Svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <line x1="16" y1="16" x2="21" y2="21" />
    </Svg>
  );
}

export function LocationIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 21s-6.5-5.3-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.7 12 21 12 21Z" />
      <circle cx="12" cy="10.5" r="2.25" />
    </Svg>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="4" y1="7" x2="20" y2="7" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="17" x2="20" y2="17" />
    </Svg>
  );
}

export function ChevronIcon({ direction = 'down', ...props }: IconProps & { direction?: 'down' | 'up' | 'left' | 'right' }) {
  const rotate = direction === 'up' ? 180 : direction === 'left' ? 90 : direction === 'right' ? -90 : 0;
  return (
    <Svg {...props} style={{ transform: rotate ? `rotate(${rotate}deg)` : undefined, ...props.style }}>
      <polyline points="6 9.5 12 15.5 18 9.5" />
    </Svg>
  );
}

/** Filled star, always rendered in ink — an outline star reads as
 * "zero stars". The rating count text sits next to it. */
export function StarIcon(props: IconProps) {
  return (
    <Svg {...props} filled>
      <path d="M12 2.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 15.7l-5.2 2.9 1-5.8L3.6 8.7l5.8-.8L12 2.6Z" />
    </Svg>
  );
}
