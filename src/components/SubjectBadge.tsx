import { useId } from 'react';
import type { MosSubject } from '../lib/tauri';

interface OfficeAppLogoProps {
  subject: MosSubject;
  className?: string;
}

/**
 * New Microsoft Office (2025/2026 fluid Fluent) vector marks for Word, Excel, and PowerPoint.
 */
export function OfficeAppLogo({ subject, className = 'h-6 w-6' }: OfficeAppLogoProps) {
  const uid = useId().replace(/:/g, '');

  if (subject === 'word') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <defs>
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
        </defs>

        <g clipPath={`url(#${uid}-w-plate)`}>
          {/* Bottom deep cobalt layer */}
          <rect x="5.5" y="2.5" width="16.5" height="19" fill={`url(#${uid}-w-base)`} />
          {/* Middle folded indigo-blue ribbon */}
          <path
            d="M5.5 2.5H22V12.6C22 14.48 20.48 16 18.6 16H8.9C7.02 16 5.5 14.48 5.5 12.6V2.5Z"
            fill={`url(#${uid}-w-mid)`}
          />
          {/* Top bright cyan-blue folded ribbon */}
          <path
            d="M5.5 2.5H22V6.6C22 8.48 20.48 10 18.6 10H8.9C7.02 10 5.5 8.48 5.5 6.6V2.5Z"
            fill={`url(#${uid}-w-top)`}
          />
        </g>

        {/* Soft shadow beneath overlapping W badge */}
        <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#031D5E" fillOpacity="0.28" />
        {/* Lower-left rounded square badge */}
        <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-w-badge)`} />
        <path
          d="M3.35 12.9H4.5L5.25 16.35L6.28 12.9H7.22L8.25 16.35L9 12.9H10.15L8.82 18H7.72L6.75 14.65L5.78 18H4.68L3.35 12.9Z"
          fill="white"
        />
      </svg>
    );
  }

  if (subject === 'excel') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <defs>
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
        </defs>

        <g clipPath={`url(#${uid}-x-plate)`}>
          {/* Rich emerald base */}
          <rect x="5.5" y="2.5" width="16.5" height="19" fill={`url(#${uid}-x-base)`} />
          {/* Deep center fold pocket */}
          <path
            d="M11.5 7.5H22V15.5H14.5C12.84 15.5 11.5 14.16 11.5 12.5V7.5Z"
            fill={`url(#${uid}-x-pocket)`}
          />
          {/* Left bright green stepped tab */}
          <path
            d="M5.5 2.5H14.5V10.6C14.5 12.48 12.98 14 11.1 14H5.5V2.5Z"
            fill={`url(#${uid}-x-left)`}
          />
          {/* Top-right bright lime leaf */}
          <path
            d="M12.2 2.5H22V7.2C22 8.75 20.75 10 19.2 10H15C13.45 10 12.2 8.75 12.2 7.2V2.5Z"
            fill={`url(#${uid}-x-top)`}
          />
        </g>

        {/* Soft shadow beneath overlapping X badge */}
        <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#073A18" fillOpacity="0.3" />
        {/* Lower-left rounded square badge */}
        <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-x-badge)`} />
        <path
          d="M4.15 12.9H5.52L6.75 14.78L7.98 12.9H9.35L7.5 15.45L9.45 18H8.06L6.75 16.08L5.44 18H4.05L6 15.45L4.15 12.9Z"
          fill="white"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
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

      <g clipPath={`url(#${uid}-p-disk)`}>
        {/* Smooth coral-rose circle base */}
        <circle cx="13.5" cy="12" r="9.3" fill={`url(#${uid}-p-coral)`} />
        {/* Curled orange-amber wedge folding down-right */}
        <path
          d="M12.6 2.2H23.2V14.8C20.5 17 16.5 16.2 14.5 13.7C13.3 12.2 13.4 9.9 13.4 7.8C13.4 5.5 12.8 3.6 12.6 2.2Z"
          fill={`url(#${uid}-p-slice)`}
        />
        {/* Soft inner crease shadow on left of curled wedge */}
        <path
          d="M13.4 2.7C13.9 5.5 13.4 10.6 14.6 12.8C15.5 14.4 17.5 15.2 19.6 14.8"
          stroke="#B82A1E"
          strokeOpacity="0.22"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </g>

      {/* Soft shadow beneath overlapping P badge */}
      <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#630B10" fillOpacity="0.3" />
      {/* Lower-left rounded square badge */}
      <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-p-badge)`} />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4.5 12.9H7.05C8.35 12.9 9.15 13.6 9.15 14.68C9.15 15.76 8.35 16.46 7.05 16.46H5.78V18H4.5V12.9ZM5.78 13.98V15.38H6.95C7.56 15.38 7.88 15.1 7.88 14.68C7.88 14.26 7.56 13.98 6.95 13.98H5.78Z"
        fill="white"
      />
    </svg>
  );
}

interface SubjectBadgeProps {
  subject: MosSubject;
  compact?: boolean;
}

const LABEL: Record<MosSubject, string> = {
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
};

export function SubjectBadge({ subject, compact = false }: SubjectBadgeProps) {
  const label = LABEL[subject];
  if (compact) {
    return (
      <span title={label} className="inline-flex shrink-0 items-center justify-center">
        <OfficeAppLogo subject={subject} className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-xs font-medium text-[var(--text-secondary)]">
      <OfficeAppLogo subject={subject} className="h-4 w-4" />
      <span>{label}</span>
    </span>
  );
}
