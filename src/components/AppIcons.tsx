import type { SVGProps } from 'react';

export interface AppIconProps extends SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number;
  weight?: 'regular' | 'fill' | 'duotone';
}

function baseProps(
  { className, strokeWidth = 1.65, size, weight: _weight, ...rest }: AppIconProps,
  defaultStroke = 1.65,
) {
  const sw = strokeWidth ?? defaultStroke;
  return {
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: sw,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    width: size,
    height: size,
    className,
    'aria-hidden': true as const,
    ...rest,
  };
}

export function ArrowLeft(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M15.5 10H5" />
      <path d="M9.2 5.5 4.7 10l4.5 4.5" />
    </svg>
  );
}

export function ArrowRight(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4.5 10H15" />
      <path d="M10.8 5.5 15.3 10l-4.5 4.5" />
    </svg>
  );
}

export function ArrowUpRight(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M6.2 13.8 14 6" />
      <path d="M7.5 6H14v6.5" />
    </svg>
  );
}

export function Calendar(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="2.8" y="4.2" width="14.4" height="13" rx="3.4" />
      <path d="M6.6 2.6v2.6" />
      <path d="M13.4 2.6v2.6" />
      <path d="M3.2 8.2h13.6" />
      <circle cx="7" cy="11.5" r="0.65" fill="currentColor" stroke="none" />
      <circle cx="10" cy="11.5" r="0.65" fill="currentColor" stroke="none" />
      <circle cx="13" cy="11.5" r="0.65" fill="currentColor" stroke="none" />
      <circle cx="7" cy="14.3" r="0.65" fill="currentColor" stroke="none" />
      <circle cx="10" cy="14.3" r="0.65" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function Check(props: AppIconProps) {
  return (
    <svg {...baseProps(props, 1.8)}>
      <path d="M4.5 10.6 8.3 14.3 15.5 6.2" />
    </svg>
  );
}

export function CheckCircle2(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M6.8 10.3 9 12.5l4.3-4.7" />
    </svg>
  );
}

export function ChevronDown(props: AppIconProps) {
  return (
    <svg {...baseProps(props, 1.75)}>
      <path d="M5.5 7.8 10 12.3l4.5-4.5" />
    </svg>
  );
}

export function ChevronLeft(props: AppIconProps) {
  return (
    <svg {...baseProps(props, 1.75)}>
      <path d="M12.2 5.5 7.7 10l4.5 4.5" />
    </svg>
  );
}

export function ChevronRight(props: AppIconProps) {
  return (
    <svg {...baseProps(props, 1.75)}>
      <path d="M7.8 5.5 12.3 10l-4.5 4.5" />
    </svg>
  );
}

export function Columns2(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="2.6" y="3.5" width="14.8" height="13" rx="3.4" />
      <path d="M10 3.8v12.4" />
    </svg>
  );
}

export function Copy(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="7" y="7" width="9.8" height="9.8" rx="2.6" />
      <path d="M12.8 6.8V5.4A2.4 2.4 0 0 0 10.4 3H5.4A2.4 2.4 0 0 0 3 5.4v5a2.4 2.4 0 0 0 2.4 2.4h1.4" />
    </svg>
  );
}

export function ExternalLink(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M11 3.5h5.5V9" />
      <path d="M16.2 3.8 9.6 10.4" />
      <path d="M15.8 11.8v2.6a2.6 2.6 0 0 1-2.6 2.6H5.6A2.6 2.6 0 0 1 3 14.4V6.8a2.6 2.6 0 0 1 2.6-2.6h2.6" />
    </svg>
  );
}

export function FolderOpen(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.8 6.2A2.4 2.4 0 0 1 5.2 3.8h2.6c.6 0 1.1.3 1.5.7l1 1.1c.3.3.7.5 1.1.5h3.4a2.2 2.2 0 0 1 2.2 2.2v1" />
      <path d="M3.1 15.2 4.5 9.8a2 2 0 0 1 1.9-1.5h9.8a1.8 1.8 0 0 1 1.7 2.3l-1.2 4.5a2 2 0 0 1-1.9 1.5H4.9a1.8 1.8 0 0 1-1.8-1.4Z" />
    </svg>
  );
}

export function Info(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9.4v4.1" />
      <circle cx="10" cy="6.6" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LayoutGrid(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="3" y="3" width="5.8" height="5.8" rx="1.8" />
      <rect x="11.2" y="3" width="5.8" height="5.8" rx="1.8" />
      <rect x="3" y="11.2" width="5.8" height="5.8" rx="1.8" />
      <rect x="11.2" y="11.2" width="5.8" height="5.8" rx="1.8" />
    </svg>
  );
}

export function Loader2(props: AppIconProps) {
  return (
    <svg {...baseProps(props, 1.8)}>
      <path d="M10 3a7 7 0 1 1-6.1 3.6" />
    </svg>
  );
}

export function Lock(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="4.5" y="9" width="11" height="8" rx="2.2" />
      <path d="M7 9V6.8a3 3 0 0 1 6 0V9" />
    </svg>
  );
}

export function Maximize2(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M12.2 3.5h4.3v4.3" />
      <path d="M16.2 3.8 11.5 8.5" />
      <path d="M7.8 16.5H3.5v-4.3" />
      <path d="M3.8 16.2l4.7-4.7" />
    </svg>
  );
}

export function Minimize2(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3.5 12.2h4.3v4.3" />
      <path d="M3.8 16.2l4.7-4.7" />
      <path d="M16.5 7.8h-4.3V3.5" />
      <path d="M16.2 3.8 11.5 8.5" />
    </svg>
  );
}

export function Menu(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3.5 5.8h13" />
      <path d="M3.5 10h13" />
      <path d="M3.5 14.2h13" />
    </svg>
  );
}

export function Minus(props: AppIconProps) {
  return (
    <svg {...baseProps(props, 1.75)}>
      <path d="M4.5 10h11" />
    </svg>
  );
}

export function Moon(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M15.8 12.6A6.5 6.5 0 0 1 7.4 4.2a6.6 6.6 0 1 0 8.4 8.4Z" />
    </svg>
  );
}

export function Pause(props: AppIconProps) {
  const filled = props.weight === 'fill';
  return (
    <svg {...baseProps(props)}>
      <rect
        x="5.2"
        y="4.2"
        width="3.4"
        height="11.6"
        rx="1.4"
        fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'}
      />
      <rect
        x="11.4"
        y="4.2"
        width="3.4"
        height="11.6"
        rx="1.4"
        fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'}
      />
    </svg>
  );
}

export function Play(props: AppIconProps) {
  const filled = props.weight === 'fill';
  return (
    <svg {...baseProps(props)}>
      <path
        d="M6.4 4.9c0-1 1.1-1.6 2-1.1l7.4 4.6c.8.5.8 1.7 0 2.2l-7.4 4.6c-.9.5-2-.1-2-1.1V4.9Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </svg>
  );
}

export function RestoreWindow(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="4.2" y="6.4" width="9.4" height="9.4" rx="2.4" />
      <path d="M7.2 6.2V5.4A2.2 2.2 0 0 1 9.4 3.2h5.2a2.2 2.2 0 0 1 2.2 2.2v5.2a2.2 2.2 0 0 1-2.2 2.2h-.8" />
    </svg>
  );
}

export function RotateCcw(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4.2 8.2A6.5 6.5 0 1 1 5 14" />
      <path d="M3.6 4.6v3.9h3.9" />
    </svg>
  );
}

export function Search(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="9.1" cy="9.1" r="5.6" />
      <path d="m13.3 13.3 3.4 3.4" />
    </svg>
  );
}

export function Square(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="3.8" y="3.8" width="12.4" height="12.4" rx="3" />
    </svg>
  );
}

export function Sun(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="10" cy="10" r="3.6" />
      <path d="M10 2.5v1.6" />
      <path d="M10 15.9v1.6" />
      <path d="M2.5 10h1.6" />
      <path d="M15.9 10h1.6" />
      <path d="m4.7 4.7 1.1 1.1" />
      <path d="m14.2 14.2 1.1 1.1" />
      <path d="m15.3 4.7-1.1 1.1" />
      <path d="m5.8 14.2-1.1 1.1" />
    </svg>
  );
}

export function Timer(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M8.2 2.6h3.6" />
      <path d="M10 2.6v1.9" />
      <circle cx="10" cy="11" r="6.4" />
      <path d="M10 11l2.7-2.6" />
    </svg>
  );
}

export function X(props: AppIconProps) {
  return (
    <svg {...baseProps(props, 1.75)}>
      <path d="m5.2 5.2 9.6 9.6" />
      <path d="m14.8 5.2-9.6 9.6" />
    </svg>
  );
}

export function XCircle(props: AppIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="m7.5 7.5 5 5" />
      <path d="m12.5 7.5-5 5" />
    </svg>
  );
}
