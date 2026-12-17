import { useId } from 'react';

/**
 * Floating new Microsoft 365 (2025/2026) Word, Excel, and PowerPoint marks
 * over a curved sapphire orbital arc for the top-right hero accent.
 */
export function OfficeHeroTiles() {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 320 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="h-[104px] w-[280px] select-none sm:h-[112px] sm:w-[300px]"
    >
      <defs>
        {/* Subtle sapphire orbital arc gradients */}
        <linearGradient id={`${uid}-arc1`} x1="16" y1="98" x2="304" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3b82f6" stopOpacity="0" />
          <stop offset="30%" stopColor="#3b82f6" stopOpacity="0.42" />
          <stop offset="70%" stopColor="#60a5fa" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-arc2`} x1="40" y1="106" x2="290" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0" />
          <stop offset="45%" stopColor="#3b82f6" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#93c5fd" stopOpacity="0" />
        </linearGradient>

        {/* Soft ambient floor glow under floating marks */}
        <radialGradient id={`${uid}-glow-w`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-glow-x`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#22c55e" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-glow-p`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#f97316" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
        </radialGradient>

        {/* New Word gradients */}
        <clipPath id={`${uid}-w-plate`}>
          <rect x="5.5" y="2.5" width="16.5" height="19" rx="3.4" />
        </clipPath>
        <linearGradient id={`${uid}-w-base`} x1="5.5" y1="13" x2="22" y2="21.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D68F0" />
          <stop offset="55%" stopColor="#084AD8" />
          <stop offset="100%" stopColor="#0437AC" />
        </linearGradient>
        <linearGradient id={`${uid}-w-mid`} x1="5.5" y1="7" x2="22" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B9CFF" />
          <stop offset="55%" stopColor="#5D7CF8" />
          <stop offset="100%" stopColor="#3D56E8" />
        </linearGradient>
        <linearGradient id={`${uid}-w-top`} x1="5.5" y1="2.5" x2="22" y2="9.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#43E6FB" />
          <stop offset="52%" stopColor="#3AC3FF" />
          <stop offset="100%" stopColor="#6591FF" />
        </linearGradient>
        <linearGradient id={`${uid}-w-badge`} x1="1.5" y1="10.2" x2="12" y2="20.7" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1657D6" />
          <stop offset="100%" stopColor="#082E8A" />
        </linearGradient>

        {/* New Excel gradients */}
        <clipPath id={`${uid}-x-plate`}>
          <rect x="5.5" y="2.5" width="16.5" height="19" rx="3.4" />
        </clipPath>
        <linearGradient id={`${uid}-x-base`} x1="5.5" y1="12" x2="22" y2="21.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2E9D44" />
          <stop offset="55%" stopColor="#1E7B34" />
          <stop offset="100%" stopColor="#196F2D" />
        </linearGradient>
        <linearGradient id={`${uid}-x-left`} x1="5.5" y1="2.5" x2="15" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8DE569" />
          <stop offset="100%" stopColor="#3BBF56" />
        </linearGradient>
        <linearGradient id={`${uid}-x-top`} x1="12" y1="2.5" x2="22" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A6F57B" />
          <stop offset="100%" stopColor="#54D367" />
        </linearGradient>
        <linearGradient id={`${uid}-x-pocket`} x1="12" y1="8.5" x2="22" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#14642A" />
          <stop offset="100%" stopColor="#1B7E35" />
        </linearGradient>
        <linearGradient id={`${uid}-x-badge`} x1="1.5" y1="10.2" x2="12" y2="20.7" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1C8C3F" />
          <stop offset="100%" stopColor="#0D5324" />
        </linearGradient>

        {/* New PowerPoint gradients */}
        <clipPath id={`${uid}-p-disk`}>
          <circle cx="13.5" cy="12" r="9.3" />
        </clipPath>
        <linearGradient id={`${uid}-p-coral`} x1="6" y1="4" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F0566A" />
          <stop offset="55%" stopColor="#E64A5B" />
          <stop offset="100%" stopColor="#FF8970" />
        </linearGradient>
        <linearGradient id={`${uid}-p-slice`} x1="12" y1="2.5" x2="22" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E54D28" />
          <stop offset="45%" stopColor="#FF7E3A" />
          <stop offset="100%" stopColor="#FFB85C" />
        </linearGradient>
        <linearGradient id={`${uid}-p-badge`} x1="1.5" y1="10.2" x2="12" y2="20.7" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DC2E2E" />
          <stop offset="100%" stopColor="#94131B" />
        </linearGradient>
      </defs>

      {/* Orbital curved bands */}
      <ellipse
        cx="166"
        cy="68"
        rx="140"
        ry="32"
        transform="rotate(-14 166 68)"
        stroke={`url(#${uid}-arc1)`}
        strokeWidth="1.5"
      />
      <ellipse
        cx="168"
        cy="74"
        rx="116"
        ry="24"
        transform="rotate(-14 168 74)"
        stroke={`url(#${uid}-arc2)`}
        strokeWidth="1"
      />

      {/* Ambient colored light pads */}
      <ellipse cx="96" cy="76" rx="42" ry="18" fill={`url(#${uid}-glow-w)`} />
      <ellipse cx="164" cy="66" rx="34" ry="15" fill={`url(#${uid}-glow-x)`} />
      <ellipse cx="222" cy="84" rx="36" ry="15" fill={`url(#${uid}-glow-p)`} />

      {/* Word Logo — Left, tilted -11deg */}
      <g transform="translate(64 30) rotate(-11) scale(2.25)">
        <rect x="6.5" y="4" width="16.2" height="18.6" rx="3.4" fill="#0B2E7A" fillOpacity="0.22" />
        <g clipPath={`url(#${uid}-w-plate)`}>
          <rect x="5.5" y="2.5" width="16.5" height="19" fill={`url(#${uid}-w-base)`} />
          <path
            d="M5.5 2.5H22V12.6C22 14.48 20.48 16 18.6 16H8.9C7.02 16 5.5 14.48 5.5 12.6V2.5Z"
            fill={`url(#${uid}-w-mid)`}
          />
          <path
            d="M5.5 2.5H22V6.6C22 8.48 20.48 10 18.6 10H8.9C7.02 10 5.5 8.48 5.5 6.6V2.5Z"
            fill={`url(#${uid}-w-top)`}
          />
        </g>
        <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#031D5E" fillOpacity="0.28" />
        <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-w-badge)`} />
        <path
          d="M3.35 12.9H4.5L5.25 16.35L6.28 12.9H7.22L8.25 16.35L9 12.9H10.15L8.82 18H7.72L6.75 14.65L5.78 18H4.68L3.35 12.9Z"
          fill="white"
        />
      </g>

      {/* Excel Logo — Center-Top, tilted +10deg */}
      <g transform="translate(144 15) rotate(10) scale(2.12)">
        <rect x="4.5" y="4" width="16.2" height="18.6" rx="3.4" fill="#063B17" fillOpacity="0.22" />
        <g clipPath={`url(#${uid}-x-plate)`}>
          <rect x="5.5" y="2.5" width="16.5" height="19" fill={`url(#${uid}-x-base)`} />
          <path
            d="M11.5 7.5H22V15.5H14.5C12.84 15.5 11.5 14.16 11.5 12.5V7.5Z"
            fill={`url(#${uid}-x-pocket)`}
          />
          <path
            d="M5.5 2.5H14.5V10.6C14.5 12.48 12.98 14 11.1 14H5.5V2.5Z"
            fill={`url(#${uid}-x-left)`}
          />
          <path
            d="M12.2 2.5H22V7.2C22 8.75 20.75 10 19.2 10H15C13.45 10 12.2 8.75 12.2 7.2V2.5Z"
            fill={`url(#${uid}-x-top)`}
          />
        </g>
        <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#073A18" fillOpacity="0.3" />
        <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-x-badge)`} />
        <path
          d="M4.15 12.9H5.52L6.75 14.78L7.98 12.9H9.35L7.5 15.45L9.45 18H8.06L6.75 16.08L5.44 18H4.05L6 15.45L4.15 12.9Z"
          fill="white"
        />
      </g>

      {/* PowerPoint Logo — Right-Lower, tilted -8deg */}
      <g transform="translate(200 38) rotate(-8) scale(2.15)">
        <circle cx="14.5" cy="13.6" r="9.1" fill="#6E140B" fillOpacity="0.22" />
        <g clipPath={`url(#${uid}-p-disk)`}>
          <circle cx="13.5" cy="12" r="9.3" fill={`url(#${uid}-p-coral)`} />
          <path
            d="M12.6 2.2H23.2V14.8C20.5 17 16.5 16.2 14.5 13.7C13.3 12.2 13.4 9.9 13.4 7.8C13.4 5.5 12.8 3.6 12.6 2.2Z"
            fill={`url(#${uid}-p-slice)`}
          />
          <path
            d="M13.4 2.7C13.9 5.5 13.4 10.6 14.6 12.8C15.5 14.4 17.5 15.2 19.6 14.8"
            stroke="#B82A1E"
            strokeOpacity="0.22"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </g>
        <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#630B10" fillOpacity="0.3" />
        <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-p-badge)`} />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M4.5 12.9H7.05C8.35 12.9 9.15 13.6 9.15 14.68C9.15 15.76 8.35 16.46 7.05 16.46H5.78V18H4.5V12.9ZM5.78 13.98V15.38H6.95C7.56 15.38 7.88 15.1 7.88 14.68C7.88 14.26 7.56 13.98 6.95 13.98H5.78Z"
          fill="white"
        />
      </g>
    </svg>
  );
}

/** Sculpted dual-depth radial progress ring for Modules Completed KPI card */
export function ProgressRingSvg({ pct }: { pct: number }) {
  const uid = useId().replace(/:/g, '');
  const radius = 23;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative flex h-[60px] w-[60px] shrink-0 select-none items-center justify-center">
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <defs>
          {/* Sculpted track bevel gradients (Light & Dark) */}
          <linearGradient id={`${uid}-track-l`} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#dbe4f0" />
            <stop offset="100%" stopColor="#eef2f7" />
          </linearGradient>
          <linearGradient id={`${uid}-track-d`} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1e2c4a" />
            <stop offset="100%" stopColor="#131c33" />
          </linearGradient>

          {/* Subtle recessed dial center gradients */}
          <linearGradient id={`${uid}-well-l`} x1="16" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="100%" stopColor="#ffffff" />
          </linearGradient>
          <linearGradient id={`${uid}-well-d`} x1="16" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0f172a" />
            <stop offset="100%" stopColor="#090f1d" />
          </linearGradient>

          {/* Sapphire-to-sky active progress arc */}
          <linearGradient id={`${uid}-arc`} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1d4ed8" />
            <stop offset="55%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
        </defs>

        {/* Inner softly recessed dial disc */}
        <circle
          cx="32"
          cy="32"
          r="19.5"
          fill={`url(#${uid}-well-l)`}
          className="stroke-slate-200/80 dark:hidden"
          strokeWidth="1"
        />
        <circle
          cx="32"
          cy="32"
          r="19.5"
          fill={`url(#${uid}-well-d)`}
          className="hidden stroke-white/[0.07] dark:block"
          strokeWidth="1"
        />

        {/* Sculpted outer track ring */}
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={`url(#${uid}-track-l)`}
          strokeWidth="5.5"
          className="dark:hidden"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={`url(#${uid}-track-d)`}
          strokeWidth="5.5"
          className="hidden dark:block"
        />

        {/* Subtle 12-chapter hairline dial ticks on the track when idle or progressing */}
        <circle
          cx="32"
          cy="32"
          r="28.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="1.2 13.72"
          className="text-slate-300/75 dark:text-slate-600/50"
          transform="rotate(-90 32 32)"
        />

        {/* Active progress arc — omitted at 0% so no stray cap dot appears */}
        {clamped > 0 && (
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke={`url(#${uid}-arc)`}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform="rotate(-90 32 32)"
            className="transition-[stroke-dashoffset] duration-300"
          />
        )}
      </svg>

      <span className="absolute flex items-baseline leading-none tabular-nums">
        <span className="text-[14px] font-semibold tracking-[-0.03em] text-[var(--text-primary)]">
          {clamped}
        </span>
        <span className="ml-[0.5px] text-[9.5px] font-medium text-[var(--text-muted)]">%</span>
      </span>
    </div>
  );
}

/** Modern studio 3D satin-gold trophy icon for Best Score KPI card */
export function GoldTrophySvg() {
  return (
    <img
      src="/icons/kpi-trophy.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className="h-[62px] w-[62px] shrink-0 select-none object-contain drop-shadow-[0_6px_12px_rgba(217,119,6,0.18)] dark:drop-shadow-[0_8px_16px_rgba(0,0,0,0.48)]"
    />
  );
}

/** Modern studio 3D cobalt open vocabulary book icon for Flashcards KPI card */
export function VocabBookSvg() {
  return (
    <img
      src="/icons/kpi-book.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className="h-[62px] w-[62px] shrink-0 select-none object-contain drop-shadow-[0_6px_12px_rgba(37,99,235,0.18)] dark:drop-shadow-[0_8px_16px_rgba(0,0,0,0.48)]"
    />
  );
}
