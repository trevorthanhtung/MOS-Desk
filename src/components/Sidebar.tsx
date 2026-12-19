import { useId, useState } from 'react';
import {
  Award,
  BarChart2,
  BookOpen,
  Coffee,
  Home,
  MessageSquare,
  PanelLeft,
  Settings,
  Zap,
} from 'lucide-react';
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

function SidebarNavIcon({ tab, active }: { tab: NavTab; active: boolean }) {
  const cls = `h-[17px] w-[17px] shrink-0 transition-colors duration-150 ${
    active
      ? 'text-[var(--text-primary)]'
      : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'
  }`;
  const sw = active ? 1.85 : 1.65;

  switch (tab) {
    case 'dashboard':
      return <Home className={cls} strokeWidth={sw} aria-hidden="true" />;
    case 'curriculum':
      return <BookOpen className={cls} strokeWidth={sw} aria-hidden="true" />;
    case 'drill':
      return <Zap className={cls} strokeWidth={sw} aria-hidden="true" />;
    case 'exam':
      return <Award className={cls} strokeWidth={sw} aria-hidden="true" />;
    case 'analytics':
      return <BarChart2 className={cls} strokeWidth={sw} aria-hidden="true" />;
    case 'donate':
      return <Coffee className={cls} strokeWidth={sw} aria-hidden="true" />;
    case 'feedback':
      return <MessageSquare className={cls} strokeWidth={sw} aria-hidden="true" />;
    default:
      return <Settings className={cls} strokeWidth={sw} aria-hidden="true" />;
  }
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
              className="group relative flex h-9 w-full items-center justify-center rounded-[10px] border border-transparent transition-colors duration-150 hover:bg-black/[0.045] dark:hover:bg-white/[0.06]"
            >
              <img
                src="/logo-mark.png"
                alt={t.app.name}
                className="h-7 w-7 rounded-lg object-contain transition-opacity duration-150 group-hover:opacity-0"
              />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[var(--text-muted)] opacity-0 transition-all duration-150 group-hover:text-[var(--text-primary)] group-hover:opacity-100">
                <PanelLeft className="h-[17px] w-[17px]" strokeWidth={1.65} />
              </span>
            </button>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src="/logo-mark.png"
                  alt={t.app.name}
                  className="h-7 w-7 shrink-0 rounded-lg object-contain"
                />
                <div className="truncate text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {t.app.name}
                </div>
              </div>

              {isMobileDrawer ? (
                onCloseMobile && (
                  <button
                    type="button"
                    onClick={onCloseMobile}
                    aria-label={t.topbar.closeMenu}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-muted)] transition-colors hover:bg-black/[0.045] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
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
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-muted)] transition-colors duration-150 hover:bg-black/[0.045] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                >
                  <PanelLeft className="h-[17px] w-[17px]" strokeWidth={1.65} />
                </button>
              )}
            </>
          )}
        </div>

        {/* Navigation links — clean monochrome active pill */}
        <nav
          className="relative z-10 flex-1 space-y-1 px-2.5 pt-2"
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
                className={`group relative flex h-9 w-full items-center rounded-[10px] text-left text-[13.5px] tracking-[-0.01em] transition-colors duration-150 ${
                  isCollapsed ? 'justify-center px-0' : 'gap-3 px-3'
                } ${
                  active
                    ? 'nav-pill-active font-semibold'
                    : 'border border-transparent font-medium text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
                }`}
              >
                <SidebarNavIcon tab={item.id} active={active} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Refined seamless bottom utility footer */}
        <div className="relative z-10 px-2.5 pb-3.5 pt-2">
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => handleSelect('donate')}
              aria-current={activeTab === 'donate' ? 'page' : undefined}
              title={isCollapsed ? t.trust.donateBtn : undefined}
              aria-label={isCollapsed ? t.trust.donateBtn : undefined}
              className={`group flex w-full items-center rounded-[10px] text-left transition-colors duration-150 ${
                isCollapsed ? 'h-9 justify-center px-0' : 'h-8 px-3 text-[12.5px]'
              } ${
                activeTab === 'donate'
                  ? 'nav-pill-active font-semibold'
                  : 'border border-transparent font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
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
              className={`group flex w-full items-center rounded-[10px] text-left transition-colors duration-150 ${
                isCollapsed ? 'h-9 justify-center px-0' : 'h-8 px-3 text-[12.5px]'
              } ${
                activeTab === 'feedback'
                  ? 'nav-pill-active font-semibold'
                  : 'border border-transparent font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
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
              className={`group relative flex w-full items-center rounded-[10px] text-left transition-colors duration-150 ${
                isCollapsed ? 'h-9 justify-center px-0' : 'h-8 justify-between px-3 text-[12.5px]'
              } ${
                activeTab === 'privacy'
                  ? 'nav-pill-active font-semibold'
                  : 'border border-transparent font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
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
