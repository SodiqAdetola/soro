// The console's line icons (docs/design/console mockups): 24 × 24 strokes drawn as inline SVG,
// always decorative (aria-hidden), coloured from a theme token. The console is web only, so these
// are DOM elements.
import { useTheme, type ColorToken } from '@soro/frontend/theme';
import type { ReactNode } from 'react';

export type ConsoleIcon =
  | 'dashboard'
  | 'text'
  | 'audio'
  | 'spot'
  | 'reports'
  | 'design'
  | 'release'
  | 'play'
  | 'pause'
  | 'chevronDown'
  | 'chevronBack'
  | 'more'
  | 'check'
  | 'dash'
  | 'cross';

/** Each icon's shapes; `fill` icons are solid, the rest stroked. */
const SHAPES: Record<ConsoleIcon, { fill?: boolean; width?: number; shapes: ReactNode[] }> = {
  dashboard: {
    shapes: [
      <rect key={1} x={3} y={3} width={7} height={9} rx={1.5} />,
      <rect key={2} x={14} y={3} width={7} height={5} rx={1.5} />,
      <rect key={3} x={14} y={12} width={7} height={9} rx={1.5} />,
      <rect key={4} x={3} y={16} width={7} height={5} rx={1.5} />,
    ],
  },
  text: {
    shapes: [
      <path key={1} d="M9 11l3 3 8-8" />,
      <path key={2} d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />,
    ],
  },
  audio: { shapes: [<path key={1} d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />] },
  spot: {
    shapes: [
      <path key={1} d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" />,
      <path key={2} d="M9 12l2 2 4-4" />,
    ],
  },
  reports: {
    shapes: [<path key={1} d="M5 21V4" />, <path key={2} d="M5 4h11l-2 4 2 4H5" />],
  },
  design: {
    shapes: [<path key={1} d="M4 20l4-1 11-11-3-3L5 16z" />, <path key={2} d="M14 6l3 3" />],
  },
  release: {
    shapes: [
      <path key={1} d="M12 16V4" />,
      <path key={2} d="M7 9l5-5 5 5" />,
      <path key={3} d="M4 20h16" />,
    ],
  },
  play: { fill: true, shapes: [<path key={1} d="M8 5l11 7-11 7z" />] },
  pause: {
    fill: true,
    shapes: [
      <rect key={1} x={6} y={5} width={4} height={14} rx={1} />,
      <rect key={2} x={14} y={5} width={4} height={14} rx={1} />,
    ],
  },
  chevronDown: { shapes: [<path key={1} d="M6 9l6 6 6-6" />] },
  chevronBack: { shapes: [<path key={1} d="M15 18l-6-6 6-6" />] },
  more: {
    fill: true,
    shapes: [
      <circle key={1} cx={5} cy={12} r={1.8} />,
      <circle key={2} cx={12} cy={12} r={1.8} />,
      <circle key={3} cx={19} cy={12} r={1.8} />,
    ],
  },
  check: { width: 2.5, shapes: [<path key={1} d="M5 12l5 5 9-10" />] },
  dash: { shapes: [<path key={1} d="M6 12h12" />] },
  cross: { width: 2.5, shapes: [<path key={1} d="M6 6l12 12M18 6L6 18" />] },
};

export function Glyph({
  name,
  size = 20,
  color = 'text',
}: {
  name: ConsoleIcon;
  size?: number;
  color?: ColorToken;
}) {
  const theme = useTheme();
  const c = theme.color[color];
  const s = SHAPES[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      focusable={false}
      style={{ flexShrink: 0, display: 'block' }}
      fill={s.fill ? c : 'none'}
      stroke={s.fill ? 'none' : c}
      strokeWidth={s.width ?? 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {s.shapes}
    </svg>
  );
}
