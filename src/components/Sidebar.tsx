import { useId, useState } from 'react';
import { ArrowUpRight, X } from './AppIcons';
import { useTranslation } from '../locales';
import { openExternalUrl, type EnvironmentInfo, type MosVersion } from '../lib/tauri';
import { AUTHOR_SITE_URL } from './TrustCenterView';

export type NavTab =
  | 'dashboard'
  | 'curriculum'
  | 'exam'
  | 'analytics'
  | 'drill'
  | 'donate'
  | 'feedback'
  | 'privacy';

const SIDEBAR_COLLAPSED_KEY = 'mos_studio_sidebar_collapsed';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  version: MosVersion;
  envInfo: EnvironmentInfo;
  hasAvailableUpdate?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

/**
 * Apple SF Symbols-inspired soft, rounded sidebar icons.
 */
function SidebarToggleIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="2.5" y="3.5" width="15" height="13" rx="3.4" />
      <line x1="7.4" y1="4" x2="7.4" y2="16" />
      <line x1="4.7" y1="7.2" x2="5.4" y2="7.2" />
      <line x1="4.7" y1="9.8" x2="5.4" y2="9.8" />
    </svg>
  );
}

function SidebarNavIcon({ tab, active }: { tab: NavTab; active: boolean }) {
  const cls = `h-[18px] w-[18px] shrink-0 transition-colors duration-150 ${
    active
      ? 'text-[#2563eb] dark:text-[#60a5fa]'
      : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'
  }`;

  const fillOpacity = active ? 0.18 : 0;

  if (tab === 'dashboard') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
        <rect x="2.75" y="2.75" width="6.25" height="6.25" rx="2.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
        <rect x="11" y="2.75" width="6.25" height="6.25" rx="2.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
        <rect x="2.75" y="11" width="6.25" height="6.25" rx="2.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
        <rect x="11" y="11" width="6.25" height="6.25" rx="2.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }

  if (tab === 'curriculum') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
        <path
          d="M10 5.4C8.4 4.15 5.9 3.65 3.6 4.1C3.1 4.2 2.75 4.65 2.75 5.15V14.5C2.75 15.15 3.35 15.65 4 15.5C6.15 15.05 8.45 15.45 10 16.6C11.55 15.45 13.85 15.05 16 15.5C16.65 15.65 17.25 15.15 17.25 14.5V5.15C17.25 4.65 16.9 4.2 16.4 4.1C14.1 3.65 11.6 4.15 10 5.4Z"
          fill="currentColor"
          fillOpacity={fillOpacity}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line x1="10" y1="5.5" x2="10" y2="16.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (tab === 'drill') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
        <circle
          cx="10"
          cy="10.75"
          r="6.75"
          fill="currentColor"
          fillOpacity={fillOpacity}
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <path
          d="M10 7.4V10.75L12.3 12.2"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line x1="8.2" y1="2.5" x2="11.8" y2="2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (tab === 'exam') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
        <circle
          cx="10"
          cy="8.3"
          r="5.3"
          fill="currentColor"
          fillOpacity={fillOpacity}
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <path
          d="M6.8 12.7L6.1 17.3L10 15.3L13.9 17.3L13.2 12.7"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M8.1 8.4L9.4 9.7L12 7.1"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (tab === 'analytics') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
        <rect x="3.2" y="10.2" width="3.2" height="6.3" rx="1.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
        <rect x="8.4" y="6.6" width="3.2" height="9.9" rx="1.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
        <rect x="13.6" y="3.5" width="3.2" height="13" rx="1.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }

  if (tab === 'donate') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
        <path
          d="M4 8.2H13.6V12.1C13.6 14.3 11.8 16.1 9.6 16.1H8C5.8 16.1 4 14.3 4 12.1V8.2Z"
          fill="currentColor"
          fillOpacity={fillOpacity}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M13.6 9.1H14.9C16 9.1 16.9 10 16.9 11.1C16.9 12.2 16 13.1 14.9 13.1H13.6"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M7 4.2C7 4.9 7.5 5.2 7.5 5.9M10.4 4.2C10.4 4.9 10.9 5.2 10.9 5.9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (tab === 'feedback') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
        <path
          d="M3.25 6.4C3.25 4.7 4.65 3.3 6.35 3.3H13.65C15.35 3.3 16.75 4.7 16.75 6.4V11.3C16.75 13 15.35 14.4 13.65 14.4H8.6L5.1 16.8C4.7 17.08 4.15 16.8 4.15 16.3V14.1C3.6 13.5 3.25 12.45 3.25 11.3V6.4Z"
          fill="currentColor"
          fillOpacity={fillOpacity}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="7.4" cy="8.9" r="0.9" fill="currentColor" />
        <circle cx="10" cy="8.9" r="0.9" fill="currentColor" />
        <circle cx="12.6" cy="8.9" r="0.9" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
      <path d="M3.25 6.5H10.5M14.5 6.5H16.75" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="12.5" cy="6.5" r="2.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
      <path d="M3.25 13.5H5.5M9.5 13.5H16.75" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="7.5" cy="13.5" r="2.1" fill="currentColor" fillOpacity={fillOpacity} stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function SidebarWaveBackground() {
  const uid = useId().replace(/:/g, '');
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-gradient-to-b from-[#ffffff] via-[#f7fafe] to-[#eff5fd] dark:from-[#070b15] dark:via-[#080f21] dark:to-[#0a142b]"
    >
      {/* Light mode: subtle icy-blue wave motif over clean white base */}
      <svg
        viewBox="0 0 244 820"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full dark:hidden"
      >
        <defs>
          <radialGradient id={`${uid}-lglow`} cx="68%" cy="76%" r="55%">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.1" />
            <stop offset="60%" stopColor="#60a5fa" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-lw1`} x1="0" y1="470" x2="244" y2="780" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.015" />
          </linearGradient>
          <linearGradient id={`${uid}-lw2`} x1="0" y1="530" x2="244" y2="790" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.08" />
            <stop offset="60%" stopColor="#2563eb" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.025" />
          </linearGradient>
          <linearGradient id={`${uid}-lw3`} x1="0" y1="620" x2="244" y2="820" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.1" />
            <stop offset="65%" stopColor="#3b82f6" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#93c5fd" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id={`${uid}-lrim`} x1="0" y1="0" x2="244" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.04" />
            <stop offset="50%" stopColor="#2563eb" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.04" />
          </linearGradient>
        </defs>

        <rect width="244" height="820" fill={`url(#${uid}-lglow)`} />
        <path
          d="M0 515 C58 492, 148 530, 244 612 L244 820 L0 820 Z"
          fill={`url(#${uid}-lw1)`}
        />
        <path
          d="M0 585 C72 562, 164 608, 244 686 L244 820 L0 820 Z"
          fill={`url(#${uid}-lw2)`}
        />
        <path
          d="M0 585 C72 562, 164 608, 244 686"
          stroke={`url(#${uid}-lrim)`}
          strokeWidth="1"
        />
        <path
          d="M0 688 C74 646, 152 612, 244 624 L244 820 L0 820 Z"
          fill={`url(#${uid}-lw3)`}
        />
        <path
          d="M0 688 C74 646, 152 612, 244 624"
          stroke={`url(#${uid}-lrim)`}
          strokeWidth="1"
          strokeOpacity="0.65"
        />
      </svg>

      {/* Dark mode: toned-down, silky midnight-navy waves matching #070b15 */}
      <svg
        viewBox="0 0 244 820"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="hidden h-full w-full dark:block"
      >
        <defs>
          <radialGradient id={`${uid}-dglow`} cx="68%" cy="76%" r="55%">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.16" />
            <stop offset="60%" stopColor="#1d4ed8" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#070b15" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-dw1`} x1="0" y1="470" x2="244" y2="780" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1e3a8a" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0f2557" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id={`${uid}-dw2`} x1="0" y1="530" x2="244" y2="790" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.14" />
            <stop offset="60%" stopColor="#1d4ed8" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#172554" stopOpacity="0.05" />
          </linearGradient>
          <linearGradient id={`${uid}-dw3`} x1="0" y1="620" x2="244" y2="820" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1e40af" stopOpacity="0.18" />
            <stop offset="65%" stopColor="#2563eb" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#091229" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={`${uid}-drim`} x1="0" y1="0" x2="244" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.02" />
            <stop offset="50%" stopColor="#93c5fd" stopOpacity="0.11" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <rect width="244" height="820" fill={`url(#${uid}-dglow)`} />
        <path
          d="M0 515 C58 492, 148 530, 244 612 L244 820 L0 820 Z"
          fill={`url(#${uid}-dw1)`}
        />
        <path
          d="M0 585 C72 562, 164 608, 244 686 L244 820 L0 820 Z"
          fill={`url(#${uid}-dw2)`}
        />
        <path
          d="M0 585 C72 562, 164 608, 244 686"
          stroke={`url(#${uid}-drim)`}
          strokeWidth="1"
        />
        <path
          d="M0 688 C74 646, 152 612, 244 624 L244 820 L0 820 Z"
          fill={`url(#${uid}-dw3)`}
        />
        <path
          d="M0 688 C74 646, 152 612, 244 624"
          stroke={`url(#${uid}-drim)`}
          strokeWidth="1"
          strokeOpacity="0.65"
        />
      </svg>
    </div>
  );
}

export function Sidebar({
  activeTab,
  onSelectTab,
  version: _version,
  envInfo: _envInfo,
  hasAvailableUpdate = false,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const { lang, t } = useTranslation();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      return next;
    });
  };

  const items: { id: NavTab; label: string }[] = [
    { id: 'dashboard', label: t.nav.dashboard },
    { id: 'curriculum', label: t.nav.curriculum },
    { id: 'drill', label: t.nav.drill },
    { id: 'exam', label: t.nav.exam },
    { id: 'analytics', label: t.nav.analytics },
  ];

  const handleSelect = (tab: NavTab) => {
    onSelectTab(tab);
    onCloseMobile?.();
  };

  const renderSidebar = (isMobileDrawer: boolean) => {
    const isCollapsed = !isMobileDrawer && collapsed;
    const toggleTitle = isCollapsed ? t.topbar.expandSidebar : t.topbar.collapseSidebar;

    return (
      <aside
        className={`relative flex h-full shrink-0 flex-col overflow-hidden border-r border-[var(--border-hairline)] bg-[var(--surface-sidebar)] text-[var(--text-primary)] transition-[width] duration-200 ${
          isCollapsed ? 'w-[64px]' : 'w-[244px]'
        }`}
      >
        <SidebarWaveBackground />

        {/* Brand header — draggable on desktop; Expanded: static logo + MOS Desk + right toggle button; Collapsed: logo swaps to toggle on hover */}
        <div
          data-tauri-drag-region={!isMobileDrawer ? true : undefined}
          className={`relative z-10 flex h-14 items-center ${
            isCollapsed ? 'justify-center px-2.5' : 'justify-between gap-2 px-3.5'
          }`}
        >
          {isCollapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              title={toggleTitle}
              aria-label={toggleTitle}
              aria-expanded={false}
              className="group relative flex h-9 w-full items-center justify-center rounded-[10px] border border-transparent transition-colors duration-150 hover:bg-[#2563eb]/[0.07] dark:hover:bg-[#60a5fa]/[0.12]"
            >
              <img
                src="/logo-mark.png"
                alt={t.app.name}
                className="h-7 w-7 rounded-lg object-contain transition-opacity duration-150 group-hover:opacity-0"
              />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[var(--text-muted)] opacity-0 transition-all duration-150 group-hover:text-[#2563eb] group-hover:opacity-100 dark:group-hover:text-[#60a5fa]">
                <SidebarToggleIcon className="h-[18px] w-[18px]" />
              </span>
            </button>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src="/logo-mark.png"
                  alt={t.app.name}
                  className="h-8 w-8 shrink-0 rounded-lg object-contain"
                />
                <div className="truncate text-[15.5px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {t.app.name}
                </div>
              </div>

              {isMobileDrawer ? (
                onCloseMobile && (
                  <button
                    type="button"
                    onClick={onCloseMobile}
                    aria-label={t.topbar.closeMenu}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                  >
                    <X className="h-4 w-4" strokeWidth={1.6} />
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  title={toggleTitle}
                  aria-label={toggleTitle}
                  aria-expanded={true}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-muted)] transition-colors duration-150 hover:bg-[#2563eb]/[0.07] hover:text-[#2563eb] dark:hover:bg-[#60a5fa]/[0.12] dark:hover:text-[#60a5fa]"
                >
                  <SidebarToggleIcon className="h-[18px] w-[18px]" />
                </button>
              )}
            </>
          )}
        </div>

        {/* Navigation links — modern duotone glyphs + clean tinted active state */}
        <nav
          className="relative z-10 flex-1 space-y-0.5 px-2.5 pt-2"
          aria-label={lang === 'vi' ? 'Điều hướng chính' : 'Main navigation'}
        >
          {items.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                title={isCollapsed ? item.label : undefined}
                aria-label={isCollapsed ? item.label : undefined}
                className={`group relative flex h-9 w-full items-center rounded-[10px] text-left text-[13px] font-medium tracking-[-0.008em] transition-colors duration-150 ${
                  isCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                } ${
                  active
                    ? 'nav-pill-active'
                    : 'border border-transparent text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
                }`}
              >
                <SidebarNavIcon tab={item.id} active={active} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Refined seamless bottom utility footer — text-only when expanded, duotone icons when collapsed */}
        <div className="relative z-10 px-2.5 pb-3.5 pt-2">
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => handleSelect('donate')}
              aria-current={activeTab === 'donate' ? 'page' : undefined}
              title={isCollapsed ? t.trust.donateBtn : undefined}
              aria-label={isCollapsed ? t.trust.donateBtn : undefined}
              className={`group flex w-full items-center rounded-[10px] text-left font-medium transition-colors duration-150 ${
                isCollapsed ? 'h-9 justify-center px-0' : 'h-8 px-2.5 text-[12.5px]'
              } ${
                activeTab === 'donate'
                  ? 'nav-pill-active'
                  : 'border border-transparent text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
              }`}
            >
              {isCollapsed ? (
                <SidebarNavIcon tab="donate" active={activeTab === 'donate'} />
              ) : (
                <span className="truncate">{t.trust.donateBtn}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSelect('feedback')}
              aria-current={activeTab === 'feedback' ? 'page' : undefined}
              title={isCollapsed ? t.trust.feedbackBtn : undefined}
              aria-label={isCollapsed ? t.trust.feedbackBtn : undefined}
              className={`group flex w-full items-center rounded-[10px] text-left font-medium transition-colors duration-150 ${
                isCollapsed ? 'h-9 justify-center px-0' : 'h-8 px-2.5 text-[12.5px]'
              } ${
                activeTab === 'feedback'
                  ? 'nav-pill-active'
                  : 'border border-transparent text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
              }`}
            >
              {isCollapsed ? (
                <SidebarNavIcon tab="feedback" active={activeTab === 'feedback'} />
              ) : (
                <span className="truncate">{t.trust.feedbackBtn}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSelect('privacy')}
              aria-current={activeTab === 'privacy' ? 'page' : undefined}
              title={isCollapsed ? t.trust.privacyBtn : undefined}
              aria-label={isCollapsed ? t.trust.privacyBtn : undefined}
              className={`group relative flex w-full items-center rounded-[10px] text-left font-medium transition-colors duration-150 ${
                isCollapsed ? 'h-9 justify-center px-0' : 'h-8 justify-between px-2.5 text-[12.5px]'
              } ${
                activeTab === 'privacy'
                  ? 'nav-pill-active'
                  : 'border border-transparent text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
              }`}
            >
              {isCollapsed ? (
                <>
                  <SidebarNavIcon tab="privacy" active={activeTab === 'privacy'} />
                  {hasAvailableUpdate && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[#2563eb] dark:bg-[#60a5fa]"
                    />
                  )}
                </>
              ) : (
                <>
                  <span className="truncate">{t.trust.privacyBtn}</span>
                  {hasAvailableUpdate && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563eb] dark:bg-[#60a5fa]"
                    />
                  )}
                </>
              )}
            </button>

            {!isCollapsed && (
              <div className="px-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => openExternalUrl(AUTHOR_SITE_URL).catch(() => {})}
                  className="group inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]/85 transition-colors duration-150 hover:text-[var(--text-primary)]"
                >
                  <span>{t.trust.watermarkPrefix}</span>
                  <span className="font-medium text-[var(--text-secondary)] underline-offset-2 transition-colors group-hover:text-[var(--text-primary)] group-hover:underline">
                    {t.trust.watermarkName}
                  </span>
                  <ArrowUpRight
                    className="h-3 w-3 shrink-0 opacity-0 transition-[opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-80"
                    strokeWidth={1.75}
                  />
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
    );
  };

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden h-full lg:block">{renderSidebar(false)}</div>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 transition-opacity"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderSidebar(true)}</div>
        </div>
      )}
    </>
  );
}
