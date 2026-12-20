import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  X,
} from './AppIcons';
import { useTranslation } from '../locales';
import {
  checkForUpdate,
  checkOfficeHealth,
  closeAppWindow,
  downloadAndRunUpdate,
  exportProgressJsonNative,
  importProgressJsonNative,
  isTauriDesktop,
  openExternalUrl,
  openWorkspaceFolder,
  type EnvironmentInfo,
  type MosSubject,
  type MosVersion,
  type OfficeHealthReport,
  type UpdateCheckResult,
  type UpdateDownloadProgress,
} from '../lib/tauri';
import {
  parseProgressBackup,
  serializeProgressBackup,
  todayIso,
  type UserProgressState,
} from '../lib/storage';
import { OfficeAppLogo } from './SubjectBadge';

export const AUTHOR_SITE_URL = 'https://tranthanhtung-trevor.vercel.app/';
export const AUTHOR_EMAIL = 'trevorthanhtung@gmail.com';
const APP_VERSION = '1.0.0';

interface TrustCenterViewProps {
  mode: 'donate' | 'feedback' | 'privacy';
  version: MosVersion;
  envInfo: EnvironmentInfo;
  envReady?: boolean;
  progress: UserProgressState;
  theme: 'light' | 'dark';
  onChangeTheme: (next: 'light' | 'dark') => void;
  updateInfo: UpdateCheckResult | null;
  onUpdateInfoChange: (next: UpdateCheckResult | null) => void;
  initialLegalTab?: 'appearance' | 'data' | 'privacy' | 'terms' | null;
  onConsumeInitialLegalTab?: () => void;
  onImportProgress: (next: UserProgressState) => void;
  onOpenPrivacyPage: () => void;
  onResetProgress: () => Promise<void>;
}

const SOCIAL_LINKS = [
  { label: 'Facebook', handle: 'tthanhtung2306', url: 'https://www.facebook.com/tthanhtung2306/' },
  { label: 'Instagram', handle: '@_.thanhtungg._', url: 'https://www.instagram.com/_.thanhtungg._/' },
  { label: 'YouTube', handle: '@kat.thanhtungg', url: 'https://www.youtube.com/@kat.thanhtungg' },
  { label: 'YouTube - Tiệm Đêm', handle: '@tiemdem', url: 'https://www.youtube.com/@tiemdem' },
  { label: 'TikTok', handle: '@kat.thanhtungg', url: 'https://www.tiktok.com/@kat.thanhtungg' },
  { label: 'GitHub', handle: 'trevorthanhtung', url: 'https://github.com/trevorthanhtung' },
] as const;

const BANK_ACCOUNT = '0816158215';
const BANK_OWNER = 'TRAN THANH TUNG';

function CustomCheckbox({
  checked,
  onToggle,
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  label: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5 text-xs">
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={onToggle}
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
          checked
            ? 'border-[#2563eb] bg-[#2563eb] text-white dark:border-[#3b82f6] dark:bg-[#3b82f6]'
            : 'border-[var(--border-strong)] bg-[var(--surface-card)] hover:border-[var(--text-secondary)]'
        }`}
      >
        {checked && <Check className="h-2.5 w-2.5" strokeWidth={2.75} />}
      </button>
      <span
        onClick={onToggle}
        className="cursor-pointer leading-relaxed text-[var(--text-secondary)] select-none"
      >
        {label}
      </span>
    </div>
  );
}

export function TrustCenterView({
  mode,
  version,
  envInfo,
  envReady = true,
  progress,
  theme,
  onChangeTheme,
  updateInfo,
  onUpdateInfoChange,
  initialLegalTab = null,
  onConsumeInitialLegalTab,
  onImportProgress,
  onOpenPrivacyPage,
  onResetProgress,
}: TrustCenterViewProps) {
  const { lang, setLang, t } = useTranslation();
  const isDesktop = isTauriDesktop();
  const appVersion = envInfo.appVersion || APP_VERSION;

  const [feedbackType, setFeedbackType] = useState<'bug' | 'feature' | 'other'>('bug');
  const [legalTab, setLegalTab] = useState<'appearance' | 'data' | 'privacy' | 'terms'>('appearance');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [includeEnv, setIncludeEnv] = useState(true);
  const [consentChecked, setConsentChecked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);

  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [pendingRestore, setPendingRestore] = useState<UserProgressState | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress | null>(null);
  const [updateDownloadError, setUpdateDownloadError] = useState<string | null>(null);
  const [updateErrorNote, setUpdateErrorNote] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [officeHealth, setOfficeHealth] = useState<OfficeHealthReport | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const hasAutoCheckedRef = useRef(false);
  const hasAutoCheckedUpdateRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    if (initialLegalTab) {
      setLegalTab(initialLegalTab);
      onConsumeInitialLegalTab?.();
    }
  }, [initialLegalTab, onConsumeInitialLegalTab]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const canConfirmClear =
    confirmInput.trim().toUpperCase() === t.trust.clearModalKeyword.toUpperCase();

  useEffect(() => {
    if (!confirmClear) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setConfirmClear(false);
        setConfirmInput('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmClear]);

  useEffect(() => {
    if (!pendingRestore) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPendingRestore(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingRestore]);

  const handleBackupProgress = async () => {
    try {
      const json = serializeProgressBackup(progress);
      const outcome = await exportProgressJsonNative(json, `MOS-Desk-Backup-${todayIso()}.json`);
      if (outcome === 'saved') {
        showToast(t.trust.backupSuccess);
      }
    } catch (err) {
      showToast(String(err));
    }
  };

  const handlePickRestoreFile = async () => {
    try {
      const raw = await importProgressJsonNative();
      if (!raw) return;
      const parsed = parseProgressBackup(raw);
      setPendingRestore(parsed);
    } catch {
      showToast(t.trust.restoreInvalid);
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    onImportProgress(pendingRestore);
    setPendingRestore(null);
    showToast(t.trust.restoreSuccess);
  };

  const handleCheckForUpdate = useCallback(
    async (silent = false) => {
      if (!isDesktop || checkingUpdate || installingUpdate) return;
      setCheckingUpdate(true);
      setUpdateErrorNote(null);
      try {
        const res = await checkForUpdate();
        onUpdateInfoChange(res);
      } catch {
        if (!silent) {
          setUpdateErrorNote(t.trust.updateOfflineNote);
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [isDesktop, checkingUpdate, installingUpdate, onUpdateInfoChange, t.trust.updateOfflineNote]
  );

  const handleInstallUpdate = async () => {
    if (!updateInfo?.downloadUrl || installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateModalOpen(true);
    setUpdateDownloadError(null);
    setUpdateErrorNote(null);
    setUpdateProgress((prev) =>
      prev && prev.downloadedBytes > 0
        ? { ...prev, stage: 'downloading' }
        : { stage: 'downloading', downloadedBytes: 0, totalBytes: 0, percent: 0 }
    );
    try {
      await downloadAndRunUpdate(updateInfo.downloadUrl, updateInfo.sha256, (progress) => {
        setUpdateProgress(progress);
      });
      await closeAppWindow();
    } catch (err) {
      setInstallingUpdate(false);
      setUpdateDownloadError(String(err));
    }
  };

  const runLiveOfficeCheck = useCallback(async () => {
    if (!isDesktop) return;
    setCheckingHealth(true);
    try {
      const report = await checkOfficeHealth();
      if (report) setOfficeHealth(report);
    } catch {
      // Keep fallback status from envInfo if probe fails
    } finally {
      setCheckingHealth(false);
    }
  }, [isDesktop]);

  useEffect(() => {
    if (
      mode === 'privacy' &&
      isDesktop &&
      !officeHealth &&
      !checkingHealth &&
      !hasAutoCheckedRef.current
    ) {
      hasAutoCheckedRef.current = true;
      void runLiveOfficeCheck();
    }
  }, [mode, isDesktop, officeHealth, checkingHealth, runLiveOfficeCheck]);

  useEffect(() => {
    if (
      mode === 'privacy' &&
      legalTab === 'data' &&
      isDesktop &&
      !updateInfo &&
      !checkingUpdate &&
      !hasAutoCheckedUpdateRef.current
    ) {
      hasAutoCheckedUpdateRef.current = true;
      void handleCheckForUpdate(true);
    }
  }, [mode, legalTab, isDesktop, updateInfo, checkingUpdate, handleCheckForUpdate]);

  const isCheckingOffice = checkingHealth || (isDesktop && !envReady && !officeHealth);

  const feedbackTypeLabel =
    feedbackType === 'bug'
      ? t.trust.typeBug
      : feedbackType === 'feature'
        ? t.trust.typeFeature
        : t.trust.typeOther;

  const buildReportBody = () => {
    const lines: string[] = [`[${feedbackTypeLabel}]`, '', message.trim()];
    if (contact.trim()) {
      lines.push('', `Contact: ${contact.trim()}`);
    }
    if (includeEnv) {
      const officeSummary = [
        `Word: ${envInfo.hasWord ? 'OK' : 'No'}`,
        `Excel: ${envInfo.hasExcel ? 'OK' : 'No'}`,
        `PowerPoint: ${envInfo.hasPowerpoint ? 'OK' : 'No'}`,
      ].join(' - ');
      lines.push(
        '',
        '---',
        `MOS Desk v${appVersion} (${isDesktop ? 'Desktop' : 'Web'}) - MOS ${version} - ${officeSummary}`
      );
    }
    return lines.join('\n');
  };

  const canSendFeedback = message.trim().length > 0 && consentChecked;

  const handleSendEmail = async () => {
    if (!canSendFeedback) return;
    const subject = encodeURIComponent(`[MOS Desk] ${feedbackTypeLabel}`);
    const body = encodeURIComponent(buildReportBody());
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(AUTHOR_EMAIL)}&su=${subject}&body=${body}`;
    await openExternalUrl(gmailUrl).catch(() => {});
  };

  const handleCopyReport = async () => {
    if (!message.trim()) return;
    try {
      await navigator.clipboard.writeText(buildReportBody());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(AUTHOR_EMAIL);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleConfirmClear = async () => {
    if (!canConfirmClear) return;
    await onResetProgress();
    setConfirmClear(false);
    setConfirmInput('');
    showToast(t.trust.clearDataDone);
  };

  const handleCopyBankAccount = async () => {
    try {
      await navigator.clipboard.writeText(BANK_ACCOUNT);
      setCopiedAccount(true);
      showToast(t.trust.donateCopiedAccount);
      window.setTimeout(() => setCopiedAccount(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  // Dedicated Donate Page (offline VietQR + quick copy + social links)
  if (mode === 'donate') {
    return (
      <div className="mx-auto w-full max-w-[1380px] px-4 pt-3 pb-10 sm:px-7">
        <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left 5 cols: Context, bank details & social links */}
          <div className="space-y-6 lg:col-span-5">
            <header className="space-y-1.5">
              <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
                {t.trust.donatePageTitle}
              </h1>
              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {t.trust.donateDesc}
              </p>
            </header>

            <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] text-xs">
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">{t.trust.donateBankLabel}</span>
                <span className="font-medium text-[var(--text-primary)]">MB Bank</span>
              </div>

              <div className="flex items-center justify-between gap-2 py-3">
                <span className="text-[var(--text-muted)]">{t.trust.donateAccountLabel}</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {BANK_ACCOUNT}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyBankAccount()}
                    title={t.common.copy}
                    aria-label={t.trust.donateAccountLabel}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                  >
                    {copiedAccount ? (
                      <Check
                        className="h-3 w-3 text-emerald-600 dark:text-emerald-400"
                        strokeWidth={2.2}
                      />
                    ) : (
                      <Copy className="h-3 w-3" strokeWidth={1.6} />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">{t.trust.donateOwnerLabel}</span>
                <span className="font-mono text-xs font-medium text-[var(--text-primary)]">
                  {BANK_OWNER}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                {t.trust.donateSocialTitle}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SOCIAL_LINKS.map((s) => (
                  <button
                    key={s.url}
                    type="button"
                    onClick={() => openExternalUrl(s.url).catch(() => {})}
                    className="group flex h-[54px] w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-raised)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium leading-tight text-[var(--text-primary)]">
                        {s.label}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] leading-tight text-[var(--text-muted)]">
                        {s.handle}
                      </div>
                    </div>
                    <ArrowUpRight
                      className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]"
                      strokeWidth={1.65}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right 7 cols: Offline VietQR Card */}
          <section className="surface-card flex flex-col items-center justify-center rounded-2xl p-6 sm:p-8 lg:col-span-7">
            <div className="rounded-xl border border-black/[0.06] bg-white p-3 shadow-xs">
              <img
                src="/donate-qr.svg"
                alt={`VietQR MB Bank ${BANK_ACCOUNT}`}
                className="h-[340px] w-auto object-contain sm:h-[380px]"
              />
            </div>
            <p className="mt-4 text-center text-xs text-[var(--text-muted)]">
              {t.trust.donateQrHint}
            </p>
          </section>
        </div>

        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="surface-card fixed right-5 bottom-5 z-50 flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 shadow-lg"
          >
            <span className="text-xs font-medium text-[var(--text-primary)]">{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              aria-label={t.common.close}
              className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08]"
            >
              <X className="h-3 w-3" strokeWidth={1.8} />
            </button>
          </div>
        )}
      </div>
    );
  }

  // Dedicated Feedback Page
  if (mode === 'feedback') {
    return (
      <div className="mx-auto w-full max-w-[1380px] px-4 pt-3 pb-10 sm:px-7">
        <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left 4 cols: Context + direct contact */}
          <div className="space-y-6 lg:col-span-4">
            <header className="space-y-1.5">
              <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
                {t.trust.feedbackPageTitle}
              </h1>
              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {t.trust.feedbackDesc}
              </p>
            </header>

            <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] text-xs">
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">{t.trust.aboutAuthorLabel}</span>
                <span className="font-medium text-[var(--text-primary)]">
                  Trần Thanh Tùng (thanhtungg.)
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 py-3">
                <span className="text-[var(--text-muted)]">Email</span>
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      openExternalUrl(
                        `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(AUTHOR_EMAIL)}`
                      ).catch(() => {})
                    }
                    className="truncate font-mono text-[11.5px] font-medium text-[var(--text-primary)] underline-offset-2 hover:underline"
                  >
                    {AUTHOR_EMAIL}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyEmail}
                    title={t.common.copy}
                    aria-label={t.common.copy}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                  >
                    {copiedEmail ? (
                      <Check
                        className="h-3 w-3 text-emerald-600 dark:text-emerald-400"
                        strokeWidth={2.2}
                      />
                    ) : (
                      <Copy className="h-3 w-3" strokeWidth={1.6} />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <span className="text-[var(--text-muted)]">Website</span>
                <button
                  type="button"
                  onClick={() => openExternalUrl(AUTHOR_SITE_URL).catch(() => {})}
                  className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] underline-offset-2 hover:underline"
                >
                  <span>thanhtungg.</span>
                  <ArrowUpRight className="h-3 w-3 text-[var(--text-muted)]" strokeWidth={1.7} />
                </button>
              </div>
            </div>

            <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              {t.trust.emailHint}
            </p>
          </div>

          {/* Right 8 cols: Seamless composer */}
          <section className="surface-card overflow-hidden rounded-2xl lg:col-span-8">
            <div className="flex items-center gap-5 border-b border-[var(--border-hairline)] px-5">
              {(
                [
                  { id: 'bug', label: t.trust.typeBug },
                  { id: 'feature', label: t.trust.typeFeature },
                  { id: 'other', label: t.trust.typeOther },
                ] as const
              ).map((cat) => {
                const active = feedbackType === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFeedbackType(cat.id)}
                    className={`relative py-3 text-xs font-medium transition-colors ${
                      active
                        ? 'font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {cat.label}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563eb] dark:bg-[#60a5fa]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <textarea
              id="feedback-message"
              aria-label={t.trust.messageLabel}
              rows={7}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t.trust.messagePlaceholder}
              className="block w-full resize-none bg-transparent px-5 py-4 text-[14px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />

            <div className="flex items-center gap-3 border-t border-[var(--border-hairline)] px-5 py-2.5">
              <label
                htmlFor="feedback-contact"
                className="shrink-0 text-xs font-medium text-[var(--text-muted)]"
              >
                {t.trust.contactLabel}
              </label>
              <input
                id="feedback-contact"
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder={t.trust.contactPlaceholder}
                className="h-7 w-full bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>

            <div className="space-y-3.5 border-t border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-5 py-4">
              <div className="space-y-2">
                <CustomCheckbox
                  checked={includeEnv}
                  onToggle={() => setIncludeEnv((v) => !v)}
                  label={t.trust.includeEnvLabel}
                />
                <CustomCheckbox
                  checked={consentChecked}
                  onToggle={() => setConsentChecked((v) => !v)}
                  label={
                    <span className="text-[var(--text-primary)]">
                      {t.trust.consentPrefix}{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setLegalTab('privacy');
                          onOpenPrivacyPage();
                        }}
                        className="font-medium text-[#2563eb] underline-offset-2 hover:underline dark:text-[#60a5fa]"
                      >
                        {t.trust.consentLink}
                      </button>
                      .
                    </span>
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={!message.trim()}
                  onClick={handleCopyReport}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {copied ? (
                    <Check
                      className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                      strokeWidth={2.2}
                    />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                  )}
                  <span>{copied ? t.trust.copiedBtn : t.trust.copyReportBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={!canSendFeedback}
                  onClick={handleSendEmail}
                  className="inline-flex h-8 items-center rounded-lg bg-[#2563eb] px-4 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:bg-black/[0.08] disabled:text-[var(--text-muted)] dark:disabled:bg-white/[0.08]"
                >
                  {t.trust.sendEmailBtn}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Unified Privacy, Legal & App Info Page (Balanced 2-column desktop settings layout with items-start)
  const privacyItems = [
    {
      title: t.trust.privacyOfflineTitle,
      body: t.trust.privacyOfflineBody,
    },
    {
      title: t.trust.privacyStorageTitle,
      body: t.trust.privacyStorageBody,
    },
    {
      title: t.trust.privacyPermissionsTitle,
      body: t.trust.privacyPermissionsBody,
    },
  ];

  const termsItems = [
    {
      title: t.trust.termsDisclaimerTitle,
      body: t.trust.termsDisclaimerBody,
    },
    {
      title: t.trust.termsScopeTitle,
      body: t.trust.termsScopeBody,
    },
    {
      title: t.trust.termsSmartScreenTitle,
      body: t.trust.termsSmartScreenBody,
    },
    {
      title: t.trust.termsOpenSourceTitle,
      body: t.trust.termsOpenSourceBody,
    },
  ];

  const activeLegalItems = legalTab === 'privacy' ? privacyItems : termsItems;

  const officeApps: {
    subject: MosSubject;
    label: string;
    fallbackInstalled: boolean;
    health: OfficeHealthReport[MosSubject] | null;
  }[] = [
    {
      subject: 'word',
      label: 'Word',
      fallbackInstalled: envInfo.hasWord,
      health: officeHealth?.word ?? null,
    },
    {
      subject: 'excel',
      label: 'Excel',
      fallbackInstalled: envInfo.hasExcel,
      health: officeHealth?.excel ?? null,
    },
    {
      subject: 'powerpoint',
      label: 'PowerPoint',
      fallbackInstalled: envInfo.hasPowerpoint,
      health: officeHealth?.powerpoint ?? null,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-5 px-4 pt-3 pb-10 sm:px-7">
      {/* Page Header */}
      <header>
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
          {t.trust.privacyPageTitle}
        </h1>
      </header>

      {/* Balanced 2-Column Workspace (items-start eliminates empty card voids) */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        {/* Left 7 cols: Tabbed Privacy & Terms + Integrated Decree 13 Data Reset */}
        <section className="surface-card overflow-hidden rounded-2xl lg:col-span-7">
          <div className="flex flex-wrap items-center gap-5 border-b border-[var(--border-hairline)] px-5 sm:px-6">
            {(
              [
                { id: 'appearance', label: t.trust.tabAppearance },
                { id: 'data', label: t.trust.tabDataUpdates },
                { id: 'privacy', label: t.trust.tabPrivacy },
                { id: 'terms', label: t.trust.tabTerms },
              ] as const
            ).map((tab) => {
              const active = legalTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLegalTab(tab.id)}
                  className={`relative inline-flex items-center gap-1.5 py-3 text-xs font-medium transition-colors ${
                    active
                      ? 'font-semibold text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'data' && updateInfo?.hasUpdate && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-[#2563eb] dark:bg-[#60a5fa]"
                    />
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563eb] dark:bg-[#60a5fa]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {legalTab === 'appearance' ? (
            <div className="divide-y divide-[var(--border-hairline)] px-5 sm:px-6">
              {/* Theme — inset miniature app preview cards */}
              <div className="py-5">
                <h2 className="mb-3 text-[13px] font-medium text-[var(--text-secondary)]">
                  {t.trust.themeLabel}
                </h2>

                <div
                  role="radiogroup"
                  aria-label={t.trust.themeLabel}
                  className="grid grid-cols-2 gap-3.5"
                >
                  {(
                    [
                      { id: 'light', label: t.trust.themeLightOption },
                      { id: 'dark', label: t.trust.themeDarkOption },
                    ] as const
                  ).map((opt) => {
                    const active = theme === opt.id;
                    const isDarkCard = opt.id === 'dark';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => onChangeTheme(opt.id)}
                        className={`group flex flex-col rounded-2xl bg-[var(--surface-card)] p-3 text-left transition-colors ${
                          active
                            ? 'border-[1.5px] border-[#2563eb] dark:border-[#3b82f6]'
                            : 'border border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {/* Inset miniature app preview */}
                        <div
                          aria-hidden="true"
                          className={`flex h-[94px] w-full overflow-hidden rounded-[10px] border ${
                            isDarkCard
                              ? 'border-white/[0.08] bg-[#0c1018]'
                              : 'border-slate-200/80 bg-[#f6f8fc]'
                          }`}
                        >
                          {/* Mini Sidebar */}
                          <div
                            className={`flex w-[16%] min-w-[26px] flex-col gap-1.5 border-r px-1.5 py-2.5 ${
                              isDarkCard
                                ? 'border-white/[0.08] bg-[#12161f]'
                                : 'border-slate-200/80 bg-white'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-3.5 rounded-full ${
                                isDarkCard ? 'bg-slate-400' : 'bg-slate-500'
                              }`}
                            />
                            <span
                              className={`mt-1 h-1.5 w-3.5 rounded-full ${
                                isDarkCard ? 'bg-white/20' : 'bg-slate-200'
                              }`}
                            />
                            <span
                              className={`h-1.5 w-2.5 rounded-full ${
                                isDarkCard ? 'bg-white/10' : 'bg-slate-100'
                              }`}
                            />
                          </div>

                          {/* Mini Content Area */}
                          <div className="flex flex-1 flex-col gap-2 p-2.5">
                            <div className="flex flex-1 gap-2">
                              <div
                                className={`flex-[1.45] rounded-lg border ${
                                  isDarkCard
                                    ? 'border-white/[0.08] bg-[#161b26]'
                                    : 'border-slate-200/80 bg-white'
                                }`}
                              />
                              <div
                                className={`flex-1 rounded-lg ${
                                  isDarkCard ? 'bg-[#1e3f78]' : 'bg-[#163363]'
                                }`}
                              />
                            </div>
                            <div
                              className={`h-4 rounded-md border ${
                                isDarkCard
                                  ? 'border-white/[0.08] bg-[#161b26]'
                                  : 'border-slate-200/80 bg-white'
                              }`}
                            />
                          </div>
                        </div>

                        {/* Label Footer with bare check when selected */}
                        <div className="mt-3 flex items-center justify-between px-0.5">
                          <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            {opt.label}
                          </span>
                          {active && (
                            <Check
                              className="h-4 w-4 text-[#2563eb] dark:text-[#60a5fa]"
                              strokeWidth={2}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Language — aligned 2-column radio tiles */}
              <div className="py-5">
                <h2 className="mb-3 text-[13px] font-medium text-[var(--text-primary)]">
                  {t.trust.languageLabel}
                </h2>

                <div
                  role="radiogroup"
                  aria-label={t.trust.languageLabel}
                  className="grid grid-cols-2 gap-3"
                >
                  {(
                    [
                      { id: 'vi', label: t.trust.langViOption },
                      { id: 'en', label: t.trust.langEnOption },
                    ] as const
                  ).map((opt) => {
                    const active = lang === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setLang(opt.id)}
                        className={`flex items-center justify-center rounded-xl border px-3.5 py-2.5 text-center transition-colors ${
                          active
                            ? 'border-slate-900/30 bg-[var(--surface-card)] font-semibold text-[var(--text-primary)] shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:border-white/30 dark:bg-white/[0.09]'
                            : 'border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span className="text-[13px]">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : legalTab === 'data' ? (
            <div className="divide-y divide-[var(--border-hairline)] px-5 sm:px-6">
              {/* 1. Portable Progress Backup & Restore */}
              <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                    {t.trust.backupTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {t.trust.backupDesc}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleBackupProgress()}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                  >
                    {t.trust.backupBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePickRestoreFile()}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
                  >
                    {t.trust.restoreBtn}
                  </button>
                </div>
              </div>

              {/* 2. Office Workspace Folder */}
              {isDesktop && (
                <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      {t.trust.workspaceTitle}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {t.trust.workspaceDesc}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void openWorkspaceFolder()}
                    className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                  >
                    {t.trust.aboutOpenFolder}
                  </button>
                </div>
              )}

              {/* 3. Local Data Reset */}
              <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                    {t.trust.clearDataTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {t.trust.clearDataDesc}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setConfirmInput('');
                    setConfirmClear(true);
                  }}
                  className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[#b91c1c] transition-colors hover:border-[#b91c1c] hover:bg-[#b91c1c] hover:text-white dark:text-[#f87171] dark:hover:border-[#b91c1c] dark:hover:bg-[#b91c1c] dark:hover:text-white"
                >
                  {t.trust.clearDataBtn}
                </button>
              </div>

              {/* 4. Desktop App Version & Update (Desktop Only) */}
              {isDesktop && (
                <div className="py-4">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                        {t.trust.updateTitle}
                      </h2>
                      <p className="mt-0.5 text-xs tabular-nums text-[var(--text-muted)]">
                        {checkingUpdate
                          ? `v${APP_VERSION} - ${t.trust.updateChecking}`
                          : updateErrorNote
                            ? `v${APP_VERSION} - ${updateErrorNote}`
                            : updateInfo?.hasUpdate
                              ? `${t.trust.updateAvailablePrefix} v${updateInfo.latestVersion} - v${updateInfo.currentVersion} → v${updateInfo.latestVersion}`
                              : `v${updateInfo?.currentVersion ?? APP_VERSION} - ${t.trust.updateUpToDate}`}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {updateInfo?.hasUpdate ? (
                        <button
                          type="button"
                          disabled={installingUpdate}
                          onClick={() => void handleInstallUpdate()}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--text-primary)] px-3 text-xs font-medium text-[var(--surface-card)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          {installingUpdate ? t.trust.updateDownloading : t.trust.updateInstallBtn}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={checkingUpdate || installingUpdate}
                          onClick={() => void handleCheckForUpdate(false)}
                          className="inline-flex h-8 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {checkingUpdate ? t.trust.updateChecking : t.trust.updateCheckBtn}
                        </button>
                      )}
                    </div>
                  </div>

                  {updateInfo?.hasUpdate && (lang === 'vi' ? updateInfo.notesVi : updateInfo.notesEn) && (
                    <p className="mt-2.5 rounded-lg bg-[var(--surface-raised)] px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {lang === 'vi' ? updateInfo.notesVi : updateInfo.notesEn}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] px-5 py-1 sm:px-6">
              {activeLegalItems.map((item) => (
                <div key={item.title} className="py-4">
                  <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                    {item.title}
                  </h2>
                  <p className="mt-1 max-w-[65ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {item.body}
                  </p>
                </div>
              ))}
              {legalTab === 'privacy' && (
                <p className="py-3 text-xs text-[var(--text-muted)]">
                  {t.trust.privacyBadge}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Right 5 cols: App Info + Live Office COM Check */}
        <section className="surface-card overflow-hidden rounded-2xl lg:col-span-5">
          <div className="p-5 sm:px-6">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {t.trust.tabAbout}
            </h2>

            <div className="mt-3.5 divide-y divide-[var(--border-hairline)] text-[12.5px]">
              <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
                <span className="text-[var(--text-muted)]">{t.trust.aboutVersionLabel}</span>
                <span className="text-xs font-medium tabular-nums text-[var(--text-primary)]">
                  {appVersion}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-[var(--text-muted)]">{t.trust.aboutAuthorLabel}</span>
                <span className="font-medium text-[var(--text-primary)]">
                  Trần Thanh Tùng (thanhtungg.)
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                <span className="text-[var(--text-muted)]">Email</span>
                <button
                  type="button"
                  onClick={() =>
                    openExternalUrl(
                      `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(AUTHOR_EMAIL)}`
                    ).catch(() => {})
                  }
                  className="text-xs font-medium text-[var(--text-primary)] underline-offset-2 hover:underline"
                >
                  {AUTHOR_EMAIL}
                </button>
              </div>
            </div>
          </div>

          <div className="border-t border-[var(--border-hairline)] p-5 sm:px-6">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                {t.trust.aboutOfficeTitle}
              </span>
              {isDesktop && (
                <button
                  type="button"
                  disabled={isCheckingOffice}
                  onClick={() => void runLiveOfficeCheck()}
                  className="inline-flex h-6 items-center rounded-md px-2 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-50 dark:hover:bg-white/[0.06]"
                >
                  <span>{isCheckingOffice ? t.trust.aboutChecking : t.trust.aboutRecheckBtn}</span>
                </button>
              )}
            </div>

            <div className="divide-y divide-[var(--border-hairline)]">
              {officeApps.map((app, idx) => {
                const h = app.health;
                const isWorking = h ? h.comVerified : app.fallbackInstalled;
                const isComBroken = Boolean(h && h.installed && !h.comVerified);
                const shimmerWidths = ['w-24', 'w-20', 'w-28'];
                const statusText = isCheckingOffice
                  ? t.trust.aboutChecking
                  : h
                    ? h.comVerified
                      ? h.version
                        ? `${t.trust.aboutReady} (COM v${h.version})`
                        : t.trust.aboutReady
                      : h.installed
                        ? h.detail
                          ? `${t.trust.aboutComError}: ${h.detail}`
                          : t.trust.aboutComError
                        : t.trust.aboutNotFound
                    : app.fallbackInstalled
                      ? t.trust.aboutReady
                      : t.trust.aboutNotFound;

                const shortStatus = isCheckingOffice
                  ? t.trust.aboutChecking
                  : isWorking
                    ? h?.version
                      ? `${t.trust.aboutReady} - v${h.version}`
                      : t.trust.aboutReady
                    : isComBroken
                      ? t.trust.aboutComError
                      : t.trust.aboutNotFound;

                const dotCls = isWorking
                  ? 'bg-emerald-500'
                  : isComBroken
                    ? 'bg-amber-500'
                    : 'bg-slate-400/70 dark:bg-slate-500/70';

                return (
                  <div
                    key={app.subject}
                    title={statusText}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <OfficeAppLogo subject={app.subject} className="h-5 w-5" />
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        {app.label}
                      </span>
                    </div>

                    {isCheckingOffice ? (
                      <span
                        role="status"
                        aria-label={t.trust.aboutChecking}
                        className={`skeleton-shimmer inline-block h-4 shrink-0 rounded-full ${shimmerWidths[idx] ?? 'w-24'}`}
                      />
                    ) : (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium tabular-nums ${
                          isWorking
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isComBroken
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotCls}`} />
                        <span>{shortStatus}</span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {!isCheckingOffice &&
              officeApps.some((a) => Boolean(a.health?.installed && !a.health.comVerified)) && (
                <p className="mt-3 border-l-2 border-amber-500/80 pl-2.5 text-[11.5px] leading-relaxed text-amber-800 dark:text-amber-300">
                  {t.trust.aboutComBrokenTip}
                </p>
              )}
          </div>
        </section>
      </div>

      {/* Bottom-right Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="surface-card fixed right-5 bottom-5 z-50 flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 shadow-lg"
        >
          <span className="text-xs font-medium text-[var(--text-primary)]">{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            aria-label={t.common.close}
            className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08]"
          >
            <X className="h-3 w-3" strokeWidth={1.8} />
          </button>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {pendingRestore && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-backup-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4 backdrop-blur-[1px]"
        >
          <div className="surface-card w-full max-w-[420px] rounded-2xl p-5 shadow-2xl">
            <h3
              id="restore-backup-modal-title"
              className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
            >
              {t.trust.restoreModalTitle}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {t.trust.restoreModalDesc}
            </p>

            <div className="mt-3 divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3.5 text-xs">
              <div className="flex items-center justify-between py-2">
                <span className="text-[var(--text-muted)]">
                  {lang === 'vi' ? 'Lượt thi đã chấm' : 'Graded exam attempts'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                  {pendingRestore.scoreHistory.length}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-[var(--text-muted)]">
                  {lang === 'vi' ? 'Thẻ FSRS' : 'FSRS cards'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                  {Object.keys(pendingRestore.fsrsCards).length}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-[var(--text-muted)]">
                  {lang === 'vi' ? 'Câu hay sai' : 'Mistake items'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                  {Object.keys(pendingRestore.missedTasks).length}
                </span>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="inline-flex h-8 items-center rounded-md px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
              >
                {t.trust.clearDataCancelBtn}
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                className="inline-flex h-8 items-center rounded-md bg-[#2563eb] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
              >
                {t.trust.restoreModalConfirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Update Download Progress Modal (never closes on outside click) */}
      {updateModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-download-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4 backdrop-blur-[1px]"
        >
          <div className="surface-card w-full max-w-[420px] rounded-2xl p-5 shadow-2xl">
            <h3
              id="update-download-modal-title"
              className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
            >
              {updateDownloadError ? t.trust.updateModalErrorTitle : t.trust.updateModalTitle}
            </h3>
            {updateInfo && (
              <p className="mt-1 text-xs tabular-nums text-[var(--text-muted)]">
                v{updateInfo.currentVersion} → v{updateInfo.latestVersion}
              </p>
            )}

            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text-primary)]">
                  {updateProgress?.stage === 'verifying'
                    ? t.trust.updateVerifying
                    : updateProgress?.stage === 'launching'
                      ? t.trust.updateLaunching
                      : t.trust.updateDownloading}
                </span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  {updateProgress && updateProgress.totalBytes > 0
                    ? `${(updateProgress.downloadedBytes / (1024 * 1024)).toFixed(1)} / ${(updateProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB - ${updateProgress.percent}%`
                    : updateProgress && updateProgress.downloadedBytes > 0
                      ? `${(updateProgress.downloadedBytes / (1024 * 1024)).toFixed(1)} MB`
                      : '0%'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
                <div
                  className={`h-full rounded-full transition-[width] duration-150 ${
                    updateDownloadError
                      ? 'bg-amber-500'
                      : 'bg-[#2563eb] dark:bg-[#60a5fa]'
                  } ${
                    !updateDownloadError &&
                    updateProgress &&
                    updateProgress.totalBytes === 0 &&
                    updateProgress.stage === 'downloading'
                      ? 'w-1/3 animate-pulse'
                      : ''
                  }`}
                  style={
                    updateProgress && updateProgress.totalBytes > 0
                      ? { width: `${Math.max(2, updateProgress.percent)}%` }
                      : updateProgress?.stage === 'verifying' || updateProgress?.stage === 'launching'
                        ? { width: '100%' }
                        : undefined
                  }
                />
              </div>
            </div>

            {updateDownloadError ? (
              <>
                <p className="mt-3 text-xs leading-relaxed text-[#dc2626] dark:text-[#f87171]">
                  {updateDownloadError}
                </p>
                <div className="mt-4 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateModalOpen(false);
                      setUpdateDownloadError(null);
                    }}
                    className="inline-flex h-8 items-center rounded-md px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                  >
                    {t.common.close}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInstallUpdate()}
                    className="inline-flex h-8 items-center rounded-md bg-[#2563eb] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
                  >
                    {t.trust.updateResumeBtn}
                  </button>
                </div>
              </>
            ) : (
              <p className="mt-3 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                {t.trust.updateModalHint}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Type-to-confirm Modal for Local Data Reset */}
      {confirmClear && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-data-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4 backdrop-blur-[1px]"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmClear();
            }}
            className="surface-card w-full max-w-[420px] rounded-2xl p-5 shadow-2xl"
          >
            <h3
              id="clear-data-modal-title"
              className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
            >
              {t.trust.clearModalTitle}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {t.trust.clearModalWarning}
            </p>

            <div className="mt-4 space-y-1.5">
              <label
                htmlFor="clear-data-confirm-input"
                className="block text-xs text-[var(--text-secondary)]"
              >
                {t.trust.clearModalPromptPrefix}{' '}
                <span className="rounded bg-black/[0.06] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)] dark:bg-white/[0.08]">
                  {t.trust.clearModalKeyword}
                </span>{' '}
                {t.trust.clearModalPromptSuffix}
              </label>
              <input
                id="clear-data-confirm-input"
                type="text"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder={t.trust.clearModalKeyword}
                className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--text-primary)] focus:outline-none"
              />
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false);
                  setConfirmInput('');
                }}
                className="inline-flex h-8 items-center rounded-md px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
              >
                {t.trust.clearDataCancelBtn}
              </button>
              <button
                type="submit"
                disabled={!canConfirmClear}
                className="inline-flex h-8 items-center rounded-md bg-[#dc2626] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#b91c1c] disabled:cursor-not-allowed disabled:bg-black/[0.08] disabled:text-[var(--text-muted)] dark:disabled:bg-white/[0.08]"
              >
                {t.trust.clearDataConfirmBtn}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
