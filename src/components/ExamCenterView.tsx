import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  Info,
  Loader2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
  X,
} from './AppIcons';
import { useTranslation } from '../locales';
import { EXAM_PROJECTS, FULL_MOCK_EXAMS, type ExamProject, type FullMockExamPack } from '../data/exams';
import {
  isTauriDesktop,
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
import type { DomainStatRecord, MissedTaskRecord, SavedExamDraft, ScoreHistoryEntry } from '../lib/storage';
import { buildCustomMockProjects, buildMistakeProjects, OFFICIAL_DOMAINS } from '../lib/examAnalytics';
import { VisualSolutionCard } from './VisualSolutionCard';
import type { OfficeActivity } from '../App';
import { ExamWorkspaceSkeleton } from './Skeletons';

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
  struckClauses?: Record<string, boolean>;
  showHint: boolean;
  workingPath: string;
  grading: boolean;
  checkingTask: boolean;
  officeActivity?: OfficeActivity | null;
  listSeparator: string;
  usesMetricUnits?: boolean;
  officeUiLang?: string;
  scoreHistory?: ScoreHistoryEntry[];
  savedDraft?: SavedExamDraft | null;
  missedTasks?: Record<string, MissedTaskRecord>;
  domainStats?: Record<string, DomainStatRecord>;
  initialBankTab?: 'all' | 'gmetrix' | 'tdtu' | 'sheetdrill' | 'mistakes' | null;
  onConsumeInitialBankTab?: () => void;
  officeReady?: { hasWord: boolean; hasExcel: boolean; hasPowerpoint: boolean };
  projectReports: Record<string, ProjectGradeReport>;
  taskResults: Record<string, TaskGradeResult>;
  fullExamReport: FullExamGradeReport | null;
  projectDurationsSec?: Record<string, number>;
  statusMsg: string | null;
  onChangeMode: (mode: 'training' | 'testing') => void;
  onTogglePause: () => void;
  onDecreaseFont: () => void;
  onIncreaseFont: () => void;
  onStartFullExam: (pack: FullMockExamPack) => void;
  onStartSingleProject: (project: ExamProject) => void;
  onSwitchProject: (projIdx: number, targetTaskIdx?: number) => void;
  onExitSession: () => void;
  onSaveAndExitSession?: () => void;
  onResumeDraft?: () => void;
  onDiscardDraft?: () => void;
  onStartCustomSession?: (
    projects: ExamProject[],
    opts: {
      isFullExam: boolean;
      examMode?: 'training' | 'testing';
      initialTaskIdx?: number;
      titleVi?: string;
      titleEn?: string;
    }
  ) => void;
  onDismissMistake?: (taskId: string) => void;
  onSelectTab: (tab: 'overview' | number) => void;
  onToggleComplete: (taskId: string) => void;
  onToggleFlag: (taskId: string) => void;
  onToggleStrikeClause?: (clauseKey: string) => void;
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

function formatOfficeActivity(
  activity: OfficeActivity,
  examT: ReturnType<typeof useTranslation>['t']['exam']
): string {
  const subjectLabel = SUBJECT_DISPLAY[activity.subject];
  if (activity.kind === 'launching') {
    return `${examT.activityLaunching} Microsoft ${subjectLabel}${
      activity.autoSplit ? ` - ${examT.activitySplitHint}` : ''
    }...`;
  }
  if (activity.kind === 'switching') {
    return `${examT.activitySwitching} ${activity.projectLabel ?? `Microsoft ${subjectLabel}`}...`;
  }
  if (activity.kind === 'resetting') {
    return `${examT.activityResetting} Microsoft ${subjectLabel}...`;
  }
  if (activity.kind === 'gradingFull') {
    return examT.activityGradingFull;
  }
  return examT.activityGradingProject;
}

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

function getTaskUnderlineClass(
  passed: boolean | undefined,
  done: boolean | undefined,
  flag: boolean | undefined
): string {
  if (passed !== undefined) {
    if (passed) return 'bg-emerald-500';
    return 'bg-rose-500';
  }
  if (done) return 'bg-emerald-500';
  if (flag) return 'bg-amber-500';
  return 'bg-[#2563eb] dark:bg-[#60a5fa]';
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
  struckClauses,
  showHint,
  workingPath: _workingPath,
  grading,
  checkingTask,
  officeActivity = null,
  listSeparator,
  usesMetricUnits = false,
  officeUiLang = '',
  scoreHistory = [],
  savedDraft = null,
  missedTasks = {},
  domainStats = {},
  initialBankTab = null,
  onConsumeInitialBankTab,
  officeReady,
  projectReports,
  taskResults,
  fullExamReport,
  projectDurationsSec,
  statusMsg,
  onChangeMode,
  onTogglePause,
  onDecreaseFont,
  onIncreaseFont,
  onStartFullExam,
  onStartSingleProject,
  onSwitchProject,
  onExitSession,
  onSaveAndExitSession,
  onResumeDraft,
  onDiscardDraft,
  onStartCustomSession,
  onDismissMistake,
  onSelectTab,
  onToggleComplete,
  onToggleFlag,
  onToggleStrikeClause,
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
  const [examBankTab, setExamBankTab] = useState<'all' | 'gmetrix' | 'tdtu' | 'sheetdrill' | 'mistakes'>('all');
  const [selectedPackId, setSelectedPackId] = useState<string>('');
  const [showVisual, setShowVisual] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSubject, setCustomSubject] = useState<MosSubject>(
    subjectFilter === 'all' ? 'excel' : subjectFilter
  );
  const [customStrategy, setCustomStrategy] = useState<'weakest' | 'random' | 'domain'>('weakest');
  const [customDomainId, setCustomDomainId] = useState<string>('E_D4');
  const [customCount, setCustomCount] = useState<3 | 5 | 7>(5);
  const [customExamMode, setCustomExamMode] = useState<'training' | 'testing'>(examMode);
  const [domainMenuOpen, setDomainMenuOpen] = useState(false);
  const domainMenuRef = useRef<HTMLDivElement | null>(null);
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState(false);
  const [pendingDismissMistake, setPendingDismissMistake] = useState<{
    taskId: string;
    label: string;
  } | null>(null);

  useEffect(() => {
    if (!customModalOpen) {
      setDomainMenuOpen(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (domainMenuOpen) {
          setDomainMenuOpen(false);
        } else {
          setCustomModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customModalOpen, domainMenuOpen]);

  useEffect(() => {
    if (!domainMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (domainMenuRef.current && !domainMenuRef.current.contains(e.target as Node)) {
        setDomainMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [domainMenuOpen]);

  useEffect(() => {
    setDomainMenuOpen(false);
  }, [customSubject, customStrategy]);

  useEffect(() => {
    if (!confirmDiscardDraft) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setConfirmDiscardDraft(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmDiscardDraft]);

  useEffect(() => {
    if (!pendingDismissMistake) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPendingDismissMistake(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingDismissMistake]);

  useEffect(() => {
    if (initialBankTab) {
      setExamBankTab(initialBankTab);
      onConsumeInitialBankTab?.();
    }
  }, [initialBankTab, onConsumeInitialBankTab]);

  useEffect(() => {
    if (subjectFilter !== 'all') {
      setCustomSubject(subjectFilter);
      const firstDom = OFFICIAL_DOMAINS.find((d) => d.subject === subjectFilter);
      if (firstDom) setCustomDomainId(firstDom.domainId);
    }
  }, [subjectFilter]);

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
      <div className="mx-auto w-full max-w-[1380px] px-4 pt-3 pb-10 sm:px-7">
        <CertiportScoreReport
          subject={fullExamReport.subject}
          version={version}
          candidateName={candidateName}
          fullReport={fullExamReport}
          projectDurationsSec={projectDurationsSec}
          onClose={onDismissFullReport}
          onPracticeFailed={(failedProjectIds) => {
            const picks = failedProjectIds
              .map((pid) => EXAM_PROJECTS.find((p) => p.id === pid))
              .filter((p): p is ExamProject => Boolean(p));
            if (picks.length > 0 && onStartCustomSession) {
              onDismissFullReport();
              onStartCustomSession(picks, {
                isFullExam: picks.length > 1,
                examMode: 'training',
                titleVi: `${t.exam.practiceFailedBtn}`,
                titleEn: `${t.exam.practiceFailedBtn}`,
              });
            }
          }}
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
    if (isDesktop && officeUiLang === 'vi') {
      envNotes.push(t.exam.lobbyOfficeViNote);
    }
    if (isDesktop && usesMetricUnits) {
      envNotes.push(t.exam.lobbyMetricNote);
    }

    const mistakeEntries = buildMistakeProjects(missedTasks, subjectFilter);
    const totalMissedCount = mistakeEntries.reduce((sum, item) => sum + item.missedCount, 0);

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

        {/* Saved Draft Resume Card */}
        {savedDraft && onResumeDraft && onDiscardDraft && (
          <div className="surface-card flex flex-col justify-between gap-3 rounded-2xl border-l-4 border-l-[#2563eb] p-4 sm:flex-row sm:items-center">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <SubjectBadge subject={savedDraft.subject} compact />
                <span className="text-xs font-semibold text-[#2563eb] dark:text-[#60a5fa]">
                  {t.dashboard.resumeBannerTitle}
                </span>
              </div>
              <div className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                {lang === 'vi' ? savedDraft.titleVi : savedDraft.titleEn}
              </div>
              <div className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                Project {savedDraft.currentProjectIdx + 1}/{savedDraft.projectIds.length} -{' '}
                {formatTimer(savedDraft.secondsLeft)}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardDraft(true)}
                className="inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400"
              >
                {t.dashboard.discardDraftBtn}
              </button>
              <button
                type="button"
                onClick={onResumeDraft}
                className="cta-cobalt inline-flex h-8 items-center rounded-lg px-4 text-xs font-medium"
              >
                {t.dashboard.resumeBtn}
              </button>
            </div>
          </div>
        )}

        {/* Unified Master-Detail Exam Bank Workspace */}
        <section className="surface-card overflow-hidden rounded-2xl">
          {/* Integrated Underline Tab Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5">
            <div role="tablist" className="flex items-center gap-6 overflow-x-auto">
              {(hasSheetDrill
                ? ([
                    { id: 'all', label: t.exam.tabAutoGraded },
                    { id: 'gmetrix', label: t.exam.tabGmetrixPacks },
                    { id: 'tdtu', label: t.exam.tabTdtuPacks },
                    { id: 'sheetdrill', label: t.exam.tabSheetDrillPacks },
                    {
                      id: 'mistakes',
                      label: t.exam.tabMistakes,
                    },
                  ] as const)
                : ([
                    { id: 'all', label: t.exam.tabAutoGraded },
                    { id: 'gmetrix', label: t.exam.tabGmetrixPacks },
                    { id: 'tdtu', label: t.exam.tabTdtuPacks },
                    {
                      id: 'mistakes',
                      label: t.exam.tabMistakes,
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

            {onStartCustomSession && (
              <button
                type="button"
                onClick={() => {
                  setCustomExamMode(examMode);
                  setCustomModalOpen(true);
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[#3b82f6] hover:text-[#2563eb] dark:hover:text-[#60a5fa]"
              >
                <span>{t.exam.customMockBtn}</span>
              </button>
            )}
          </div>

          {effectiveBankTab === 'mistakes' ? (
            mistakeEntries.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[var(--text-muted)]">
                {t.exam.mistakesEmpty}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {mistakeEntries.length > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="text-xs text-[var(--text-secondary)]">
                      {mistakeEntries.length} Projects - {totalMissedCount} {t.exam.tasksCount}
                    </div>
                    {onStartCustomSession && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartCustomSession(
                            mistakeEntries.map((m) => m.project),
                            {
                              isFullExam: true,
                              examMode: 'training',
                              titleVi: t.exam.practiceAllMistakes,
                              titleEn: t.exam.practiceAllMistakes,
                            }
                          )
                        }
                        className="inline-flex h-8 items-center rounded-lg bg-[#2563eb] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
                      >
                        {t.exam.practiceAllMistakes}
                      </button>
                    )}
                  </div>
                )}

                {mistakeEntries.map(({ project, missedTaskIds }) => {
                  const orderedTaskIds = [...missedTaskIds].sort((a, b) => {
                    const ia = project.tasks.findIndex((tk) => tk.id === a);
                    const ib = project.tasks.findIndex((tk) => tk.id === b);
                    return (ia < 0 ? Number.MAX_SAFE_INTEGER : ia) - (ib < 0 ? Number.MAX_SAFE_INTEGER : ib);
                  });
                  const firstTaskIdx = Math.max(
                    0,
                    project.tasks.findIndex((tk) => orderedTaskIds.includes(tk.id))
                  );
                  const launchProjectAt = (taskIdx: number) => {
                    if (onStartCustomSession) {
                      onStartCustomSession([project], {
                        isFullExam: false,
                        examMode: 'training',
                        initialTaskIdx: taskIdx,
                      });
                    } else {
                      onStartSingleProject(project);
                    }
                  };

                  return (
                    <div key={project.id}>
                      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)]/40 px-5 py-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <OfficeAppLogo subject={project.subject} className="h-4 w-4 shrink-0" />
                          <span className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                            {cleanProjectTitle(getProjectTitle(project, version, lang))}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => launchProjectAt(firstTaskIdx)}
                          className={`inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-xs font-medium transition-colors ${
                            mistakeEntries.length === 1
                              ? 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                              : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'
                          }`}
                        >
                          {t.exam.practiceProjectMistakes}
                        </button>
                      </div>

                      <div className="divide-y divide-[var(--border-hairline)]">
                        {orderedTaskIds.map((tid) => {
                          const rec = missedTasks[tid];
                          const tIdx = project.tasks.findIndex((tk) => tk.id === tid);
                          const tk = tIdx >= 0 ? project.tasks[tIdx] : null;
                          const taskTitle = tk
                            ? lang === 'vi'
                              ? tk.titleVi
                              : tk.titleEn
                            : tid;
                          const taskInstruction = tk
                            ? lang === 'vi'
                              ? tk.instructionVi
                              : tk.instructionEn
                            : rec
                              ? lang === 'vi'
                                ? rec.lastDetailVi
                                : rec.lastDetailEn
                              : '';
                          const rawDetail = rec
                            ? lang === 'vi'
                              ? rec.lastDetailVi
                              : rec.lastDetailEn
                            : undefined;

                          return (
                            <div
                              key={tid}
                              className="group flex items-center justify-between gap-4 px-5 py-2.5 transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.025]"
                            >
                              <button
                                type="button"
                                onClick={() => launchProjectAt(tIdx >= 0 ? tIdx : firstTaskIdx)}
                                title={rawDetail}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                                  <span className="font-medium text-[var(--text-primary)] group-hover:text-[#2563eb] dark:group-hover:text-[#60a5fa]">
                                    {taskTitle}
                                  </span>
                                  {rec && (
                                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                                      - {rec.missCount} {lang === 'vi' ? 'lần' : 'x'}
                                    </span>
                                  )}
                                </div>
                                {taskInstruction && (
                                  <div className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                                    {taskInstruction}
                                  </div>
                                )}
                              </button>

                              {onDismissMistake && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDismissMistake({
                                      taskId: tid,
                                      label: `${cleanProjectTitle(getProjectTitle(project, version, lang))} - ${taskTitle}`,
                                    })
                                  }
                                  className="inline-flex h-7 shrink-0 items-center rounded-md px-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                                >
                                  {lang === 'vi' ? 'Bỏ qua' : 'Dismiss'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : !selectedPack ? (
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
                                  className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                                    bestFull.passed
                                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                      : 'bg-black/[0.045] text-[var(--text-secondary)] dark:bg-white/[0.07]'
                                  }`}
                                >
                                  {bestFull.score}/1000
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
                            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                              bestFull.passed
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                : 'bg-black/[0.045] text-[var(--text-secondary)] dark:bg-white/[0.07]'
                            }`}
                          >
                            {bestFull.score}/1000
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

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-[var(--text-muted)]">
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
                              <span>
                                {t.exam.bestScoreLabel}{' '}
                                <span
                                  className={`font-semibold ${
                                    bestFull.passed
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-[var(--text-primary)]'
                                  }`}
                                >
                                  {bestFull.score}/1000
                                </span>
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
                  {visibleProjects.map((project, idx) => (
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
                        <span className="hidden font-mono text-xs tabular-nums text-[var(--text-muted)] sm:inline">
                          {project.tasks.length} {t.exam.tasksCount}
                        </span>
                        <ArrowRight
                          className="h-3.5 w-3.5 text-[var(--text-muted)] transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]"
                          strokeWidth={1.6}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Custom / Weak-Domain Mock Builder Modal */}
        {customModalOpen && onStartCustomSession && (() => {
          const domainMatchCount = EXAM_PROJECTS.filter(
            (p) => p.subject === customSubject && p.tasks.some((tk) => tk.domainId === customDomainId)
          ).length;
          const targetProjectCount =
            customStrategy === 'domain'
              ? Math.min(customCount, domainMatchCount)
              : Math.min(
                  customCount,
                  EXAM_PROJECTS.filter((p) => p.subject === customSubject).length
                );

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="custom-mock-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4 backdrop-blur-[1px] dark:bg-black/60"
            >
              <div className="surface-card w-full max-w-[460px] space-y-5 rounded-2xl p-5 shadow-2xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3
                      id="custom-mock-title"
                      className="text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
                    >
                      {t.exam.customMockTitle}
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {t.exam.customMockSubtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomModalOpen(false)}
                    aria-label={t.common.close}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>

                <div className="space-y-4 text-xs">
                  <div>
                    <div className="mb-1.5 font-medium text-[var(--text-secondary)]">
                      {t.exam.customMockSubjectLabel}
                    </div>
                    <div className="grid grid-cols-3 gap-0.5 rounded-[10px] border border-[var(--border-hairline)] bg-black/[0.035] p-[3px] dark:bg-white/[0.04]">
                      {(['word', 'excel', 'powerpoint'] as const).map((sub) => {
                        const active = customSubject === sub;
                        return (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => {
                              setCustomSubject(sub);
                              const firstDom = OFFICIAL_DOMAINS.find((d) => d.subject === sub);
                              if (firstDom) setCustomDomainId(firstDom.domainId);
                            }}
                            className={`flex h-8 items-center justify-center gap-2 rounded-[7px] font-medium transition-colors duration-150 ${
                              active
                                ? 'surface-raised-active text-[var(--text-primary)]'
                                : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <OfficeAppLogo subject={sub} className="h-4 w-4" />
                            <span>{SUBJECT_DISPLAY[sub]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 font-medium text-[var(--text-secondary)]">
                      {t.exam.customMockModeLabel}
                    </div>
                    <div
                      role="radiogroup"
                      aria-label={t.exam.customMockModeLabel}
                      className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]"
                    >
                      {(
                        [
                          ['weakest', t.exam.customMockModeWeak],
                          ['random', t.exam.customMockModeRandom],
                          ['domain', t.exam.customMockModeDomain],
                        ] as const
                      ).map(([key, label]) => {
                        const active = customStrategy === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setCustomStrategy(key)}
                            className="flex w-full items-center gap-2.5 py-2.5 text-left transition-colors hover:text-[var(--text-primary)]"
                          >
                            <span
                              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                active
                                  ? 'border-[#2563eb] bg-[#2563eb] dark:border-[#3b82f6] dark:bg-[#3b82f6]'
                                  : 'border-[var(--border-strong)] bg-[var(--surface-card)]'
                              }`}
                            >
                              {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                            </span>
                            <span
                              className={
                                active
                                  ? 'font-medium text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)]'
                              }
                            >
                              {label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {customStrategy === 'domain' && (() => {
                    const subjectDomains = OFFICIAL_DOMAINS.filter(
                      (d) => d.subject === customSubject
                    );
                    const selectedDomain =
                      subjectDomains.find((d) => d.domainId === customDomainId) ??
                      subjectDomains[0];

                    return (
                      <div ref={domainMenuRef} className="relative">
                        <div className="mb-1.5 font-medium text-[var(--text-secondary)]">
                          {t.exam.customMockDomainLabel}
                        </div>
                        <button
                          type="button"
                          onClick={() => setDomainMenuOpen((prev) => !prev)}
                          aria-haspopup="listbox"
                          aria-expanded={domainMenuOpen}
                          className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                        >
                          <span className="truncate">
                            {selectedDomain
                              ? lang === 'vi'
                                ? selectedDomain.nameVi
                                : selectedDomain.nameEn
                              : ''}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${
                              domainMenuOpen ? 'rotate-180' : ''
                            }`}
                            strokeWidth={1.75}
                          />
                        </button>

                        {domainMenuOpen && (
                          <div
                            role="listbox"
                            aria-label={t.exam.customMockDomainLabel}
                            className="surface-card absolute inset-x-0 z-30 mt-1.5 max-h-[210px] overflow-y-auto rounded-xl p-1 shadow-[0_14px_36px_rgba(0,0,0,0.18)]"
                          >
                            {subjectDomains.map((dom, idx) => {
                              const active = dom.domainId === selectedDomain?.domainId;
                              return (
                                <button
                                  key={dom.domainId}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  onClick={() => {
                                    setCustomDomainId(dom.domainId);
                                    setDomainMenuOpen(false);
                                  }}
                                  className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                    active
                                      ? 'bg-black/[0.05] font-medium text-[var(--text-primary)] dark:bg-white/[0.07]'
                                      : 'text-[var(--text-secondary)] hover:bg-black/[0.035] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
                                  }`}
                                >
                                  <span className="flex min-w-0 items-center gap-2.5">
                                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                                      {String(idx + 1).padStart(2, '0')}
                                    </span>
                                    <span className="truncate">
                                      {lang === 'vi' ? dom.nameVi : dom.nameEn}
                                    </span>
                                  </span>
                                  {active && (
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563eb] dark:bg-[#60a5fa]" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 font-medium text-[var(--text-secondary)]">
                        {t.exam.customMockCountLabel}
                      </div>
                      <div className="grid grid-cols-3 gap-0.5 rounded-[10px] border border-[var(--border-hairline)] bg-black/[0.035] p-[3px] dark:bg-white/[0.04]">
                        {([3, 5, 7] as const).map((cnt) => {
                          const active = customCount === cnt;
                          return (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => setCustomCount(cnt)}
                              className={`h-7 rounded-[7px] font-medium tabular-nums transition-colors duration-150 ${
                                active
                                  ? 'surface-raised-active text-[var(--text-primary)]'
                                  : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {cnt}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 font-medium text-[var(--text-secondary)]">
                        {t.exam.customMockExamModeLabel}
                      </div>
                      <div className="grid grid-cols-2 gap-0.5 rounded-[10px] border border-[var(--border-hairline)] bg-black/[0.035] p-[3px] dark:bg-white/[0.04]">
                        {(
                          [
                            ['training', t.exam.modeTraining],
                            ['testing', t.exam.modeTesting],
                          ] as const
                        ).map(([mKey, mLabel]) => {
                          const active = customExamMode === mKey;
                          return (
                            <button
                              key={mKey}
                              type="button"
                              onClick={() => setCustomExamMode(mKey)}
                              className={`h-7 rounded-[7px] font-medium transition-colors duration-150 ${
                                active
                                  ? 'surface-raised-active text-[var(--text-primary)]'
                                  : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {mLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-3.5">
                  <button
                    type="button"
                    onClick={() => setCustomModalOpen(false)}
                    className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                  >
                    {t.exam.cancelAction}
                  </button>
                  <button
                    type="button"
                    disabled={targetProjectCount === 0}
                    onClick={() => {
                      const picks = buildCustomMockProjects(customSubject, customStrategy, {
                        count: customCount,
                        version,
                        targetDomainId: customDomainId,
                        missedTasks,
                        domainStats,
                      });
                      setCustomModalOpen(false);
                      if (picks.length > 0) {
                        const subjName = SUBJECT_DISPLAY[customSubject];
                        const domainMeta = OFFICIAL_DOMAINS.find(
                          (d) => d.domainId === customDomainId
                        );
                        const titleVi =
                          customStrategy === 'weakest'
                            ? `Đề luyện lỗ hổng - ${subjName}`
                            : customStrategy === 'random'
                              ? `Đề trộn chuẩn MOS ${version} - ${subjName}`
                              : `Luyện ${domainMeta?.nameVi ?? customDomainId} - ${subjName}`;
                        const titleEn =
                          customStrategy === 'weakest'
                            ? `Weak-Spot Mock - ${subjName}`
                            : customStrategy === 'random'
                              ? `Balanced MOS ${version} Mock - ${subjName}`
                              : `Drill: ${domainMeta?.nameEn ?? customDomainId} - ${subjName}`;
                        onStartCustomSession(picks, {
                          isFullExam: picks.length > 1,
                          examMode: customExamMode,
                          titleVi,
                          titleEn,
                        });
                      }
                    }}
                    className="inline-flex h-8 items-center rounded-lg bg-[#2563eb] px-4 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t.exam.customMockStart}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {confirmDiscardDraft && onDiscardDraft && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exam-discard-draft-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4 backdrop-blur-[1px] dark:bg-black/55"
          >
            <div className="surface-card w-full max-w-[420px] rounded-2xl p-5 shadow-xl">
              <h3
                id="exam-discard-draft-title"
                className="text-[15px] font-semibold text-[var(--text-primary)]"
              >
                {t.dashboard.confirmDiscardDraftTitle}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {t.dashboard.confirmDiscardDraftDesc}
              </p>
              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscardDraft(false)}
                  className="inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {t.exam.cancelAction}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardDraft(false);
                    onDiscardDraft();
                  }}
                  className="inline-flex h-8 items-center rounded-lg bg-rose-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-rose-700"
                >
                  {t.dashboard.discardDraftBtn}
                </button>
              </div>
            </div>
          </div>
        )}

        {pendingDismissMistake && onDismissMistake && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exam-dismiss-mistake-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4 backdrop-blur-[1px] dark:bg-black/55"
          >
            <div className="surface-card w-full max-w-[420px] rounded-2xl p-5 shadow-xl">
              <h3
                id="exam-dismiss-mistake-title"
                className="text-[15px] font-semibold text-[var(--text-primary)]"
              >
                {lang === 'vi' ? 'Bỏ qua câu này?' : 'Dismiss this task?'}
              </h3>
              <p className="mt-1.5 text-xs font-medium text-[var(--text-primary)]">
                {pendingDismissMistake.label}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {lang === 'vi'
                  ? 'Xóa khỏi danh sách Câu hay sai. Nếu sau này làm sai lại, câu sẽ tự hiện trở lại.'
                  : 'Remove from Frequent Mistakes. It will reappear if you miss it again.'}
              </p>
              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDismissMistake(null)}
                  className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                >
                  {t.exam.cancelAction}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDismissMistake(pendingDismissMistake.taskId);
                    setPendingDismissMistake(null);
                  }}
                  className="inline-flex h-8 items-center rounded-lg bg-[#dc2626] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#b91c1c]"
                >
                  {lang === 'vi' ? 'Bỏ qua' : 'Dismiss'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Active Session (Full Window View)
  const activeProject = sessionProjects[currentProjectIdx];
  const isOfficeBusy = Boolean(
    officeActivity &&
      (officeActivity.kind === 'launching' ||
        officeActivity.kind === 'switching' ||
        officeActivity.kind === 'resetting')
  );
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
              confirmLabel: onSaveAndExitSession ? t.exam.exitWithoutSave : t.exam.confirmExitAction,
              saveLabel: onSaveAndExitSession ? t.exam.saveAndExit : undefined,
              destructive: true,
              onSaveAndConfirm: onSaveAndExitSession
                ? () => {
                    setPendingAction(null);
                    onSaveAndExitSession();
                  }
                : undefined,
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
                  className={`text-xs font-medium tabular-nums ${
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
                disabled={isOfficeBusy || grading}
                title={t.exam.openOffice}
                aria-label={t.exam.openOffice}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)] disabled:opacity-50"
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
                onClick={() => setPendingAction('reset')}
                disabled={isOfficeBusy || grading}
                title={t.exam.resetFile}
                aria-label={t.exam.resetFile}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)] disabled:opacity-50"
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
                <span>
                  {grading
                    ? lang === 'vi'
                      ? 'Đang chấm...'
                      : 'Grading...'
                    : lang === 'vi'
                      ? 'Chấm Project'
                      : 'Grade'}
                </span>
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

            <span className="mx-0.5 h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

            <button
              type="button"
              onClick={onDockSplit}
              title={t.exam.dockBottom}
              aria-label={t.exam.dockBottom}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
            >
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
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
                  disabled={isOfficeBusy || grading}
                  onClick={() => onSwitchProject(idx, 0)}
                  className={`relative shrink-0 pb-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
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

      {/* Live Office Step Strip (skip redundant grading banner since Grade button + hairline bar show progress) */}
      {officeActivity &&
      officeActivity.kind !== 'grading' &&
      officeActivity.kind !== 'gradingFull' ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center rounded-xl border border-[#2563eb]/15 bg-[#2563eb]/[0.06] px-3.5 py-2 dark:border-[#60a5fa]/20 dark:bg-[#60a5fa]/[0.10]"
        >
          <span className="text-xs font-medium text-[var(--text-primary)]">
            {formatOfficeActivity(officeActivity, t.exam)}
          </span>
        </div>
      ) : (
        statusMsg &&
        statusMsg !== t.exam.splitSuccessNote && (
          <p className="text-xs text-[var(--text-muted)]">{statusMsg}</p>
        )
      )}

      {/* Task Workspace Card — 1:1 synced with ExamDockBar */}
      <div className="surface-card relative overflow-hidden rounded-2xl">
        {(officeActivity || checkingTask) && (
          <div aria-hidden="true" className="progress-bar-indeterminate absolute inset-x-0 top-0 z-10" />
        )}
        {/* Task Tab Strip — Solid & Half-Half State Fills */}
        <div
          className={`flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] px-4 transition-opacity ${
            isOfficeBusy ? 'pointer-events-none opacity-60' : ''
          }`}
        >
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
                      className={`absolute inset-x-1 bottom-0 h-[2px] ${getTaskUnderlineClass(
                        res?.passed,
                        completedTasks[tk.id],
                        flaggedTasks[tk.id]
                      )}`}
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
                disabled={currentProjectIdx === 0 || isOfficeBusy || grading}
                onClick={() => onSwitchProject(currentProjectIdx - 1, 0)}
                className="inline-flex h-6 items-center gap-0.5 rounded-md px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-35 dark:hover:bg-white/[0.05]"
              >
                <ChevronLeft className="h-3 w-3" strokeWidth={1.7} />
                <span>{t.exam.prevProject}</span>
              </button>
              <button
                type="button"
                disabled={currentProjectIdx === sessionProjects.length - 1 || isOfficeBusy || grading}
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
          {isOfficeBusy ? (
            <ExamWorkspaceSkeleton />
          ) : (
            <div className="mos-fade-in">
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
                        const cleanedTitle = rawTitle.replace(/^(?:Task|Nhiệm vụ|Câu)\s*\d+\s*[:.-]?\s*/i, '').trim();
                        return !cleanedTitle ? label : `${label}: ${cleanedTitle}`;
                      })()}
                    </div>

                    <p
                      style={{ fontSize: `${promptFontSize}px` }}
                      className="leading-relaxed text-[var(--text-primary)]"
                    >
                      <PromptText
                        text={lang === 'vi' ? task.instructionVi : task.instructionEn}
                        copyable={examMode === 'training'}
                        taskKey={task.id}
                        struckClauses={struckClauses}
                        onToggleStrike={onToggleStrikeClause}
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

                    {(examMode === 'training' || activeProject.gradingMode === 'guided') &&
                  activeProject.gradingMode !== 'guided' &&
                  showVisual && (
                    <VisualSolutionCard
                      projectId={activeProject.id}
                      taskId={task.id}
                      subject={activeProject.subject}
                      listSeparator={listSeparator}
                      fallbackVerify={lang === 'vi' ? task.verifyVi : task.verifyEn || task.verifyVi}
                      fallbackRibbon={task.ribbonPath}
                    />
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

                    {activeProject.gradingMode !== 'guided' && (
                      <button
                        type="button"
                        onClick={() => setShowVisual((v) => !v)}
                        className={`inline-flex h-7 items-center rounded-md px-3 text-xs font-medium transition-colors ${
                          showVisual
                            ? 'border border-transparent bg-emerald-700 text-white hover:bg-emerald-800'
                            : 'border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>{showVisual ? t.exam.hideVisualSolutionBtn : t.exam.visualSolutionBtn}</span>
                      </button>
                    )}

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
                  className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                >
                  {t.exam.cancelAction}
                </button>
                <button
                  type="button"
                  onClick={confirmConfig.onConfirm}
                  className={`inline-flex h-8 items-center rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    confirmConfig.destructive
                      ? 'bg-[#dc2626] text-white hover:bg-[#b91c1c]'
                      : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                  }`}
                >
                  {confirmConfig.confirmLabel}
                </button>
                {'saveLabel' in confirmConfig && confirmConfig.saveLabel && confirmConfig.onSaveAndConfirm && (
                  <button
                    type="button"
                    onClick={confirmConfig.onSaveAndConfirm}
                    className="inline-flex h-8 items-center rounded-lg bg-[#2563eb] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
                  >
                    {confirmConfig.saveLabel}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
