import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  FolderOpen,
  Info,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Timer,
} from './AppIcons';
import { useTranslation } from '../locales';
import { EXAM_PROJECTS, FULL_MOCK_EXAMS, type ExamProject, type FullMockExamPack } from '../data/exams';
import {
  isTauriDesktop,
  openWorkspaceFolder,
  type FullExamGradeReport,
  type MosSubject,
  type MosVersion,
  type ProjectGradeReport,
  type TaskGradeResult,
} from '../lib/tauri';
import { OfficeAppLogo, SubjectBadge } from './SubjectBadge';
import { CertiportScoreReport } from './CertiportScoreReport';
import { adaptFormulaHintSeparator, PromptText } from './PromptText';
import { getTaskVersionCompat } from '../lib/versionCompat';
import type { ScoreHistoryEntry } from '../lib/storage';

interface ExamCenterViewProps {
  version: MosVersion;
  subjectFilter: MosSubject | 'all';
  candidateName: string;
  sessionProjects: ExamProject[];
  currentProjectIdx: number;
  isFullExam: boolean;
  examMode: 'training' | 'testing';
  secondsLeft: number;
  timerPaused: boolean;
  promptFontSize: number;
  canDecreaseFont: boolean;
  canIncreaseFont: boolean;
  activeTab: 'overview' | number;
  completedTasks: Record<string, boolean>;
  flaggedTasks: Record<string, boolean>;
  showHint: boolean;
  workingPath: string;
  grading: boolean;
  checkingTask: boolean;
  listSeparator: string;
  scoreHistory?: ScoreHistoryEntry[];
  officeReady?: { hasWord: boolean; hasExcel: boolean; hasPowerpoint: boolean };
  projectReports: Record<string, ProjectGradeReport>;
  taskResults: Record<string, TaskGradeResult>;
  fullExamReport: FullExamGradeReport | null;
  statusMsg: string | null;
  onChangeMode: (mode: 'training' | 'testing') => void;
  onTogglePause: () => void;
  onDecreaseFont: () => void;
  onIncreaseFont: () => void;
  onStartFullExam: (pack: FullMockExamPack) => void;
  onStartSingleProject: (project: ExamProject) => void;
  onSwitchProject: (projIdx: number, targetTaskIdx?: number) => void;
  onExitSession: () => void;
  onSelectTab: (tab: 'overview' | number) => void;
  onToggleComplete: (taskId: string) => void;
  onToggleFlag: (taskId: string) => void;
  onToggleHint: () => void;
  onCheckTask: (taskId: string) => void;
  onFocusSheet: (sheetName: string) => void;
  onOpenOffice: (reset: boolean) => void;
  onOpenProjectFolder?: () => void;
  onDockSplit: () => void;
  onGradeProject: () => void;
  onFinishExam: () => void;
  onDismissFullReport: () => void;
}

function formatTimer(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getProjectTitle(
  project: ExamProject,
  version: MosVersion,
  lang: 'vi' | 'en'
): string {
  if (version === '2016') {
    return lang === 'vi'
      ? project.title2016Vi ?? project.titleVi
      : project.title2016En ?? project.titleEn;
  }
  return lang === 'vi' ? project.titleVi : project.titleEn;
}

function cleanProjectTitle(raw: string): string {
  return raw.replace(/^Project\s*\d+\s*:\s*/i, '').trim();
}

const SUBJECT_ORDER: Record<MosSubject, number> = {
  word: 0,
  excel: 1,
  powerpoint: 2,
};

const SUBJECT_DISPLAY: Record<MosSubject, string> = {
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
};

function formatPackListTitle(pack: FullMockExamPack, lang: 'vi' | 'en'): string {
  if (pack.id === 'sd_skill_review_traps') {
    return lang === 'vi' ? 'Ôn bẫy tổng hợp' : 'Common Traps Review';
  }
  const m = pack.id.match(/(\d+)$/);
  if (pack.sourcePack === 'sheetdrill' && m) {
    return lang === 'vi' ? `Đề thực hành ${m[1]}` : `Practice Exam ${m[1]}`;
  }
  if (pack.sourcePack === 'gmetrix' && m) {
    return lang === 'vi' ? `Đề GMetrix ${m[1]}` : `GMetrix Exam ${m[1]}`;
  }
  if (pack.sourcePack === 'tdtu' && m) {
    return lang === 'vi' ? `Đề TDTU ${m[1]}` : `TDTU Exam ${m[1]}`;
  }
  return lang === 'vi' ? pack.titleVi : pack.titleEn;
}

function formatPackDetailTitle(pack: FullMockExamPack, lang: 'vi' | 'en'): string {
  const short = formatPackListTitle(pack, lang);
  return `MOS ${SUBJECT_DISPLAY[pack.subject]} - ${short}`;
}

const SOURCE_ORDER: Record<string, number> = {
  gmetrix: 0,
  sheetdrill: 1,
  tdtu: 2,
};

function sortExamPacks(packs: FullMockExamPack[]): FullMockExamPack[] {
  return [...packs].sort((a, b) => {
    const subDiff = SUBJECT_ORDER[a.subject] - SUBJECT_ORDER[b.subject];
    if (subDiff !== 0) return subDiff;
    const modeA = a.gradingMode === 'guided' ? 1 : 0;
    const modeB = b.gradingMode === 'guided' ? 1 : 0;
    if (modeA !== modeB) return modeA - modeB;
    const srcA = SOURCE_ORDER[a.sourcePack ?? 'sheetdrill'] ?? 1;
    const srcB = SOURCE_ORDER[b.sourcePack ?? 'sheetdrill'] ?? 1;
    if (srcA !== srcB) return srcA - srcB;
    if (a.id === 'sd_skill_review_traps') return 1;
    if (b.id === 'sd_skill_review_traps') return -1;
    return a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function getTaskStateClass(
  passed: boolean | undefined,
  done: boolean | undefined,
  flag: boolean | undefined
): string {
  if (passed !== undefined) {
    if (passed) return flag ? 'task-state-done-flag' : 'task-state-done';
    return flag ? 'task-state-fail-flag' : 'task-state-fail';
  }
  if (done && flag) return 'task-state-done-flag';
  if (done) return 'task-state-done';
  if (flag) return 'task-state-flag';
  return '';
}

export function ExamCenterView({
  version,
  subjectFilter,
  candidateName,
  sessionProjects,
  currentProjectIdx,
  isFullExam,
  examMode,
  secondsLeft,
  timerPaused,
  promptFontSize,
  canDecreaseFont,
  canIncreaseFont,
  activeTab,
  completedTasks,
  flaggedTasks,
  showHint,
  workingPath: _workingPath,
  grading,
  checkingTask,
  listSeparator,
  scoreHistory = [],
  officeReady,
  projectReports,
  taskResults,
  fullExamReport,
  statusMsg,
  onChangeMode,
  onTogglePause,
  onDecreaseFont,
  onIncreaseFont,
  onStartFullExam,
  onStartSingleProject,
  onSwitchProject,
  onExitSession,
  onSelectTab,
  onToggleComplete,
  onToggleFlag,
  onToggleHint,
  onCheckTask,
  onFocusSheet,
  onOpenOffice,
  onOpenProjectFolder,
  onDockSplit,
  onGradeProject,
  onFinishExam,
  onDismissFullReport,
}: ExamCenterViewProps) {
  const { lang, t } = useTranslation();
  const isDesktop = isTauriDesktop();
  const [pendingAction, setPendingAction] = useState<'reset' | 'finish' | 'exit' | null>(null);
  const [examBankTab, setExamBankTab] = useState<'all' | 'gmetrix' | 'tdtu' | 'sheetdrill'>('all');
  const [selectedPackId, setSelectedPackId] = useState<string>('');

  useEffect(() => {
    if (sessionProjects.length === 0) setPendingAction(null);
  }, [sessionProjects.length]);

  useEffect(() => {
    if (subjectFilter !== 'all' && subjectFilter !== 'excel' && examBankTab === 'sheetdrill') {
      setExamBankTab('all');
      setSelectedPackId('');
    }
  }, [subjectFilter, examBankTab]);

  useEffect(() => {
    if (!pendingAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPendingAction(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingAction]);

  // Official Certiport Score Report screen after finishing a Full Mock Exam
  if (fullExamReport) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-7">
        <CertiportScoreReport
          subject={fullExamReport.subject}
          version={version}
          candidateName={candidateName}
          fullReport={fullExamReport}
          onClose={onDismissFullReport}
        />
      </div>
    );
  }

  // Lobby View (no active exam session)
  if (sessionProjects.length === 0) {
    const subjectPacks = FULL_MOCK_EXAMS.filter(
      (p) => subjectFilter === 'all' || p.subject === subjectFilter
    );
    const hasSheetDrill = subjectPacks.some((p) => p.sourcePack === 'sheetdrill');
    const effectiveBankTab =
      !hasSheetDrill && examBankTab === 'sheetdrill' ? 'all' : examBankTab;

    const visiblePacks = sortExamPacks(
      subjectPacks.filter((p) => {
        if (effectiveBankTab === 'gmetrix') return p.sourcePack === 'gmetrix';
        if (effectiveBankTab === 'tdtu') return p.sourcePack === 'tdtu';
        if (effectiveBankTab === 'sheetdrill') return p.sourcePack === 'sheetdrill';
        return true;
      })
    );
    const selectedPack =
      visiblePacks.find((p) => p.id === selectedPackId) ?? visiblePacks[0] ?? null;
    const visibleProjects = selectedPack
      ? selectedPack.projectIds
          .map((pid) => EXAM_PROJECTS.find((p) => p.id === pid))
          .filter((p): p is ExamProject => Boolean(p))
      : [];
    const totalPackTasks = visibleProjects.reduce((sum, p) => sum + p.tasks.length, 0);

    const groupedPacks = (['word', 'excel', 'powerpoint'] as const)
      .map((sub) => ({
        subject: sub,
        packs: visiblePacks.filter((pk) => pk.subject === sub),
      }))
      .filter((g) => g.packs.length > 0);

    const bestByProject = new Map<string, { score: number; passed: boolean }>();
    const recordProjectBest = (projectId: string, score: number, passed: boolean) => {
      const prev = bestByProject.get(projectId);
      if (!prev || score > prev.score) {
        bestByProject.set(projectId, { score, passed: passed || Boolean(prev?.passed) });
      }
    };
    const bestFullByPackId = new Map<string, { score: number; passed: boolean }>();
    for (const entry of scoreHistory) {
      if (entry.fullReport) {
        const prev = bestFullByPackId.get(entry.projectId);
        if (!prev || entry.score > prev.score) {
          bestFullByPackId.set(entry.projectId, {
            score: entry.score,
            passed: entry.passed || Boolean(prev?.passed),
          });
        }
        for (const proj of entry.fullReport.projects) {
          recordProjectBest(proj.projectId, proj.score, proj.passed);
        }
      } else {
        recordProjectBest(entry.projectId, entry.score, entry.passed);
      }
    }

    const missingApps: string[] = [];
    if (isDesktop && officeReady) {
      if (!officeReady.hasWord) missingApps.push('Word');
      if (!officeReady.hasExcel) missingApps.push('Excel');
      if (!officeReady.hasPowerpoint) missingApps.push('PowerPoint');
    }
    const envNotes: string[] = [];
    if (missingApps.length > 0) {
      envNotes.push(`${t.exam.missingOfficeWarn} ${missingApps.join(', ')} - ${t.exam.missingOfficeTail}`);
    }
    if (isDesktop && listSeparator === ';') {
      envNotes.push(t.exam.lobbySepNote);
    }

    return (
      <div className="mx-auto w-full max-w-[1380px] space-y-5 px-4 pt-3 pb-8 sm:px-7">
        {/* Clean Header: Title + Active Mode Note (left) | Compact Mode Toggle + Folder (right) */}
        <header className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="h-6 w-[3px] shrink-0 rounded-full bg-[#3b82f6]" />
              <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
                {t.exam.title}
              </h1>
            </div>
            <p className="pl-3.5 text-[13px] tabular-nums text-[var(--text-secondary)]">
              {examMode === 'training' ? t.exam.modeTrainingDesc : t.exam.modeTestingDesc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Compact Mode Switcher — recessed track for clear active pill contrast */}
            <div
              role="group"
              aria-label={lang === 'vi' ? 'Chế độ thi' : 'Exam mode'}
              className="inline-flex items-center gap-0.5 rounded-xl border border-[var(--border-hairline)] bg-black/[0.04] p-1 dark:bg-white/[0.04]"
            >
              <button
                type="button"
                onClick={() => onChangeMode('training')}
                aria-pressed={examMode === 'training'}
                className={`h-7 rounded-lg px-3 text-xs font-medium transition-colors duration-150 ${
                  examMode === 'training'
                    ? 'surface-raised-active text-[var(--text-primary)]'
                    : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.exam.modeTraining}
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('testing')}
                aria-pressed={examMode === 'testing'}
                className={`h-7 rounded-lg px-3 text-xs font-medium transition-colors duration-150 ${
                  examMode === 'testing'
                    ? 'surface-raised-active text-[var(--text-primary)]'
                    : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.exam.modeTesting}
              </button>
            </div>

            {isDesktop && (
              <button
                type="button"
                onClick={() => openWorkspaceFolder()}
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{t.exam.openWorkspace}</span>
              </button>
            )}
          </div>
        </header>

        {!isDesktop && (
          <div className="border-l-2 border-amber-500/80 pl-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            {t.exam.browserFallbackWarn}
          </div>
        )}

        {envNotes.length > 0 && (
          <div className="border-l-2 border-amber-500/80 pl-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            {envNotes.join(' - ')}
          </div>
        )}

        {/* Unified Master-Detail Exam Bank Workspace */}
        <section className="surface-card overflow-hidden rounded-2xl">
          {/* Integrated Underline Tab Bar */}
          <div className="border-b border-[var(--border-hairline)] px-5">
            <div role="tablist" className="flex items-center gap-6 overflow-x-auto">
              {(hasSheetDrill
                ? ([
                    {
                      id: 'all',
                      label: t.exam.tabAutoGraded,
                    },
                    {
                      id: 'gmetrix',
                      label: t.exam.tabGmetrixPacks,
                    },
                    {
                      id: 'tdtu',
                      label: t.exam.tabTdtuPacks,
                    },
                    {
                      id: 'sheetdrill',
                      label: t.exam.tabSheetDrillPacks,
                    },
                  ] as const)
                : ([
                    {
                      id: 'all',
                      label: t.exam.tabAutoGraded,
                    },
                    {
                      id: 'gmetrix',
                      label: t.exam.tabGmetrixPacks,
                    },
                    {
                      id: 'tdtu',
                      label: t.exam.tabTdtuPacks,
                    },
                  ] as const)
              ).map((tab) => {
                const active = effectiveBankTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setExamBankTab(tab.id);
                      setSelectedPackId('');
                    }}
                    className={`relative shrink-0 py-3.5 text-[13.5px] font-medium transition-colors duration-150 ${
                      active
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#3b82f6]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {!selectedPack ? (
            <div className="px-6 py-12 text-center text-sm text-[var(--text-muted)]">
              {lang === 'vi'
                ? 'Không có bộ đề phù hợp với bộ lọc hiện tại.'
                : 'No exam packs match the current filter.'}
            </div>
          ) : (
            <div className="grid divide-y divide-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              {/* Left 4 cols: Compact Scannable Exam Pack Index */}
              <div className="divide-y divide-[var(--border-hairline)] bg-[var(--surface-subtle)]/50 lg:col-span-4 lg:max-h-[560px] lg:overflow-y-auto">
                {subjectFilter === 'all' ? (
                  groupedPacks.map((group) => (
                    <div key={group.subject}>
                      <div className="flex items-center gap-2 px-4 pt-3 pb-1.5 text-[11px] font-semibold tracking-[0.04em] text-[var(--text-muted)] uppercase">
                        <OfficeAppLogo subject={group.subject} className="h-3.5 w-3.5" />
                        <span>{SUBJECT_DISPLAY[group.subject]}</span>
                      </div>
                      <div className="divide-y divide-[var(--border-hairline)]">
                        {group.packs.map((pk) => {
                          const isSel = selectedPack.id === pk.id;
                          const bestFull = bestFullByPackId.get(pk.id);
                          return (
                            <button
                              key={pk.id}
                              type="button"
                              onClick={() => setSelectedPackId(pk.id)}
                              className={`relative flex w-full items-center justify-between gap-2.5 px-4 py-2.5 text-left transition-colors duration-150 ${
                                isSel
                                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)] hover:bg-black/[0.03] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.035]'
                              }`}
                            >
                              {isSel && (
                                <span
                                  aria-hidden="true"
                                  className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[#3b82f6]"
                                />
                              )}
                              <span className="min-w-0 truncate text-[13px] font-medium">
                                {formatPackListTitle(pk, lang)}
                              </span>
                              {bestFull && (
                                <span
                                  className={`shrink-0 font-mono text-[11px] font-medium tabular-nums ${
                                    bestFull.passed
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {bestFull.score}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                ) : (
                  visiblePacks.map((pk) => {
                    const isSel = selectedPack.id === pk.id;
                    const bestFull = bestFullByPackId.get(pk.id);
                    return (
                      <button
                        key={pk.id}
                        type="button"
                        onClick={() => setSelectedPackId(pk.id)}
                        className={`relative flex w-full items-center justify-between gap-2.5 px-4 py-2.5 text-left transition-colors duration-150 ${
                          isSel
                            ? 'bg-[var(--surface-card)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-black/[0.03] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.035]'
                        }`}
                      >
                        {isSel && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[#3b82f6]"
                          />
                        )}
                        <span className="flex min-w-0 items-center gap-2.5">
                          <OfficeAppLogo subject={pk.subject} className="h-4 w-4" />
                          <span className="truncate text-[13px] font-medium">
                            {formatPackListTitle(pk, lang)}
                          </span>
                        </span>
                        {bestFull && (
                          <span
                            className={`shrink-0 font-mono text-[11px] font-medium tabular-nums ${
                              bestFull.passed
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {bestFull.score}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Right 8 cols: Selected Exam Pack Overview + Project List */}
              <div className="flex flex-col bg-[var(--surface-card)] lg:col-span-8">
                {/* Selected Pack Hero Header */}
                <div className="relative overflow-hidden border-b border-[var(--border-hairline)] px-5 py-5 sm:px-6">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-3 -top-3 -rotate-[10deg] select-none opacity-[0.11] dark:opacity-[0.13]"
                  >
                    <OfficeAppLogo subject={selectedPack.subject} className="h-24 w-24" />
                  </div>

                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1 pr-4">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <SubjectBadge subject={selectedPack.subject} />
                      </div>

                      <h2 className="mt-1.5 truncate text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                        {formatPackDetailTitle(selectedPack, lang)}
                      </h2>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        <span>
                          {visibleProjects.length} {t.exam.projectsCount} - {totalPackTasks}{' '}
                          {t.exam.tasksCount} - {selectedPack.durationMinutes}{' '}
                          {lang === 'vi' ? 'phút' : 'min'}
                        </span>
                        {(() => {
                          const bestFull = bestFullByPackId.get(selectedPack.id);
                          if (!bestFull) return null;
                          return (
                            <>
                              <span className="text-[var(--border-strong)]">-</span>
                              <span
                                className={
                                  bestFull.passed
                                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                    : 'font-medium text-amber-600 dark:text-amber-400'
                                }
                              >
                                {t.exam.bestScoreLabel}: {bestFull.score}/1000
                              </span>
                            </>
                          );
                        })()}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onStartFullExam(selectedPack)}
                      className="cta-cobalt relative z-10 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-colors active:scale-[0.98]"
                    >
                      <span>{examMode === 'training' ? t.exam.startFullPractice : t.exam.startFullExam}</span>
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                {/* Practice Projects Sub-header */}
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)]/40 px-5 py-2.5 sm:px-6">
                  <h3 className="text-xs font-medium text-[var(--text-secondary)]">
                    {t.exam.singleProjectSectionTitle}
                  </h3>
                  <span className="font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
                    {visibleProjects.length} {t.exam.projectsCount}
                  </span>
                </div>

                {/* Clean Single-Line Project Rows */}
                <div className="divide-y divide-[var(--border-hairline)]">
                  {visibleProjects.map((project, idx) => {
                    const best = bestByProject.get(project.id);
                    return (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => onStartSingleProject(project)}
                        className="group flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition-colors duration-150 hover:bg-black/[0.025] sm:px-6 dark:hover:bg-white/[0.03]"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="w-6 shrink-0 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-[var(--text-primary)] transition-colors group-hover:text-[#2563eb] dark:group-hover:text-[#60a5fa]">
                            {cleanProjectTitle(getProjectTitle(project, version, lang))}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          {best && (
                            <span
                              className={`font-mono text-xs font-medium tabular-nums ${
                                best.passed
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {best.score}/1000
                            </span>
                          )}
                          <span className="hidden font-mono text-xs tabular-nums text-[var(--text-muted)] sm:inline">
                            {project.tasks.length} {t.exam.tasksCount}
                          </span>
                          <ArrowRight
                            className="h-3.5 w-3.5 text-[var(--text-muted)] transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]"
                            strokeWidth={1.6}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }

  // Active Session (Full Window View)
  const activeProject = sessionProjects[currentProjectIdx];
  const currentReport = projectReports[activeProject.id];
  const task = typeof activeTab === 'number' ? activeProject.tasks[activeTab] : null;
  const taskResult = task
    ? taskResults[task.id] ?? currentReport?.tasks.find((r) => r.taskId === task.id)
    : null;
  const taskCompat = task ? getTaskVersionCompat(task, activeProject.subject, version) : null;
  const projectTitle = cleanProjectTitle(getProjectTitle(activeProject, version, lang));
  const isPaused = examMode === 'training' && timerPaused;
  const timerPillCls = isPaused
    ? 'bg-amber-500 text-white hover:bg-amber-600 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400'
    : secondsLeft <= 180
      ? 'bg-rose-500/12 text-rose-600 hover:bg-rose-500/18 dark:bg-rose-500/15 dark:text-rose-400 dark:hover:bg-rose-500/22'
      : secondsLeft <= 600
        ? 'bg-amber-500/12 text-amber-700 hover:bg-amber-500/18 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/22'
        : 'bg-black/[0.045] text-[var(--text-primary)] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:hover:bg-white/[0.12]';
  const staticTimerPillCls =
    secondsLeft <= 180
      ? 'bg-rose-500/12 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400'
      : secondsLeft <= 600
        ? 'bg-amber-500/12 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
        : 'bg-black/[0.045] text-[var(--text-primary)] dark:bg-white/[0.07]';

  const allTasks = sessionProjects.flatMap((p) => p.tasks);
  const doneCount = allTasks.filter((tk) => completedTasks[tk.id]).length;
  const flaggedCount = allTasks.filter((tk) => flaggedTasks[tk.id]).length;

  const confirmConfig =
    pendingAction === 'reset'
      ? {
          title: t.exam.confirmResetTitle,
          desc: t.exam.confirmResetDesc,
          confirmLabel: t.exam.confirmResetAction,
          destructive: true,
          onConfirm: () => {
            setPendingAction(null);
            onOpenOffice(true);
          },
        }
      : pendingAction === 'finish'
        ? {
            title: t.exam.confirmFinishTitle,
            desc: t.exam.confirmFinishDesc,
            meta: `${t.exam.statusDone}: ${doneCount}/${allTasks.length}${
              flaggedCount > 0 ? ` - ${t.exam.statusFlagged}: ${flaggedCount}` : ''
            }`,
            confirmLabel: t.exam.confirmFinishAction,
            destructive: false,
            onConfirm: () => {
              setPendingAction(null);
              if (isFullExam) {
                onFinishExam();
              } else {
                onGradeProject();
              }
            },
          }
        : pendingAction === 'exit'
          ? {
              title: t.exam.confirmExitTitle,
              desc: t.exam.confirmExitDesc,
              confirmLabel: t.exam.confirmExitAction,
              destructive: true,
              onConfirm: () => {
                setPendingAction(null);
                onExitSession();
              },
            }
          : null;

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-5 px-4 pt-3 pb-10 sm:px-7">
      {/* Clean Document Header — no boxed toolbar card, no wrapping pill clutter */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Back + Meta + Timer */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => setPendingAction('exit')}
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 -ml-2 font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>{lang === 'vi' ? 'Thoát' : 'Exit'}</span>
            </button>

            <span className="h-3.5 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
            <SubjectBadge subject={activeProject.subject} />
            <span className="font-mono font-medium tabular-nums text-[var(--text-secondary)]">
              {t.exam.projectOf} {currentProjectIdx + 1}/{sessionProjects.length}
            </span>
            <span className="h-3.5 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
            {examMode === 'training' ? (
              <button
                type="button"
                onClick={onTogglePause}
                title={isPaused ? t.exam.resumeTimer : t.exam.pauseTimer}
                aria-label={isPaused ? t.exam.resumeTimer : t.exam.pauseTimer}
                aria-pressed={isPaused}
                className={`group inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold tabular-nums tracking-[-0.01em] transition-colors ${timerPillCls}`}
              >
                {isPaused ? (
                  <Play size={11} weight="fill" className="shrink-0" />
                ) : (
                  <Pause
                    size={11}
                    weight="fill"
                    className="shrink-0 opacity-50 transition-opacity group-hover:opacity-100"
                  />
                )}
                <span>{formatTimer(secondsLeft)}</span>
              </button>
            ) : (
              <span
                className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold tabular-nums tracking-[-0.01em] ${staticTimerPillCls}`}
              >
                <Timer size={13} weight="duotone" className="shrink-0 opacity-70" />
                <span>{formatTimer(secondsLeft)}</span>
              </span>
            )}

            {currentReport && (
              <>
                <span className="h-3.5 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
                <span
                  className={`font-mono font-medium tabular-nums ${
                    currentReport.passed
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {currentReport.passedTasks}/{currentReport.totalTasks}{' '}
                  {lang === 'vi' ? 'đúng' : 'passed'}
                </span>
              </>
            )}
          </div>

          {/* Right: Unified segmented utility pill + primary actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex h-8 items-center gap-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-0.5">
              <button
                type="button"
                onClick={() => onOpenOffice(false)}
                title={t.exam.openOffice}
                aria-label={t.exam.openOffice}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>

              {isDesktop && (activeProject.sourceZip || (activeProject.extraFiles && activeProject.extraFiles.length > 0)) && onOpenProjectFolder && (
                <button
                  type="button"
                  onClick={onOpenProjectFolder}
                  title={t.exam.openProjectFolder}
                  aria-label={t.exam.openProjectFolder}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
                >
                  <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
                </button>
              )}

              <button
                type="button"
                onClick={onDockSplit}
                title={t.exam.dockBottom}
                aria-label={t.exam.dockBottom}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
              >
                <Columns2 className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>

              <button
                type="button"
                onClick={() => setPendingAction('reset')}
                title={t.exam.resetFile}
                aria-label={t.exam.resetFile}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
            </div>

            <span className="mx-0.5 h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

            {activeProject.gradingMode !== 'guided' && examMode === 'training' && (
              <button
                type="button"
                onClick={onGradeProject}
                disabled={grading}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                  isFullExam
                    ? 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'
                    : 'cta-cobalt'
                }`}
              >
                {grading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{grading ? t.exam.grading : lang === 'vi' ? 'Chấm Project' : 'Grade'}</span>
              </button>
            )}

            {(isFullExam || examMode === 'testing' || activeProject.gradingMode === 'guided') && (
              <button
                type="button"
                onClick={() => setPendingAction('finish')}
                disabled={grading}
                className="cta-cobalt inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-xs font-medium disabled:opacity-60"
              >
                {grading && examMode === 'testing' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {activeProject.gradingMode === 'guided'
                    ? t.exam.finishGuided
                    : lang === 'vi'
                      ? 'Nộp bài'
                      : 'Finish'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Full-width Project Title */}
        <h1 className="text-[19px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
          {projectTitle}
        </h1>

        {/* Flat Multi-Project Switcher */}
        {sessionProjects.length > 1 && (
          <div className="flex items-center gap-5 overflow-x-auto border-b border-[var(--border-hairline)]">
            {sessionProjects.map((pr, idx) => {
              const active = idx === currentProjectIdx;
              const rep = projectReports[pr.id];
              return (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => onSwitchProject(idx, 0)}
                  className={`relative shrink-0 pb-2.5 text-xs font-medium transition-colors ${
                    active
                      ? 'font-semibold text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>Project {idx + 1}</span>
                  {rep && (
                    <span className="ml-1.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {rep.passedTasks}/{rep.totalTasks}
                    </span>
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
        )}
      </header>

      {/* Only surface non-split status messages quietly */}
      {statusMsg && statusMsg !== t.exam.splitSuccessNote && (
        <p className="text-xs text-[var(--text-muted)]">{statusMsg}</p>
      )}

      {/* Task Workspace Card — 1:1 synced with ExamDockBar */}
      <div className="surface-card overflow-hidden rounded-2xl">
        {/* Task Tab Strip — Solid & Half-Half State Fills */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] px-4">
          <div className="flex items-stretch gap-2 overflow-x-auto" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'overview'}
              onClick={() => onSelectTab('overview')}
              className={`relative shrink-0 py-2 text-xs font-medium transition-colors ${
                activeTab === 'overview'
                  ? 'font-semibold text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.exam.overviewTab}
              {activeTab === 'overview' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563eb] dark:bg-[#60a5fa]"
                />
              )}
            </button>

            {activeProject.tasks.map((tk, idx) => {
              const isCurrent = activeTab === idx;
              const res = taskResults[tk.id] ?? currentReport?.tasks.find((r) => r.taskId === tk.id);
              const stateCls = getTaskStateClass(
                res?.passed,
                completedTasks[tk.id],
                flaggedTasks[tk.id]
              );
              return (
                <button
                  key={tk.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  onClick={() => onSelectTab(idx)}
                  className="relative flex shrink-0 items-center py-1.5 text-xs font-medium transition-colors"
                >
                  <span
                    className={`rounded-md px-2.5 py-0.5 transition-colors ${
                      stateCls ||
                      (isCurrent
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]')
                    } ${isCurrent ? 'font-semibold' : ''}`}
                  >
                    {t.exam.taskLabel} {idx + 1}
                  </span>
                  {isCurrent && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-1 bottom-0 h-[2px] bg-[#2563eb] dark:bg-[#60a5fa]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {sessionProjects.length > 1 && (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={currentProjectIdx === 0}
                onClick={() => onSwitchProject(currentProjectIdx - 1, 0)}
                className="inline-flex h-6 items-center gap-0.5 rounded-md px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-35 dark:hover:bg-white/[0.05]"
              >
                <ChevronLeft className="h-3 w-3" strokeWidth={1.7} />
                <span>{t.exam.prevProject}</span>
              </button>
              <button
                type="button"
                disabled={currentProjectIdx === sessionProjects.length - 1}
                onClick={() => onSwitchProject(currentProjectIdx + 1, 0)}
                className="inline-flex h-6 items-center gap-0.5 rounded-md px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-35 dark:hover:bg-white/[0.05]"
              >
                <span>{t.exam.nextProject}</span>
                <ChevronRight className="h-3 w-3" strokeWidth={1.7} />
              </button>
            </div>
          )}
        </div>

        {/* Instruction Content — recessed slate canvas matching ExamDockBar */}
        <div className="bg-[var(--surface-canvas)]/70 px-5 py-4">
          {activeTab === 'overview' ? (
            <div className="max-w-4xl space-y-1.5">
              <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                {projectTitle}
              </div>
              <p
                style={{ fontSize: `${promptFontSize}px` }}
                className="leading-relaxed text-[var(--text-secondary)]"
              >
                {lang === 'vi' ? activeProject.scenarioVi : activeProject.scenarioEn}
              </p>
            </div>
          ) : (
            task && (
              <div className="max-w-4xl space-y-2.5">
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  {(() => {
                    const rawTitle = (lang === 'vi' ? task.titleVi : task.titleEn).trim();
                    const label = `${t.exam.taskLabel} ${(activeTab as number) + 1}`;
                    return !rawTitle || /^Task\s*\d+$/i.test(rawTitle) ? label : `${label}: ${rawTitle}`;
                  })()}
                </div>

                <p
                  style={{ fontSize: `${promptFontSize}px` }}
                  className="leading-relaxed text-[var(--text-primary)]"
                >
                  <PromptText
                    text={lang === 'vi' ? task.instructionVi : task.instructionEn}
                    copyable={examMode === 'training'}
                  />
                </p>

                {taskCompat && (
                  <div className="flex items-start gap-2 border-l-2 border-sky-500/80 pl-2.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" strokeWidth={1.7} />
                    <div>
                      <span className="mr-1.5 inline-block rounded bg-sky-500/12 px-1.5 py-0.5 font-medium text-sky-700 dark:text-sky-300">
                        {taskCompat.minVersion === '365' ? t.exam.compatBadge365 : t.exam.compatBadge2019}
                      </span>
                      <span>{lang === 'vi' ? taskCompat.noteVi : taskCompat.noteEn}</span>
                    </div>
                  </div>
                )}

                {examMode === 'training' &&
                  activeProject.subject === 'excel' &&
                  listSeparator === ';' &&
                  task.domainId === 'E_D4' && (
                    <div className="border-l-2 border-amber-500/80 pl-2.5 text-[11.5px] text-amber-700 dark:text-amber-400">
                      {t.exam.listSepWarn}
                    </div>
                  )}

                {(examMode === 'training' || activeProject.gradingMode === 'guided') && showHint && (
                  <div className="space-y-2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {(lang === 'vi' ? task.hintVi : task.hintEn) && (
                      <div>
                        <span className="font-medium text-[var(--text-primary)]">
                          {lang === 'vi' ? 'Gợi ý: ' : 'Hint: '}
                        </span>
                        <span>
                          {adaptFormulaHintSeparator(
                            (lang === 'vi' ? task.hintVi : task.hintEn).replace(/\s*->\s*/g, ' → '),
                            activeProject.subject === 'excel' ? listSeparator : ','
                          )}
                        </span>
                        {activeProject.subject === 'excel' && task.domainId === 'E_D4' && (
                          <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)]">
                            ({t.exam.listSepHint}: &quot;{listSeparator}&quot;)
                          </span>
                        )}
                      </div>
                    )}
                    {((lang === 'vi' ? task.stepsVi : task.stepsEn) ?? task.stepsVi)?.length ? (
                      <div className="space-y-1 border-t border-[var(--border-hairline)] pt-2">
                        <div className="font-medium text-[var(--text-primary)]">{t.exam.stepsTitle}:</div>
                        <ol className="list-decimal space-y-0.5 pl-4">
                          {((lang === 'vi' ? task.stepsVi : task.stepsEn) ?? task.stepsVi ?? []).map((st, sIdx) => (
                            <li key={sIdx}>
                              {activeProject.subject === 'excel'
                                ? adaptFormulaHintSeparator(st, listSeparator)
                                : st}
                            </li>
                          ))}
                        </ol>
                      </div>
                    ) : null}
                    {(lang === 'vi' ? task.verifyVi : task.verifyEn || task.verifyVi) && (
                      <div className="border-t border-[var(--border-hairline)] pt-1.5 text-emerald-700 dark:text-emerald-400">
                        <span className="font-medium">{t.exam.verifyTitle}: </span>
                        <span>{lang === 'vi' ? task.verifyVi : task.verifyEn || task.verifyVi}</span>
                      </div>
                    )}
                    {(lang === 'vi' ? task.noteVi : task.noteEn || task.noteVi) && (
                      <div className="text-amber-700 dark:text-amber-400">
                        <span className="font-medium">{t.exam.trapNoteTitle}: </span>
                        <span>{lang === 'vi' ? task.noteVi : task.noteEn || task.noteVi}</span>
                      </div>
                    )}
                  </div>
                )}

                {taskResult && (
                  <div
                    className={`border-l-2 pl-3 text-xs font-medium ${
                      taskResult.passed
                        ? 'border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400'
                        : 'border-rose-600 text-rose-700 dark:border-rose-500 dark:text-rose-400'
                    }`}
                  >
                    {lang === 'vi' ? taskResult.detailVi : taskResult.detailEn}
                  </div>
                )}
              </div>
            )
          )}
        </div>

        {/* Full-bleed Neutral Action Footer — exact match to ExamDockBar */}
        <footer className="flex h-10 items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--surface-card)] px-4">
          <div className="flex items-center gap-2">
            {task && (
              <>
                <button
                  type="button"
                  onClick={() => onToggleComplete(task.id)}
                  className={`inline-flex h-7 items-center rounded-md px-3 text-xs font-medium transition-colors ${
                    completedTasks[task.id]
                      ? 'border border-transparent bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{t.exam.markCompleted}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleFlag(task.id)}
                  className={`inline-flex h-7 items-center rounded-md px-3 text-xs font-medium transition-colors ${
                    flaggedTasks[task.id]
                      ? 'border border-transparent bg-amber-600 text-white hover:bg-amber-700'
                      : 'border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{t.exam.flagReview}</span>
                </button>

                {(examMode === 'training' || activeProject.gradingMode === 'guided') && (
                  <>
                    <button
                      type="button"
                      onClick={onToggleHint}
                      className={`inline-flex h-7 items-center rounded-md px-3 text-xs font-medium transition-colors ${
                        showHint
                          ? 'border border-transparent bg-slate-800 text-white hover:bg-slate-700 dark:bg-slate-200 dark:text-slate-950 dark:hover:bg-white'
                          : 'border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{showHint ? t.exam.hideHint : t.exam.showHint}</span>
                    </button>

                    {activeProject.subject === 'excel' && task.targetSheet && (
                      <button
                        type="button"
                        onClick={() => onFocusSheet(task.targetSheet!)}
                        className="inline-flex h-7 items-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-emerald-500/45 hover:text-emerald-700 dark:hover:text-emerald-400"
                      >
                        <span>
                          {t.exam.goToSheet}: {task.targetSheet}
                        </span>
                      </button>
                    )}

                    {activeProject.gradingMode !== 'guided' && (
                      <button
                        type="button"
                        disabled={checkingTask || grading}
                        onClick={() => onCheckTask(task.id)}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-transparent bg-[#2563eb] px-3 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                      >
                        {checkingTask && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>{checkingTask ? t.exam.checkingTask : t.exam.checkTask}</span>
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label={t.exam.fontLarger}
              className="inline-flex h-7 items-center overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            >
              <button
                type="button"
                onClick={onDecreaseFont}
                disabled={!canDecreaseFont}
                title={t.exam.fontSmaller}
                aria-label={t.exam.fontSmaller}
                className="inline-flex h-full items-center px-2 font-mono text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-35 dark:hover:bg-white/[0.05]"
              >
                A-
              </button>
              <span className="h-3.5 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
              <button
                type="button"
                onClick={onIncreaseFont}
                disabled={!canIncreaseFont}
                title={t.exam.fontLarger}
                aria-label={t.exam.fontLarger}
                className="inline-flex h-full items-center px-2 font-mono text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-35 dark:hover:bg-white/[0.05]"
              >
                A+
              </button>
            </div>

            <span className="mx-0.5 h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

            <button
              type="button"
              disabled={activeTab === 'overview' || activeTab === 0}
              onClick={() => onSelectTab(typeof activeTab === 'number' ? activeTab - 1 : 0)}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.65} />
              <span>{t.exam.previousTask}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'overview') {
                  onSelectTab(0);
                } else if (activeTab < activeProject.tasks.length - 1) {
                  onSelectTab(activeTab + 1);
                } else if (currentProjectIdx < sessionProjects.length - 1) {
                  onSwitchProject(currentProjectIdx + 1, 0);
                }
              }}
              disabled={
                typeof activeTab === 'number' &&
                activeTab === activeProject.tasks.length - 1 &&
                currentProjectIdx === sessionProjects.length - 1
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)] disabled:opacity-40"
            >
              <span>
                {typeof activeTab === 'number' &&
                activeTab === activeProject.tasks.length - 1 &&
                currentProjectIdx < sessionProjects.length - 1
                  ? t.exam.nextProject
                  : t.exam.nextTask}
              </span>
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.65} />
            </button>
          </div>
        </footer>
      </div>

      {/* Single Project Score Report */}
      {currentReport && (
        <CertiportScoreReport
          subject={activeProject.subject}
          version={version}
          candidateName={candidateName}
          singleReport={currentReport}
        />
      )}

      {/* Confirmation Dialog for Reset / Finish / Exit */}
      {confirmConfig && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4 backdrop-blur-[1px] dark:bg-black/55"
        >
          <div className="surface-card w-full max-w-[440px] rounded-2xl p-5 shadow-xl">
            <h3
              id="exam-confirm-title"
              className="text-[15px] font-semibold text-[var(--text-primary)]"
            >
              {confirmConfig.title}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {confirmConfig.desc}
            </p>
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {'meta' in confirmConfig ? confirmConfig.meta : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {t.exam.cancelAction}
                </button>
                <button
                  type="button"
                  onClick={confirmConfig.onConfirm}
                  className={`inline-flex h-8 items-center rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    confirmConfig.destructive
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'cta-cobalt'
                  }`}
                >
                  {confirmConfig.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
