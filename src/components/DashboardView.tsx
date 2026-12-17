import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Play,
  Timer,
} from './AppIcons';
import { useTranslation } from '../locales';
import type { ScoreHistoryEntry, UserProgressState } from '../lib/storage';
import { isCardDue } from '../lib/fsrs';
import { EXAM_PROJECTS, FULL_MOCK_EXAMS } from '../data/exams';
import { FLASHCARDS } from '../data/drills';
import type {
  FullExamGradeReport,
  MosSubject,
  MosVersion,
  ProjectGradeReport,
} from '../lib/tauri';
import type { NavTab } from './Sidebar';
import { OfficeAppLogo, SubjectBadge } from './SubjectBadge';
import { CertiportScoreReport } from './CertiportScoreReport';
import {
  GoldTrophySvg,
  OfficeHeroTiles,
  ProgressRingSvg,
  VocabBookSvg,
} from './DashboardVisuals';

interface DashboardViewProps {
  version: MosVersion;
  subjectFilter: MosSubject | 'all';
  progress: UserProgressState;
  onNavigate: (tab: NavTab) => void;
  onOpenFlashcards: () => void;
  onSelectSubject: (subject: MosSubject | 'all') => void;
  onQuickStartMock: (subject: MosSubject) => void;
  onRetakeHistory: (entry: ScoreHistoryEntry) => void;
  onDeleteHistory: (entryId: string) => void;
}

const SUBJECT_META: Record<
  MosSubject,
  { label: string; letter: string; dot: string; badge: string; bar: string; pctText: string }
> = {
  word: {
    label: 'Word',
    letter: 'W',
    dot: 'bg-blue-500',
    badge: 'bg-blue-600/12 text-[#2563eb] dark:bg-blue-500/20 dark:text-[#60a5fa]',
    bar: 'bg-[#2563eb] dark:bg-[#3b82f6]',
    pctText: 'text-[#2563eb] dark:text-[#60a5fa]',
  },
  excel: {
    label: 'Excel',
    letter: 'X',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400',
    bar: 'bg-emerald-600 dark:bg-emerald-500',
    pctText: 'text-emerald-700 dark:text-emerald-400',
  },
  powerpoint: {
    label: 'PowerPoint',
    letter: 'P',
    dot: 'bg-orange-500',
    badge: 'bg-orange-600/12 text-orange-700 dark:bg-orange-500/20 dark:text-orange-400',
    bar: 'bg-orange-500',
    pctText: 'text-orange-600 dark:text-orange-400',
  },
};

function buildLegacyReport(entry: ScoreHistoryEntry): {
  fullReport?: FullExamGradeReport;
  singleReport?: ProjectGradeReport;
} {
  const matchedPack =
    FULL_MOCK_EXAMS.find((m) => m.id === entry.projectId) ??
    (entry.projectId.startsWith('full_')
      ? FULL_MOCK_EXAMS.find((m) => m.subject === entry.subject)
      : undefined);
  const isFull = Boolean(matchedPack) || entry.projectId.startsWith('full_');
  const projects = isFull
    ? (matchedPack?.projectIds
        .map((id) => EXAM_PROJECTS.find((ep) => ep.id === id))
        .filter((ep): ep is NonNullable<typeof ep> => Boolean(ep)) ?? [])
    : EXAM_PROJECTS.filter((ep) => ep.id === entry.projectId);

  const projReports: ProjectGradeReport[] = projects.map((pr) => ({
    projectId: pr.id,
    filePath: pr.templateFilename,
    score: entry.passedTasks === 0 ? 0 : entry.score,
    passingScore: 700,
    passed: entry.passed,
    passedTasks: entry.passedTasks === 0 ? 0 : Math.min(entry.passedTasks, pr.tasks.length),
    totalTasks: pr.tasks.length,
    gradedAt: entry.gradedAt,
    domains: [],
    tasks: pr.tasks.map((tk) => ({
      taskId: tk.id,
      domainId: tk.domainId,
      passed: entry.passedTasks === entry.totalTasks && entry.totalTasks > 0,
      points: entry.passedTasks === entry.totalTasks && entry.totalTasks > 0 ? 1 : 0,
      maxPoints: 1,
      detailVi: tk.hintVi,
      detailEn: tk.hintEn,
    })),
  }));

  if (isFull) {
    return {
      fullReport: {
        subject: entry.subject,
        score: entry.score,
        passingScore: 700,
        passed: entry.passed,
        passedTasks: entry.passedTasks,
        totalTasks: entry.totalTasks,
        gradedAt: entry.gradedAt,
        projects: projReports,
        domains: [],
      },
    };
  }
  return { singleReport: projReports[0] };
}

function formatDateDDMMYYYY(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export function DashboardView({
  version,
  subjectFilter,
  progress,
  onNavigate,
  onOpenFlashcards,
  onSelectSubject: _onSelectSubject,
  onQuickStartMock,
  onRetakeHistory,
  onDeleteHistory,
}: DashboardViewProps) {
  const { lang, t } = useTranslation();
  const [mockMenuOpen, setMockMenuOpen] = useState(false);
  const [selectedHistory, setSelectedHistory] = useState<ScoreHistoryEntry | null>(null);
  const mockMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedHistory) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedHistory(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedHistory]);

  useEffect(() => {
    if (!mockMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMockMenuOpen(false);
    };
    const onOutside = (e: MouseEvent) => {
      if (mockMenuRef.current && !mockMenuRef.current.contains(e.target as Node)) {
        setMockMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
    };
  }, [mockMenuOpen]);

  const passedProjectIds = useMemo(() => {
    const validIds = new Set(EXAM_PROJECTS.map((p) => p.id));
    const passed = new Set<string>();
    for (const entry of progress.scoreHistory) {
      if (entry.fullReport?.projects?.length) {
        for (const p of entry.fullReport.projects) {
          if ((p.passed || p.score >= 700) && validIds.has(p.projectId)) {
            passed.add(p.projectId);
          }
        }
      } else if (entry.passed || entry.score >= 700) {
        const mock =
          FULL_MOCK_EXAMS.find((m) => m.id === entry.projectId) ??
          (entry.projectId.startsWith('full_')
            ? FULL_MOCK_EXAMS.find((m) => m.subject === entry.subject)
            : undefined);
        if (mock) {
          for (const pid of mock.projectIds) {
            if (validIds.has(pid)) passed.add(pid);
          }
        } else if (validIds.has(entry.projectId)) {
          passed.add(entry.projectId);
        }
      }
    }
    return passed;
  }, [progress.scoreHistory]);

  const totalProjects = EXAM_PROJECTS.length;
  const projectsDone = passedProjectIds.size;
  const projectsPct = totalProjects ? Math.round((projectsDone / totalProjects) * 100) : 0;
  const examsPassed = progress.scoreHistory.filter((s) => s.passed).length;
  const totalAttempts = progress.scoreHistory.length;
  const bestScore = progress.scoreHistory.reduce((acc, s) => Math.max(acc, s.score), 0);
  const bestScorePct = Math.min(100, Math.round((bestScore / 1000) * 100));
  const flashcardsMastered = progress.masteredFlashcards.length;
  const dueFlashcardsCount = useMemo(() => {
    const now = new Date();
    return FLASHCARDS.filter((c) => isCardDue(progress.fsrsCards?.[c.id], now)).length;
  }, [progress.fsrsCards]);

  const filteredScores = useMemo(() => {
    if (subjectFilter === 'all') return progress.scoreHistory;
    return progress.scoreHistory.filter((entry) => entry.subject === subjectFilter);
  }, [progress.scoreHistory, subjectFilter]);

  const handleQuickMockTrigger = () => {
    if (subjectFilter !== 'all') {
      onQuickStartMock(subjectFilter);
      return;
    }
    setMockMenuOpen((prev) => !prev);
  };

  // Dedicated Full-Page Score Report View when inspecting a history entry
  if (selectedHistory) {
    const hasNativeDetail = Boolean(selectedHistory.fullReport || selectedHistory.singleReport);
    const resolved = hasNativeDetail
      ? {
          fullReport: selectedHistory.fullReport,
          singleReport: selectedHistory.singleReport,
        }
      : buildLegacyReport(selectedHistory);

    return (
      <div className="mx-auto w-full max-w-[1160px] px-4 py-5 sm:px-7">
        <CertiportScoreReport
          subject={selectedHistory.subject}
          version={selectedHistory.version}
          candidateName={progress.partnerName}
          fullReport={resolved.fullReport}
          singleReport={resolved.singleReport}
          fullPage
          defaultOnlyFailed={selectedHistory.passedTasks < selectedHistory.totalTasks}
          backLabel={lang === 'vi' ? 'Quay lại Tổng quan' : 'Back to Overview'}
          notice={
            hasNativeDetail
              ? undefined
              : lang === 'vi'
                ? 'Lượt chấm này được lưu ở bản cũ - hiển thị gợi ý thao tác và đường dẫn Ribbon cho từng câu. Các lượt chấm mới sẽ lưu đầy đủ kết quả chi tiết.'
                : 'Recorded before detailed per-task grading was enabled - showing hints and Ribbon paths below. New runs save full task diagnostics.'
          }
          onClose={() => setSelectedHistory(null)}
          onDelete={() => {
            onDeleteHistory(selectedHistory.id);
            setSelectedHistory(null);
          }}
          onRetake={() => {
            const entry = selectedHistory;
            setSelectedHistory(null);
            onRetakeHistory(entry);
          }}
        />
      </div>
    );
  }

  const subjectStats = (['word', 'excel', 'powerpoint'] as const).map((sub) => {
    const projects = EXAM_PROJECTS.filter((p) => p.subject === sub);
    const done = projects.filter((p) => passedProjectIds.has(p.id)).length;
    const pct = projects.length ? Math.round((done / projects.length) * 100) : 0;
    const subScores = progress.scoreHistory.filter((s) => s.subject === sub);
    const subBest = subScores.reduce((acc, s) => Math.max(acc, s.score), 0);
    return {
      subject: sub,
      done,
      total: projects.length,
      pct,
      best: subScores.length > 0 ? subBest : null,
      ...SUBJECT_META[sub],
    };
  });

  const secondaryActions: {
    tab: NavTab;
    title: string;
    desc: string;
  }[] = [
    {
      tab: 'curriculum',
      title: t.dashboard.actionCurriculumTitle,
      desc: t.dashboard.actionCurriculumDesc,
    },
    {
      tab: 'drill',
      title: t.dashboard.actionDrillTitle,
      desc: t.dashboard.actionDrillDesc,
    },
  ];

  return (
    <div className="relative mx-auto w-full max-w-[1380px] space-y-4 px-4 pt-2 pb-6 sm:px-7">
      {/* Hero Banner with Left Cobalt Accent Bar + Right 3D Floating Office Tiles */}
      <header className="relative flex flex-col justify-between gap-4 pt-1 pb-1 md:flex-row md:items-end">
        {/* Left: Title & Goal Context */}
        <div className="relative z-10 min-w-0 space-y-2 md:pb-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              aria-hidden="true"
              className="h-7 w-[3px] shrink-0 rounded-full bg-[#3b82f6]"
            />
            <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[28px]">
              {t.dashboard.pageTitle}
            </h1>
            <span className="font-mono text-sm font-medium text-[var(--text-muted)]">
              MOS {version}
            </span>
          </div>

          <p className="pl-3.5 text-[13px] text-[var(--text-secondary)]">
            {t.dashboard.goalSubtitle}
          </p>
        </div>

        {/* Right: 3D Floating Office Tiles + Pill Action Buttons */}
        <div className="relative z-20 flex shrink-0 flex-col items-start gap-2.5 md:items-end">
          <div className="pointer-events-none -mt-3 -mb-2 hidden md:block">
            <OfficeHeroTiles />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('exam')}
              className="cta-cobalt inline-flex h-10 items-center gap-2 rounded-full px-5 text-[13px] font-medium transition-colors duration-150 active:scale-[0.98]"
            >
              <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} />
              <span>{t.dashboard.actionExamTitle}</span>
            </button>

            <div ref={mockMenuRef} className="relative">
              <button
                type="button"
                onClick={handleQuickMockTrigger}
                aria-expanded={subjectFilter === 'all' ? mockMenuOpen : undefined}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-card)] px-4 text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-raised)] active:scale-[0.98]"
              >
                <Timer className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.6} />
                <span>
                  {subjectFilter === 'all'
                    ? t.dashboard.quickMockBtn
                    : `${t.dashboard.quickMockBtn} - ${SUBJECT_META[subjectFilter].label}`}
                </span>
                {subjectFilter === 'all' && (
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                      mockMenuOpen ? 'rotate-180' : ''
                    }`}
                    strokeWidth={1.75}
                  />
                )}
              </button>

              {mockMenuOpen && subjectFilter === 'all' && (
                <div
                  role="menu"
                  className="surface-card absolute right-0 z-30 mt-2 w-[210px] rounded-xl p-1.5 shadow-[0_14px_36px_rgba(0,0,0,0.22)]"
                >
                  <div className="mb-1 border-b border-[var(--border-hairline)] px-2.5 pt-1 pb-2">
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      {lang === 'vi' ? 'Chọn môn thi thử' : 'Choose mock exam'}
                    </span>
                  </div>
                  {(['word', 'excel', 'powerpoint'] as const).map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMockMenuOpen(false);
                        onQuickStartMock(sub);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-black/[0.045] dark:hover:bg-white/[0.06]"
                    >
                      <OfficeAppLogo subject={sub} className="h-[18px] w-[18px]" />
                      <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        MOS {SUBJECT_META[sub].label}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Row 1: 3 KPI Cards with clean 3D illustrations (no small icon clutter) */}
      <section aria-label={lang === 'vi' ? 'Chỉ số chính' : 'Key metrics'} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="surface-card flex min-h-[118px] items-center justify-between gap-3 rounded-2xl p-4 sm:p-5">
          <div className="flex min-w-0 flex-col justify-between self-stretch">
            <span className="truncate text-[13px] font-medium text-[var(--text-secondary)]">
              {t.dashboard.lessonsDone}
            </span>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
                {projectsDone}
              </span>
              <span className="font-mono text-sm tabular-nums text-[var(--text-muted)]">
                / {totalProjects}
              </span>
            </div>
            <div className="mt-2 truncate text-xs tabular-nums text-[var(--text-muted)]">
              {projectsPct}% {t.dashboard.syllabusCompleteMeta}
            </div>
          </div>
          <ProgressRingSvg pct={projectsPct} />
        </div>

        <div className="surface-card flex min-h-[118px] items-center justify-between gap-3 rounded-2xl p-4 sm:p-5">
          <div className="flex min-w-0 flex-col justify-between self-stretch">
            <span className="truncate text-[13px] font-medium text-[var(--text-secondary)]">
              {t.dashboard.examsPassed}
            </span>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
                {examsPassed}
              </span>
              {totalAttempts > 0 && (
                <span className="font-mono text-sm tabular-nums text-[var(--text-muted)]">
                  / {totalAttempts}
                </span>
              )}
            </div>
            <div className="mt-2 truncate text-xs tabular-nums text-[var(--text-muted)]">
              {totalAttempts > 0
                ? `${totalAttempts} ${t.dashboard.attemptsSuffix}`
                : t.dashboard.targetMeta}
            </div>
          </div>
          <GoldTrophySvg />
        </div>

        <button
          type="button"
          onClick={onOpenFlashcards}
          className="surface-card flex min-h-[118px] items-center justify-between gap-3 rounded-2xl p-4 text-left transition-colors hover:border-[var(--border-strong)] sm:p-5"
        >
          <div className="flex min-w-0 flex-col justify-between self-stretch">
            <span className="truncate text-[13px] font-medium text-[var(--text-secondary)]">
              {t.dashboard.flashcardsMastered}
            </span>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
                {flashcardsMastered}
              </span>
              <span className="font-mono text-sm tabular-nums text-[var(--text-muted)]">
                / {FLASHCARDS.length}
              </span>
            </div>
            <div className="mt-2 truncate text-xs tabular-nums">
              {dueFlashcardsCount > 0 ? (
                <span className="font-medium text-[#2563eb] dark:text-[#60a5fa]">
                  {dueFlashcardsCount} {t.dashboard.dueFlashcardsSuffix}
                </span>
              ) : (
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  {t.dashboard.allFlashcardsDoneToday}
                </span>
              )}
            </div>
          </div>
          <VocabBookSvg />
        </button>
      </section>

      {/* Row 2A: Readiness (7 cols) & Compact Practice Workspaces (5 cols) — aligned top & bottom */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Card A: Certification Readiness + 3-Column Subject Progress Tiles */}
        <section className="surface-card flex min-w-0 flex-col justify-between gap-5 rounded-2xl p-5 lg:col-span-7">
          {/* Top: Score Readout + Certiport 1000-Point Precision Gauge */}
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                  {t.dashboard.readinessTitle}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {t.dashboard.scoreScaleLabel} - MOS {version}
                </p>
              </div>

              <div className="text-left sm:text-right">
                <div className="flex items-baseline gap-1 sm:justify-end">
                  <span className="text-[26px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
                    {bestScore}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    / 1000
                  </span>
                </div>
                <div className="mt-1 text-[11.5px] tabular-nums">
                  {bestScore >= 700 ? (
                    <span className="font-medium text-emerald-700 dark:text-emerald-400">
                      {examsPassed} {t.dashboard.passedMeta} (≥ 700)
                    </span>
                  ) : bestScore > 0 ? (
                    <span className="text-[var(--text-secondary)]">
                      {t.dashboard.pointsAwayPrefix}{' '}
                      <span className="font-mono font-medium text-[var(--text-primary)]">
                        {700 - bestScore}
                      </span>{' '}
                      {t.dashboard.pointsAwaySuffix}
                    </span>
                  ) : (
                    <span className="text-[var(--text-muted)]">{t.dashboard.needPassScore}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Precision 1000-point Ruler Gauge */}
            <div className="mt-4">
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                {/* Subtle passing zone (700 - 1000) */}
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 right-0 w-[30%] bg-[#2563eb]/[0.11] dark:bg-[#3b82f6]/[0.16]"
                />
                {/* Active score fill */}
                {bestScorePct > 0 && (
                  <div
                    className={`relative h-full rounded-full transition-[width] duration-300 ${
                      bestScore >= 700 ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-[#2563eb] dark:bg-[#3b82f6]'
                    }`}
                    style={{ width: `${bestScorePct}%` }}
                  />
                )}
                {/* Subtle intermediate ruler tick at 500 */}
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 left-1/2 w-px bg-black/[0.08] dark:bg-white/[0.1]"
                />
                {/* Crisp 700 pass threshold line */}
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 left-[70%] w-[2px] bg-[#2563eb] dark:bg-[#60a5fa]"
                />
              </div>

              <div className="relative mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                <span>0</span>
                <span className="absolute left-1/2 -translate-x-1/2 opacity-70">500</span>
                <span className="absolute left-[70%] -translate-x-1/2 font-medium text-[#2563eb] dark:text-[#60a5fa]">
                  700
                </span>
                <span>1000</span>
              </div>
            </div>
          </div>

          {/* Bottom: 3 Tactile Office Subject Tiles */}
          <div className="border-t border-[var(--border-hairline)] pt-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {t.dashboard.subjectProgress}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {projectsDone}/{totalProjects} {t.dashboard.modulesUnit}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {subjectStats.map((s) => (
                <div
                  key={s.subject}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <OfficeAppLogo subject={s.subject} className="h-6 w-6" />
                    <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {s.label}
                    </span>
                  </div>

                  <div className="mt-3.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-[18px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${
                          s.pct > 0 ? s.pctText : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {s.pct}%
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {s.done}/{s.total} {t.dashboard.modulesUnit}
                      </span>
                    </div>

                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      {s.pct > 0 && (
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${s.bar}`}
                          style={{ width: `${s.pct}%` }}
                        />
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 truncate text-[11px] tabular-nums text-[var(--text-muted)]">
                    {s.best !== null
                      ? `${t.dashboard.currentBest}: ${s.best}/1000`
                      : t.dashboard.notTestedYet}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Card C: Clean Flat Practice Workspaces (no nested boxes, no clipped copy) */}
        <section className="surface-card flex min-w-0 flex-col rounded-2xl p-5 lg:col-span-5">
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
            {t.dashboard.quickActions}
          </h2>

          <div className="mt-3 flex flex-1 flex-col justify-between divide-y divide-[var(--border-hairline)]">
            {[
              {
                tab: 'exam' as const,
                title: t.dashboard.actionExamTitle,
                desc: t.dashboard.actionExamDesc,
                primary: true,
              },
              ...secondaryActions.map((item) => ({ ...item, primary: false })),
            ].map((item) => (
              <button
                key={item.tab}
                type="button"
                onClick={() => onNavigate(item.tab)}
                className="group -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 text-left transition-colors duration-150 first:pt-2 last:pb-1 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
              >
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[13.5px] font-medium ${
                      item.primary
                        ? 'font-semibold text-[#2563eb] dark:text-[#60a5fa]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {item.title}
                  </div>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">{item.desc}</p>
                </div>
                <ArrowRight
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 ${
                    item.primary
                      ? 'text-[#2563eb] dark:text-[#60a5fa]'
                      : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'
                  }`}
                  strokeWidth={1.65}
                />
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Row 2B (Final Bottom Row): Full-width Graded Score Log */}
      <section className="surface-card flex min-w-0 flex-col rounded-2xl p-5">
        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
          {t.dashboard.recentScores}
        </h2>

        {filteredScores.length === 0 ? (
          <div className="mt-3.5 flex flex-col items-start justify-between gap-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 sm:flex-row sm:items-center">
            <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {t.dashboard.noScoresYet}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('exam')}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--surface-raised)]"
            >
              <span>{t.dashboard.startFirstExam}</span>
              <ArrowRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.6} />
            </button>
          </div>
        ) : (
          <div className="mt-3 divide-y divide-[var(--border-hairline)]">
            {filteredScores.slice(0, 8).map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSelectedHistory(entry)}
                className="group -mx-2 flex w-[calc(100%+16px)] items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-150 first:mt-0 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <SubjectBadge subject={entry.subject} compact />
                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                      {entry.projectTitle}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    MOS {entry.version} - {entry.passedTasks}/{entry.totalTasks} -{' '}
                    {formatDateDDMMYYYY(entry.gradedAt)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      entry.passed
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {entry.score}/1000
                  </span>
                  <ChevronRight
                    className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]"
                    strokeWidth={1.65}
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
