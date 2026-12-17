import { useEffect, useState } from 'react';
import { Menu, Minus, Moon, RestoreWindow, Square, Sun, X } from './AppIcons';
import { useTranslation } from '../locales';
import {
  closeAppWindow,
  isTauriDesktop,
  minimizeAppWindow,
  subscribeWindowMaximized,
  toggleMaximizeAppWindow,
  type MosSubject,
  type MosVersion,
} from '../lib/tauri';
import { OfficeAppLogo } from './SubjectBadge';

interface TopBarProps {
  version: MosVersion;
  onChangeVersion: (v: MosVersion) => void;
  subjectFilter: MosSubject | 'all';
  onChangeSubject: (s: MosSubject | 'all') => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  focusMode?: boolean;
  hideContextFilters?: boolean;
  onOpenMobileMenu?: () => void;
}

const VERSIONS: MosVersion[] = ['2016', '2019', '365'];

export function TopBar({
  version,
  onChangeVersion,
  subjectFilter,
  onChangeSubject,
  theme,
  onToggleTheme,
  focusMode = false,
  hideContextFilters = false,
  onOpenMobileMenu,
}: TopBarProps) {
  const { lang, setLang, t } = useTranslation();
  const isDesktop = isTauriDesktop();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: (() => void) | undefined;
    void subscribeWindowMaximized(setIsMaximized).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [isDesktop]);

  const subjects: { id: MosSubject; label: string }[] = [
    { id: 'word', label: t.common.word },
    { id: 'excel', label: t.common.excel },
    { id: 'powerpoint', label: t.common.powerpoint },
  ];

  return (
    <header
      data-tauri-drag-region={isDesktop ? true : undefined}
      onDoubleClick={() => {
        if (isDesktop) void toggleMaximizeAppWindow();
      }}
      className={`relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 bg-[var(--surface-canvas)] pl-4 sm:pl-7 ${
        isDesktop ? 'pr-2.5' : 'pr-4 sm:pr-7'
      }`}
    >
      {focusMode ? (
        <div
          data-tauri-drag-region={isDesktop ? true : undefined}
          className="flex min-w-0 items-center gap-2.5"
        >
          <img
            src="/logo-mark.png"
            alt={t.app.name}
            className="pointer-events-none h-6 w-6 shrink-0 rounded-md object-contain"
          />
          <span className="pointer-events-none truncate text-[14px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            {t.app.name}
          </span>
        </div>
      ) : (
        <div
          onDoubleClick={(e) => e.stopPropagation()}
          className="flex min-w-0 items-center gap-3"
        >
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label={t.topbar.openMenu}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.07] lg:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.6} />
            </button>
          )}

          {/* MOS Version Switcher & Subject Filter */}
          {!hideContextFilters && (
            <>
              <div
                role="group"
                aria-label={t.topbar.versionLabel}
                className="inline-flex shrink-0 items-center gap-0.5 rounded-[10px] border border-[var(--border-hairline)] bg-black/[0.035] p-[3px] dark:bg-white/[0.04]"
              >
                {VERSIONS.map((v) => {
                  const active = version === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onChangeVersion(v)}
                      aria-pressed={active}
                      className={`h-7 whitespace-nowrap rounded-[7px] px-2.5 text-[12.5px] font-medium tabular-nums transition-colors duration-150 sm:px-3 ${
                        active
                          ? 'surface-raised-active text-[var(--text-primary)]'
                          : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="hidden sm:inline">MOS </span>
                      {v}
                    </button>
                  );
                })}
              </div>

              <div
                className="hidden items-center gap-1 md:flex"
                role="group"
                aria-label={t.topbar.subjectAll}
              >
                <span aria-hidden="true" className="mr-1.5 h-3.5 w-px bg-[var(--border-hairline)]" />
                {subjects.map((s) => {
                  const active = subjectFilter === s.id;
                  const dimmed = subjectFilter !== 'all' && !active;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onChangeSubject(active ? 'all' : s.id)}
                      aria-pressed={active}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium transition-[background-color,color,opacity,border-color] duration-150 ${
                        active
                          ? 'surface-raised-active text-[var(--text-primary)]'
                          : 'border border-transparent text-[var(--text-secondary)] hover:bg-black/[0.045] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
                      } ${dimmed ? 'opacity-55 hover:opacity-100' : ''}`}
                    >
                      <OfficeAppLogo subject={s.id} className="h-[15px] w-[15px]" />
                      <span>{s.label}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Empty center drag handle */}
      <div
        data-tauri-drag-region={isDesktop ? true : undefined}
        className="h-full min-w-[24px] flex-1"
      />

      {/* Right utilities: flat native-style Theme, Language & integrated frameless window controls */}
      <div
        onDoubleClick={(e) => e.stopPropagation()}
        className="flex shrink-0 items-center gap-1"
      >
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors duration-150 hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.07]"
          title={theme === 'dark' ? t.topbar.themeLight : t.topbar.themeDark}
          aria-label={theme === 'dark' ? t.topbar.themeLight : t.topbar.themeDark}
        >
          {theme === 'dark' ? (
            <Sun className="h-[15px] w-[15px]" strokeWidth={1.7} />
          ) : (
            <Moon className="h-[15px] w-[15px]" strokeWidth={1.7} />
          )}
        </button>

        <button
          type="button"
          onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
          className="inline-flex h-8 min-w-[34px] items-center justify-center rounded-lg px-2 text-[12px] font-semibold tracking-[0.02em] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.07]"
          title={lang === 'vi' ? 'Đổi ngôn ngữ' : 'Switch language'}
          aria-label={
            lang === 'vi'
              ? `Đổi ngôn ngữ (${lang.toUpperCase()})`
              : `Switch language (${lang.toUpperCase()})`
          }
        >
          {lang.toUpperCase()}
        </button>

        {isDesktop && (
          <>
            <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-[var(--border-hairline)]" />
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => void minimizeAppWindow()}
                title={lang === 'vi' ? 'Thu nhỏ' : 'Minimize'}
                aria-label={lang === 'vi' ? 'Thu nhỏ' : 'Minimize'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-black/[0.06] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08]"
              >
                <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => {
                  void toggleMaximizeAppWindow().then(setIsMaximized);
                }}
                title={
                  isMaximized
                    ? lang === 'vi'
                      ? 'Khôi phục'
                      : 'Restore'
                    : lang === 'vi'
                      ? 'Phóng to'
                      : 'Maximize'
                }
                aria-label={
                  isMaximized
                    ? lang === 'vi'
                      ? 'Khôi phục'
                      : 'Restore'
                    : lang === 'vi'
                      ? 'Phóng to'
                      : 'Maximize'
                }
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-black/[0.06] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08]"
              >
                {isMaximized ? (
                  <RestoreWindow className="h-3.5 w-3.5" strokeWidth={1.65} />
                ) : (
                  <Square className="h-3 w-3" strokeWidth={1.7} />
                )}
              </button>
              <button
                type="button"
                onClick={() => void closeAppWindow()}
                title={lang === 'vi' ? 'Đóng' : 'Close'}
                aria-label={lang === 'vi' ? 'Đóng' : 'Close'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[#e11d48] hover:text-white"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.8} />
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
