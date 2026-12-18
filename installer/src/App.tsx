import { useEffect, useId, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  AlertCircle,
  Check,
  Loader2,
  Minus,
  Moon,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react';
import { LOCALES, type Lang } from './locales';

interface OfficeStatus {
  hasWord: boolean;
  hasExcel: boolean;
  hasPowerpoint: boolean;
}

interface InstallerInit {
  mode: 'install' | 'uninstall';
  hasEmbeddedPayload: boolean;
  appVersion: string;
  defaultInstallDir: string;
  existingInstallDir: string | null;
  freeDiskBytes: number;
  requiredBytes: number;
  office: OfficeStatus;
}

interface InstallProgress {
  stage: number;
  percent: number;
  currentFile: string;
  filesDone: number;
  totalFiles: number;
  isPreview: boolean;
}

interface UninstallProgress {
  percent: number;
  currentItem: string;
  isPreview: boolean;
}

type InstallStep = 'setup' | 'installing' | 'complete';
type UninstallStep = 'confirm' | 'removing' | 'done';

const IS_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const PREVIEW_INSTALL_STEPS: [number, number, string, number, number][] = [
  [0, 6, 'MOS Desk.exe', 1, 248],
  [0, 12, 'WebView2Loader.dll', 2, 248],
  [0, 18, 'uninstall.exe', 3, 248],
  [1, 25, 'resources/gmetrix_packs/word_gm_01.zip', 18, 248],
  [1, 33, 'resources/gmetrix_packs/excel_gm_02.zip', 42, 248],
  [1, 41, 'resources/gmetrix_packs/ppt_gm_03.zip', 74, 248],
  [1, 49, 'resources/sheetdrill/mo210_exam_04.zip', 116, 248],
  [1, 56, 'resources/sheetdrill/mo210_exam_09.zip', 158, 248],
  [1, 63, 'resources/gmetrix_packs/word_gm_04.zip', 142, 198],
  [1, 70, 'resources/sheetdrill/mo210_exam_11.zip', 168, 198],
  [2, 76, 'resources/vault/Tuan 2 - Lam quen Word.pdf', 218, 248],
  [2, 82, 'resources/vault/Tuan 5 - Dinh dang doan & Danh sach.pdf', 229, 248],
  [2, 88, 'resources/vault/Excel - Ham tra cuu & Thong ke.pdf', 241, 248],
  [2, 92, 'resources/vault/PowerPoint - Slide Master & Transition.pdf', 245, 248],
  [3, 95, 'Desktop Shortcut (MOS Desk.lnk)', 246, 248],
  [3, 98, 'HKCU\\...\\Uninstall\\MOS Desk', 248, 248],
  [4, 100, 'MOS Desk v1.0.0', 248, 248],
];

const PREVIEW_UNINSTALL_STEPS: [number, string][] = [
  [15, 'MOS Desk.exe'],
  [38, 'Desktop & Start Menu shortcuts'],
  [62, 'HKCU\\...\\Uninstall\\MOS Desk'],
  [84, 'resources/gmetrix_packs & resources/vault'],
  [100, 'MOS Desk'],
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function appendAppFolder(selected: string): string {
  const clean = selected.replace(/[\\/]+$/, '');
  if (/[/\\]MOS Desk$/i.test(clean) || /^MOS Desk$/i.test(clean)) {
    return clean;
  }
  return `${clean}\\MOS Desk`;
}

function InstallerWaveBackground() {
  const uid = useId().replace(/:/g, '');
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-gradient-to-b from-[#ffffff] via-[#f7fafe] to-[#eff5fd] dark:from-[#070b15] dark:via-[#080f21] dark:to-[#0a142b]"
    >
      <svg
        viewBox="0 0 264 540"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full dark:hidden"
      >
        <defs>
          <radialGradient id={`${uid}-lglow`} cx="68%" cy="78%" r="55%">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.1" />
            <stop offset="60%" stopColor="#60a5fa" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-lw1`} x1="0" y1="300" x2="264" y2="515" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.015" />
          </linearGradient>
          <linearGradient id={`${uid}-lw2`} x1="0" y1="350" x2="264" y2="520" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.08" />
            <stop offset="60%" stopColor="#2563eb" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.025" />
          </linearGradient>
          <linearGradient id={`${uid}-lw3`} x1="0" y1="410" x2="264" y2="540" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.1" />
            <stop offset="65%" stopColor="#3b82f6" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#93c5fd" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id={`${uid}-lrim`} x1="0" y1="0" x2="264" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.04" />
            <stop offset="50%" stopColor="#2563eb" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.04" />
          </linearGradient>
        </defs>

        <rect width="264" height="540" fill={`url(#${uid}-lglow)`} />
        <path
          d="M0 338 C64 322, 160 348, 264 402 L264 540 L0 540 Z"
          fill={`url(#${uid}-lw1)`}
        />
        <path
          d="M0 385 C78 368, 178 400, 264 452 L264 540 L0 540 Z"
          fill={`url(#${uid}-lw2)`}
        />
        <path
          d="M0 385 C78 368, 178 400, 264 452"
          stroke={`url(#${uid}-lrim)`}
          strokeWidth="1"
        />
        <path
          d="M0 452 C80 424, 164 402, 264 410 L264 540 L0 540 Z"
          fill={`url(#${uid}-lw3)`}
        />
        <path
          d="M0 452 C80 424, 164 402, 264 410"
          stroke={`url(#${uid}-lrim)`}
          strokeWidth="1"
          strokeOpacity="0.65"
        />
      </svg>

      <svg
        viewBox="0 0 264 540"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="hidden h-full w-full dark:block"
      >
        <defs>
          <radialGradient id={`${uid}-dglow`} cx="68%" cy="78%" r="55%">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.16" />
            <stop offset="60%" stopColor="#1d4ed8" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#070b15" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-dw1`} x1="0" y1="300" x2="264" y2="515" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1e3a8a" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0f2557" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id={`${uid}-dw2`} x1="0" y1="350" x2="264" y2="520" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.14" />
            <stop offset="60%" stopColor="#1d4ed8" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#172554" stopOpacity="0.05" />
          </linearGradient>
          <linearGradient id={`${uid}-dw3`} x1="0" y1="410" x2="264" y2="540" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1e40af" stopOpacity="0.18" />
            <stop offset="65%" stopColor="#2563eb" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#091229" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={`${uid}-drim`} x1="0" y1="0" x2="264" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.02" />
            <stop offset="50%" stopColor="#93c5fd" stopOpacity="0.11" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <rect width="264" height="540" fill={`url(#${uid}-dglow)`} />
        <path
          d="M0 338 C64 322, 160 348, 264 402 L264 540 L0 540 Z"
          fill={`url(#${uid}-dw1)`}
        />
        <path
          d="M0 385 C78 368, 178 400, 264 452 L264 540 L0 540 Z"
          fill={`url(#${uid}-dw2)`}
        />
        <path
          d="M0 385 C78 368, 178 400, 264 452"
          stroke={`url(#${uid}-drim)`}
          strokeWidth="1"
        />
        <path
          d="M0 452 C80 424, 164 402, 264 410 L264 540 L0 540 Z"
          fill={`url(#${uid}-dw3)`}
        />
        <path
          d="M0 452 C80 424, 164 402, 264 410"
          stroke={`url(#${uid}-drim)`}
          strokeWidth="1"
          strokeOpacity="0.65"
        />
      </svg>
    </div>
  );
}

function OfficeAppLogo({ subject, className = 'h-4 w-4' }: { subject: 'word' | 'excel' | 'powerpoint'; className?: string }) {
  const uid = useId().replace(/:/g, '');

  if (subject === 'word') {
    return (
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className={`shrink-0 ${className}`}>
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
          <rect x="5.5" y="2.5" width="16.5" height="19" fill={`url(#${uid}-w-base)`} />
          <path d="M5.5 2.5H22V12.6C22 14.48 20.48 16 18.6 16H8.9C7.02 16 5.5 14.48 5.5 12.6V2.5Z" fill={`url(#${uid}-w-mid)`} />
          <path d="M5.5 2.5H22V6.6C22 8.48 20.48 10 18.6 10H8.9C7.02 10 5.5 8.48 5.5 6.6V2.5Z" fill={`url(#${uid}-w-top)`} />
        </g>
        <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#031D5E" fillOpacity="0.28" />
        <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-w-badge)`} />
        <path d="M3.35 12.9H4.5L5.25 16.35L6.28 12.9H7.22L8.25 16.35L9 12.9H10.15L8.82 18H7.72L6.75 14.65L5.78 18H4.68L3.35 12.9Z" fill="white" />
      </svg>
    );
  }

  if (subject === 'excel') {
    return (
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className={`shrink-0 ${className}`}>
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
          <rect x="5.5" y="2.5" width="16.5" height="19" fill={`url(#${uid}-x-base)`} />
          <path d="M11.5 7.5H22V15.5H14.5C12.84 15.5 11.5 14.16 11.5 12.5V7.5Z" fill={`url(#${uid}-x-pocket)`} />
          <path d="M5.5 2.5H14.5V10.6C14.5 12.48 12.98 14 11.1 14H5.5V2.5Z" fill={`url(#${uid}-x-left)`} />
          <path d="M12.2 2.5H22V7.2C22 8.75 20.75 10 19.2 10H15C13.45 10 12.2 8.75 12.2 7.2V2.5Z" fill={`url(#${uid}-x-top)`} />
        </g>
        <rect x="3" y="10.2" width="10.2" height="10.6" rx="2.8" fill="#073A18" fillOpacity="0.3" />
        <rect x="1.5" y="10.2" width="10.5" height="10.5" rx="2.6" fill={`url(#${uid}-x-badge)`} />
        <path d="M4.15 12.9H5.52L6.75 14.78L7.98 12.9H9.35L7.5 15.45L9.45 18H8.06L6.75 16.08L5.44 18H4.05L6 15.45L4.15 12.9Z" fill="white" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className={`shrink-0 ${className}`}>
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
    </svg>
  );
}

function CheckboxRow({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-2.5 py-2 text-left transition-opacity disabled:opacity-50"
    >
      <span
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
          checked
            ? 'border-[#2563eb] bg-[#2563eb] text-white dark:border-[#3b82f6] dark:bg-[#3b82f6]'
            : 'border-[var(--border-strong)] bg-[var(--surface-card)]'
        }`}
      >
        {checked && <Check className="h-2.5 w-2.5" strokeWidth={2.75} />}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium leading-tight text-[var(--text-primary)]">
          {label}
        </span>
        {description && (
          <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--text-muted)]">
            {description}
          </span>
        )}
      </span>
    </button>
  );
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('mos_installer_lang');
    return saved === 'en' ? 'en' : 'vi';
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('mos_installer_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  const t = LOCALES[lang];

  const [init, setInit] = useState<InstallerInit | null>(null);
  const [activeMode, setActiveMode] = useState<'install' | 'uninstall'>('install');

  // Install state
  const [installStep, setInstallStep] = useState<InstallStep>('setup');
  const [installDir, setInstallDir] = useState<string>('');
  const [freeDiskBytes, setFreeDiskBytes] = useState<number>(0);
  const [desktopShortcut, setDesktopShortcut] = useState(true);
  const [startMenuShortcut, setStartMenuShortcut] = useState(true);
  const [launchAfter, setLaunchAfter] = useState(true);
  const [progress, setProgress] = useState<InstallProgress>({
    stage: 0,
    percent: 0,
    currentFile: '',
    filesDone: 0,
    totalFiles: 0,
    isPreview: true,
  });
  const [installError, setInstallError] = useState<string | null>(null);
  const [previewLaunchMsg, setPreviewLaunchMsg] = useState<string | null>(null);

  // Uninstall state
  const [uninstallStep, setUninstallStep] = useState<UninstallStep>('confirm');
  const [keepUserData, setKeepUserData] = useState(true);
  const [uninstallProgress, setUninstallProgress] = useState<UninstallProgress>({
    percent: 0,
    currentItem: '',
    isPreview: true,
  });
  const [uninstallError, setUninstallError] = useState<string | null>(null);

  const [legalModalOpen, setLegalModalOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('mos_installer_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('mos_installer_lang', lang);
  }, [lang]);

  useEffect(() => {
    if (!legalModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLegalModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [legalModalOpen]);

  useEffect(() => {
    const fallbackInit: InstallerInit = {
      mode: 'install',
      hasEmbeddedPayload: false,
      appVersion: '1.0.0',
      defaultInstallDir: 'C:\\Users\\Demo\\AppData\\Local\\MOS Desk',
      existingInstallDir: null,
      freeDiskBytes: 42_000_000_000,
      requiredBytes: 153_500_000,
      office: { hasWord: true, hasExcel: true, hasPowerpoint: true },
    };

    if (!IS_TAURI) {
      setInit(fallbackInit);
      setInstallDir(fallbackInit.defaultInstallDir);
      setFreeDiskBytes(fallbackInit.freeDiskBytes);
      return;
    }

    invoke<InstallerInit>('get_installer_init')
      .then((res) => {
        setInit(res);
        setActiveMode(res.mode);
        setInstallDir(res.defaultInstallDir);
        setFreeDiskBytes(res.freeDiskBytes);
      })
      .catch(() => {
        setInit(fallbackInit);
        setInstallDir(fallbackInit.defaultInstallDir);
        setFreeDiskBytes(fallbackInit.freeDiskBytes);
      });
  }, []);

  useEffect(() => {
    if (!IS_TAURI) return;
    const unlistenInstall = listen<InstallProgress>('install-progress', (event) => {
      setProgress(event.payload);
    });
    const unlistenUninstall = listen<UninstallProgress>('uninstall-progress', (event) => {
      setUninstallProgress(event.payload);
    });
    return () => {
      unlistenInstall.then((fn) => fn());
      unlistenUninstall.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (!IS_TAURI || installStep !== 'setup') return;
    const trimmed = installDir.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      invoke<number>('check_disk_space', { path: trimmed })
        .then((bytes) => {
          setFreeDiskBytes(bytes);
        })
        .catch(() => {});
    }, 300);
    return () => window.clearTimeout(timer);
  }, [installDir, installStep]);

  const handlePickFolder = async () => {
    if (!IS_TAURI) return;
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        defaultPath: installDir || undefined,
      });
      if (typeof selected === 'string' && selected.trim().length > 0) {
        const nextDir = appendAppFolder(selected);
        setInstallDir(nextDir);
        const bytes = await invoke<number>('check_disk_space', { path: nextDir });
        setFreeDiskBytes(bytes);
      }
    } catch {
      // User cancelled or dialog unavailable
    }
  };

  const handleStartInstall = async () => {
    setInstallError(null);
    setPreviewLaunchMsg(null);
    setProgress({
      stage: 0,
      percent: 2,
      currentFile: 'MOS Desk.exe',
      filesDone: 0,
      totalFiles: 248,
      isPreview: !(init?.hasEmbeddedPayload ?? false),
    });
    setInstallStep('installing');

    if (!IS_TAURI) {
      for (const [stage, percent, currentFile, filesDone, totalFiles] of PREVIEW_INSTALL_STEPS) {
        setProgress({
          stage,
          percent,
          currentFile,
          filesDone,
          totalFiles,
          isPreview: true,
        });
        await sleep(200);
      }
      setInstallStep('complete');
      return;
    }

    try {
      const finalPath = await invoke<string>('start_install', {
        options: {
          installDir,
          createDesktopShortcut: desktopShortcut,
          createStartMenuShortcut: startMenuShortcut,
          launchAfter,
        },
      });
      setInstallDir(finalPath);
      if (launchAfter && (init?.hasEmbeddedPayload ?? false)) {
        try {
          const launched = await invoke<boolean>('launch_installed_app', { installDir: finalPath });
          if (launched) {
            await getCurrentWindow().close();
            return;
          }
        } catch {
          // Fallback to complete screen if launch fails
        }
      }
      setInstallStep('complete');
    } catch (err) {
      setInstallError(typeof err === 'string' ? err : t.errors.generic);
      setInstallStep('setup');
    }
  };

  const handleLaunchApp = async () => {
    if (!IS_TAURI) {
      setPreviewLaunchMsg(t.complete.previewLaunchNotice);
      return;
    }
    try {
      const launched = await invoke<boolean>('launch_installed_app', { installDir });
      if (launched) {
        await getCurrentWindow().close();
      } else {
        setPreviewLaunchMsg(t.complete.previewLaunchNotice);
      }
    } catch (err) {
      setPreviewLaunchMsg(typeof err === 'string' ? err : t.complete.previewLaunchNotice);
    }
  };

  const handleStartUninstall = async () => {
    setUninstallError(null);
    setUninstallProgress({
      percent: 5,
      currentItem: 'MOS Desk.exe',
      isPreview: !(init?.hasEmbeddedPayload ?? false) && !(IS_TAURI && init?.mode === 'uninstall'),
    });
    setUninstallStep('removing');

    if (!IS_TAURI) {
      for (const [percent, currentItem] of PREVIEW_UNINSTALL_STEPS) {
        setUninstallProgress({
          percent,
          currentItem,
          isPreview: true,
        });
        await sleep(320);
      }
      setUninstallStep('done');
      return;
    }

    try {
      await invoke<string>('start_uninstall', {
        options: {
          installDir,
          keepUserData,
        },
      });
      setUninstallStep('done');
    } catch (err) {
      setUninstallError(typeof err === 'string' ? err : t.errors.generic);
      setUninstallStep('confirm');
    }
  };

  const handleMinimize = async () => {
    if (!IS_TAURI) return;
    try {
      await getCurrentWindow().minimize();
    } catch {
      // Ignore outside Tauri
    }
  };

  const handleClose = async () => {
    if (!IS_TAURI || busy) return;
    try {
      await getCurrentWindow().close();
    } catch {
      // Ignore outside Tauri
    }
  };

  const requiredBytes = init?.requiredBytes ?? 153_500_000;
  const insufficientSpace = freeDiskBytes > 0 && freeDiskBytes < requiredBytes;
  const isPreview =
    !(init?.hasEmbeddedPayload ?? false) && !(IS_TAURI && init?.mode === 'uninstall');
  const busy =
    (activeMode === 'install' && installStep === 'installing') ||
    (activeMode === 'uninstall' && uninstallStep === 'removing');

  const officeApps: { subject: 'word' | 'excel' | 'powerpoint'; name: string; ok: boolean }[] = [
    { subject: 'word', name: 'Word', ok: init?.office.hasWord ?? false },
    { subject: 'excel', name: 'Excel', ok: init?.office.hasExcel ?? false },
    { subject: 'powerpoint', name: 'PowerPoint', ok: init?.office.hasPowerpoint ?? false },
  ];
  const anyOfficeMissing = init
    ? !init.office.hasWord || !init.office.hasExcel || !init.office.hasPowerpoint
    : false;

  const specs = [
    { title: t.highlights.examsTitle, desc: t.highlights.examsDesc },
    { title: t.highlights.graderTitle, desc: t.highlights.graderDesc },
    { title: t.highlights.slidesTitle, desc: t.highlights.slidesDesc },
    { title: t.highlights.offlineTitle, desc: t.highlights.offlineDesc },
  ];

  const installerWindow = (
    <div
      className={`flex select-none overflow-hidden border border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-[var(--text-primary)] ${
        IS_TAURI ? 'h-dvh w-screen' : 'h-[540px] w-[860px] shrink-0 rounded-xl shadow-2xl'
      }`}
    >
      {/* Left Brand Sidebar (264px, matches MOS Desk Sidebar) */}
      <aside className="relative flex w-[264px] shrink-0 flex-col justify-between overflow-hidden border-r border-[var(--border-hairline)] bg-[var(--surface-sidebar)] px-5 py-4">
        <InstallerWaveBackground />

        {/* Brand Identity */}
        <div className="relative z-10" data-tauri-drag-region>
          <div className="flex items-center gap-3" data-tauri-drag-region>
            <img
              src="/mos-icon.png"
              alt={t.brandName}
              className="pointer-events-none h-10 w-10 shrink-0 rounded-xl object-contain"
              draggable={false}
            />
            <div className="pointer-events-none min-w-0">
              <h1 className="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                {t.brandName}
              </h1>
              <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                {t.versionBadge}
              </div>
            </div>
          </div>
          <p className="pointer-events-none mt-2.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            {t.tagline}
          </p>
        </div>

        {/* Calm Hairline Spec List (zero nested boxes) */}
        {activeMode === 'install' && (
        <div className="relative z-10 divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
          {specs.map((item) => (
            <div key={item.title} className="py-2">
              <div className="text-[12px] font-medium leading-tight text-[var(--text-primary)]">
                {item.title}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                {item.desc}
              </div>
            </div>
          ))}
        </div>
        )}

        {/* Flat Vertical Office Check (never clips "PowerPoint") */}
        {activeMode === 'install' && (
        <div className="relative z-10">
          <div className="mb-1.5 text-[11px] font-medium text-[var(--text-muted)]">
            {t.officeDetector.title}
          </div>
          <div className="divide-y divide-[var(--border-hairline)]">
            {officeApps.map((app) => (
              <div key={app.subject} className="flex items-center justify-between gap-2 py-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <OfficeAppLogo subject={app.subject} className="h-4 w-4" />
                  <span className="text-[12px] font-medium text-[var(--text-primary)]">
                    {app.name}
                  </span>
                </div>
                <span
                  className={`shrink-0 text-[11px] font-medium ${
                    app.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {app.ok ? t.officeDetector.ready : t.officeDetector.missing}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[10.5px] leading-snug text-[var(--text-muted)]">
            {anyOfficeMissing ? t.officeDetector.hintMissing : t.officeDetector.noteSupported}
          </p>
        </div>
        )}
      </aside>

      {/* Right Main Stage (flat canvas, desktop-native rhythm) */}
      <main className="flex min-w-0 flex-1 flex-col bg-[var(--surface-canvas)]">
        {/* Frameless Top Bar */}
        <header
          data-tauri-drag-region
          className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-6"
        >
          <div className="flex items-center gap-2.5" data-tauri-drag-region>
            {isPreview && (
              <>
                <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-raised)] p-0.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setActiveMode('install');
                      setInstallStep('setup');
                      setPreviewLaunchMsg(null);
                    }}
                    className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                      activeMode === 'install'
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.modeInstallTab}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setActiveMode('uninstall');
                      setUninstallStep('confirm');
                    }}
                    className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                      activeMode === 'uninstall'
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.modeUninstallTab}
                  </button>
                </div>
                <span className="pointer-events-none text-[11px] text-[var(--text-muted)]">
                  {t.previewBadge}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'vi' ? 'en' : 'vi'))}
              className="inline-flex h-7 items-center rounded-md px-2 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.07]"
              aria-label="Switch language"
            >
              {lang.toUpperCase()}
            </button>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.07]"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <span className="mx-1 h-3.5 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

            <button
              type="button"
              onClick={handleMinimize}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.07]"
              aria-label="Minimize"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleClose}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-rose-600 hover:text-white disabled:pointer-events-none disabled:opacity-40"
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Body Stage */}
        {activeMode === 'install' ? (
          <div className="flex min-h-0 flex-1 flex-col justify-between px-7 py-6">
            {/* Step 1: Setup */}
            {installStep === 'setup' && (
              <>
                <div className="space-y-5">
                  <div>
                    <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                      {t.setup.heading}
                    </h2>
                    <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                      {t.setup.subheading}
                    </p>
                  </div>

                  {/* Destination Folder (flat on canvas) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <label
                        htmlFor="install-dir-input"
                        className="text-xs font-medium text-[var(--text-primary)]"
                      >
                        {t.setup.folderLabel}
                      </label>
                      <span className="text-[11.5px] tabular-nums text-[var(--text-muted)]">
                        {t.setup.spaceRequired} {formatBytes(requiredBytes)} - {t.setup.spaceFree}{' '}
                        {formatBytes(freeDiskBytes)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        id="install-dir-input"
                        type="text"
                        value={installDir}
                        onChange={(e) => setInstallDir(e.target.value)}
                        className="h-9 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 font-mono text-[12px] text-[var(--text-primary)] focus:border-[#2563eb] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handlePickFolder}
                        className="inline-flex h-9 shrink-0 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                      >
                        {t.setup.browseBtn}
                      </button>
                    </div>

                    {insufficientSpace && (
                      <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{t.setup.spaceInsufficient}</span>
                      </div>
                    )}
                  </div>

                  {/* Quick Options (native desktop checkboxes separated by hairline) */}
                  <div className="border-t border-[var(--border-hairline)] pt-4">
                    <div className="mb-1.5 text-xs font-medium text-[var(--text-primary)]">
                      {t.setup.optionsLabel}
                    </div>
                    <div className="divide-y divide-[var(--border-hairline)]">
                      <CheckboxRow
                        checked={desktopShortcut}
                        onChange={setDesktopShortcut}
                        label={t.setup.desktopShortcut}
                      />
                      <CheckboxRow
                        checked={startMenuShortcut}
                        onChange={setStartMenuShortcut}
                        label={t.setup.startMenuShortcut}
                      />
                      <CheckboxRow
                        checked={launchAfter}
                        onChange={setLaunchAfter}
                        label={t.setup.launchAfter}
                      />
                    </div>
                  </div>

                  {installError && (
                    <div className="border-l-2 border-rose-500 pl-3 text-xs text-rose-600 dark:text-rose-400">
                      {installError}
                    </div>
                  )}
                </div>

                {/* Bottom Action Bar */}
                <div className="flex items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-4">
                  <p className="text-[11.5px] leading-snug text-[var(--text-muted)]">
                    {t.setup.legalPrefix}
                    <button
                      type="button"
                      onClick={() => setLegalModalOpen(true)}
                      className="font-medium text-[#2563eb] underline-offset-2 hover:underline dark:text-[#60a5fa]"
                    >
                      {t.setup.legalLink}
                    </button>
                    {t.setup.legalSuffix}
                  </p>

                  <button
                    type="button"
                    disabled={insufficientSpace || !installDir.trim()}
                    onClick={handleStartInstall}
                    className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-[#2563eb] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:bg-black/[0.08] disabled:text-[var(--text-muted)] dark:disabled:bg-white/[0.08]"
                  >
                    {t.setup.installBtn}
                  </button>
                </div>
              </>
            )}

            {/* Step 2: Installing */}
            {installStep === 'installing' && (
              <>
                <div className="my-auto space-y-6">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                        {t.installing.heading}
                      </h2>
                      <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                        {progress.isPreview ? t.installing.previewHint : t.installing.realHint}
                      </p>
                    </div>
                    <div className="text-[26px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
                      {progress.percent}%
                    </div>
                  </div>

                  {/* Flat Crisp Progress Track */}
                  <div className="space-y-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-[#2563eb] transition-all duration-200 dark:bg-[#3b82f6]"
                        style={{ width: `${Math.max(4, progress.percent)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[11.5px] text-[var(--text-muted)]">
                      <span className="max-w-[360px] truncate font-mono">
                        {progress.currentFile || '...'}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {progress.filesDone} / {progress.totalFiles} {t.installing.filesCount}
                      </span>
                    </div>
                  </div>

                  {/* Calm Borderless 4-Stage Checklist */}
                  <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                    {t.installing.stages.map((stageLabel, idx) => {
                      const isDone = progress.stage > idx || progress.percent >= 100;
                      const isActive = progress.stage === idx && progress.percent < 100;
                      return (
                        <div key={stageLabel} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {isDone ? (
                              <Check
                                className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                strokeWidth={2.4}
                              />
                            ) : isActive ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2563eb] dark:text-[#60a5fa]" />
                            ) : (
                              <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-[var(--border-strong)]" />
                            )}
                            <span
                              className={`truncate text-[13px] ${
                                isDone || isActive
                                  ? 'font-medium text-[var(--text-primary)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {stageLabel}
                            </span>
                          </div>
                          <span className="shrink-0 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                            {isDone ? '100%' : isActive ? '...' : '-'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="h-1" />
              </>
            )}

            {/* Step 3: Complete */}
            {installStep === 'complete' && (
              <>
                <div className="my-auto space-y-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Check
                        className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                        strokeWidth={2.4}
                      />
                      <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                        {t.complete.heading}
                      </h2>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {isPreview ? t.complete.subheadingPreview : t.complete.subheadingReal}
                    </p>
                  </div>

                  <div className="border-y border-[var(--border-hairline)] py-3">
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      {t.complete.installedAtLabel}
                    </div>
                    <div className="mt-1 break-all font-mono text-[12px] text-[var(--text-primary)]">
                      {installDir}
                    </div>
                  </div>

                  {previewLaunchMsg && (
                    <div className="border-l-2 border-[#3b82f6] pl-3 text-xs text-[var(--text-secondary)]">
                      {previewLaunchMsg}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
                  >
                    {t.complete.closeBtn}
                  </button>

                  {isPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setInstallStep('setup');
                        setPreviewLaunchMsg(null);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{t.complete.replayBtn}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleLaunchApp}
                    className="inline-flex h-9 items-center rounded-lg bg-[#2563eb] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#1d4ed8]"
                  >
                    {t.complete.launchBtn}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          /* Uninstall Mode */
          <div className="flex min-h-0 flex-1 flex-col justify-between px-7 py-6">
            {uninstallStep === 'confirm' && (
              <>
                <div className="my-auto space-y-5">
                  <div>
                    <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                      {t.uninstall.heading}
                    </h2>
                    <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                      {t.uninstall.subheading}
                    </p>
                  </div>

                  <div className="border-y border-[var(--border-hairline)] py-3">
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      {t.uninstall.locationLabel}
                    </div>
                    <div className="mt-1 break-all font-mono text-[12px] text-[var(--text-primary)]">
                      {installDir}
                    </div>
                  </div>

                  <CheckboxRow
                    checked={keepUserData}
                    onChange={setKeepUserData}
                    label={t.uninstall.keepDataTitle}
                    description={t.uninstall.keepDataDesc}
                  />

                  {uninstallError && (
                    <div className="border-l-2 border-rose-500 pl-3 text-xs text-rose-600 dark:text-rose-400">
                      {uninstallError}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
                  >
                    {t.uninstall.closeBtn}
                  </button>
                  <button
                    type="button"
                    onClick={handleStartUninstall}
                    className="inline-flex h-9 items-center rounded-lg bg-[#dc2626] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#b91c1c]"
                  >
                    {t.uninstall.startBtn}
                  </button>
                </div>
              </>
            )}

            {uninstallStep === 'removing' && (
              <>
                <div className="my-auto space-y-5">
                  <div className="flex items-end justify-between gap-4">
                    <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                      {t.uninstall.progressHeading}
                    </h2>
                    <span className="text-[26px] font-semibold leading-none tabular-nums text-rose-600 dark:text-rose-400">
                      {uninstallProgress.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-rose-600 transition-all duration-200"
                      style={{ width: `${Math.max(5, uninstallProgress.percent)}%` }}
                    />
                  </div>
                  <div className="truncate font-mono text-[11.5px] text-[var(--text-muted)]">
                    {uninstallProgress.currentItem}
                  </div>
                </div>
                <div className="h-1" />
              </>
            )}

            {uninstallStep === 'done' && (
              <>
                <div className="my-auto space-y-3">
                  <div className="flex items-center gap-2">
                    <Check
                      className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                      strokeWidth={2.4}
                    />
                    <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                      {t.uninstall.doneHeading}
                    </h2>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {isPreview ? t.uninstall.doneDescPreview : t.uninstall.doneDescReal}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
                  {isPreview && (
                    <button
                      type="button"
                      onClick={() => setUninstallStep('confirm')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{t.uninstall.replayBtn}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClose}
                    className="inline-flex h-9 items-center rounded-lg bg-[#2563eb] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#1d4ed8]"
                  >
                    {t.uninstall.closeBtn}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Terms & Privacy Modal */}
      {legalModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="installer-legal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6"
        >
          <div className="surface-card w-full max-w-[440px] space-y-4 rounded-2xl p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="installer-legal-title"
                  className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                >
                  {t.modal.title}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {t.modal.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLegalModalOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.07]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
              {t.modal.bullets.map((line) => (
                <p
                  key={line}
                  className="py-2.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)] last:pb-0"
                >
                  {line}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (IS_TAURI) {
    return installerWindow;
  }

  return (
    <div className="flex min-h-dvh w-screen items-center justify-center bg-slate-200/80 p-4 dark:bg-[#04070f]">
      {installerWindow}
    </div>
  );
}
