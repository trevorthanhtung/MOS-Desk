import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  FolderOpen,
  Info,
  LayoutGrid,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
  X,
} from './AppIcons';
import { useTranslation } from '../locales';
import type { ExamProject } from '../data/exams';
import type { MosVersion, ProjectGradeReport, TaskGradeResult } from '../lib/tauri';
import { adaptFormulaHintSeparator, PromptText } from './PromptText';
import { getTaskVersionCompat } from '../lib/versionCompat';
import { OfficeAppLogo } from './SubjectBadge';
import type { OfficeActivity } from '../App';
import { ExamDockSkeleton } from './Skeletons';
import { VisualSolutionCard } from './VisualSolutionCard';

interface ExamDockBarProps {
  version: MosVersion;
  projects: ExamProject[];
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
  grading: boolean;
  checkingTask: boolean;
  officeActivity?: OfficeActivity | null;
  listSeparator: string;
  projectReports: Record<string, ProjectGradeReport>;
  taskResults: Record<string, TaskGradeResult>;
  statusMsg: string | null;
  onTogglePause: () => void;
  onDecreaseFont: () => void;
  onIncreaseFont: () => void;
  onSelectTab: (tab: 'overview' | number) => void;
  onSwitchProject: (projIdx: number, targetTaskIdx?: number) => void;
  onToggleComplete: (taskId: string) => void;
  onToggleFlag: (taskId: string) => void;
  onToggleStrikeClause?: (clauseKey: string) => void;
  onToggleHint: () => void;
  onCheckTask: (taskId: string) => void;
  onFocusSheet: (sheetName: string) => void;
  onOpenOffice: (reset: boolean) => void;
  onOpenProjectFolder?: () => void;
  onResnapOffice: () => void;
  onGradeProject: () => void;
  onFinishExam: () => void;
  onExpandFull: () => void;
  onExit: () => void;
  onSaveAndExit?: () => void;
}

function formatTimer(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function cleanProjectTitle(raw: string): string {
  return raw.replace(/^Project\s*\d+\s*:\s*/i, '').trim();
}

const SUBJECT_DISPLAY: Record<OfficeActivity['subject'], string> = {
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

export function ExamDockBar({
  version,
  projects,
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
  grading,
  checkingTask,
  officeActivity = null,
  listSeparator,
  projectReports,
  taskResults,
  statusMsg,
  onTogglePause,
  onDecreaseFont,
  onIncreaseFont,
  onSelectTab,
  onSwitchProject,
  onToggleComplete,
  onToggleFlag,
  onToggleStrikeClause,
  onToggleHint,
  onCheckTask,
  onFocusSheet,
  onOpenOffice,
  onOpenProjectFolder,
  onResnapOffice,
  onGradeProject,
  onFinishExam,
  onExpandFull,
  onExit,
  onSaveAndExit,
}: ExamDockBarProps) {
  const { lang, setLang, t } = useTranslation();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<'reset' | 'finish' | 'exit' | null>(null);
  const [showVisual, setShowVisual] = useState(false);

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

  const project = projects[currentProjectIdx];
  const isOfficeBusy = Boolean(
    officeActivity &&
      (officeActivity.kind === 'launching' ||
        officeActivity.kind === 'switching' ||
        officeActivity.kind === 'resetting')
  );
  const currentReport = projectReports[project.id];
  const task = typeof activeTab === 'number' ? project.tasks[activeTab] : null;
  const taskResult = task
    ? taskResults[task.id] ?? currentReport?.tasks.find((r) => r.taskId === task.id)
    : null;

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

  const projectTitle = cleanProjectTitle(lang === 'vi' ? project.titleVi : project.titleEn);
  const allTasks = projects.flatMap((p) => p.tasks);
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
              confirmLabel: onSaveAndExit ? t.exam.exitWithoutSave : t.exam.confirmExitAction,
              saveLabel: onSaveAndExit ? t.exam.saveAndExit : undefined,
              destructive: true,
              onSaveAndConfirm: onSaveAndExit
                ? () => {
                    setPendingAction(null);
                    onSaveAndExit();
                  }
                : undefined,
              onConfirm: () => {
                setPendingAction(null);
                onExit();
              },
            }
          : null;

  return (
    <div className="relative flex h-[100dvh] flex-col justify-between bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Unified Top Control Bar — draggable on desktop */}
      <header
        data-tauri-drag-region
        className="relative flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--surface-sidebar)] px-3.5"
      >
        {(officeActivity || checkingTask) && (
          <div
            aria-hidden="true"
            className="progress-bar-indeterminate absolute inset-x-0 bottom-0 z-10"
          />
        )}
        {/* Left: Subject, Project index, concise title, timer, score */}
        <div className="flex min-w-0 items-center gap-2.5">
          <OfficeAppLogo subject={project.subject} className="h-4 w-4" />
          <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            {t.exam.projectOf} {currentProjectIdx + 1}/{projects.length}
          </span>
          <span className="hidden truncate text-xs text-[var(--text-secondary)] md:inline">
            - {projectTitle}
          </span>

          <span className="h-3.5 w-px shrink-0 bg-[var(--border-hairline)]" aria-hidden="true" />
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
              <span className="h-3.5 w-px shrink-0 bg-[var(--border-hairline)]" aria-hidden="true" />
              <span
                className={`shrink-0 text-xs font-medium tabular-nums ${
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

        {/* Right: 3-zone Linear-style grouped controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Zone 1: Quiet segmented icon utility pill */}
          <div className="inline-flex h-7 items-center gap-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => onOpenOffice(false)}
              disabled={isOfficeBusy || grading}
              title={t.exam.openOffice}
              aria-label={t.exam.openOffice}
              className="inline-flex h-6 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>

            {(project.sourceZip || (project.extraFiles && project.extraFiles.length > 0)) && onOpenProjectFolder && (
              <button
                type="button"
                onClick={onOpenProjectFolder}
                title={t.exam.openProjectFolder}
                aria-label={t.exam.openProjectFolder}
                className="inline-flex h-6 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
            )}

            <button
              type="button"
              onClick={onResnapOffice}
              title={t.exam.resnapOffice}
              aria-label={t.exam.resnapOffice}
              className="inline-flex h-6 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
            >
              <Columns2 className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={() => setPendingAction('reset')}
              disabled={isOfficeBusy || grading}
              title={t.exam.resetFile}
              aria-label={t.exam.resetFile}
              className="inline-flex h-6 w-7 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          </div>

          {/* Summary Ghost Toggle */}
          <button
            type="button"
            onClick={() => setSummaryOpen((v) => !v)}
            aria-pressed={summaryOpen}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors ${
              summaryOpen
                ? 'bg-blue-500/12 text-[#2563eb] dark:text-[#60a5fa]'
                : 'text-[var(--text-secondary)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span className="hidden sm:inline">{t.exam.summaryBtn}</span>
          </button>

          <span className="mx-0.5 h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

          {/* Zone 2: Primary Grade & Submit actions */}
          {project.gradingMode !== 'guided' && examMode === 'training' && (
            <button
              type="button"
              onClick={onGradeProject}
              disabled={grading}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[11.5px] font-medium transition-colors disabled:opacity-60 ${
                isFullExam
                  ? 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'
                  : 'cta-cobalt'
              }`}
            >
              {grading && <Loader2 className="h-3 w-3 animate-spin" />}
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

          {(isFullExam || examMode === 'testing' || project.gradingMode === 'guided') && (
            <button
              type="button"
              onClick={() => setPendingAction('finish')}
              disabled={grading}
              className="cta-cobalt inline-flex h-7 items-center gap-1.5 rounded-md px-3.5 text-[11.5px] font-medium disabled:opacity-60"
            >
              {grading && examMode === 'testing' && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>
                {project.gradingMode === 'guided'
                  ? t.exam.finishGuided
                  : lang === 'vi'
                    ? 'Nộp bài'
                    : 'Finish'}
              </span>
            </button>
          )}

          <span className="mx-0.5 h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

          {/* Zone 3: Window expand & exit */}
          <button
            type="button"
            onClick={onExpandFull}
            title={t.exam.expandFull}
            aria-label={t.exam.expandFull}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
          >
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={() => setPendingAction('exit')}
            title={t.exam.exitProject}
            aria-label={t.exam.exitProject}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-rose-500/12 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      </header>

      {/* Clean Underline Task Strip */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] px-4 transition-opacity ${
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

          {project.tasks.map((tk, idx) => {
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

        {projects.length > 1 && (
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
              disabled={currentProjectIdx === projects.length - 1 || isOfficeBusy || grading}
              onClick={() => onSwitchProject(currentProjectIdx + 1, 0)}
              className="inline-flex h-6 items-center gap-0.5 rounded-md px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-35 dark:hover:bg-white/[0.05]"
            >
              <span>{t.exam.nextProject}</span>
              <ChevronRight className="h-3 w-3" strokeWidth={1.7} />
            </button>
          </div>
        )}
      </div>

      {officeActivity &&
        officeActivity.kind !== 'grading' &&
        officeActivity.kind !== 'gradingFull' && (
          <div
            role="status"
            aria-live="polite"
            className="flex shrink-0 items-center border-b border-[var(--border-hairline)] bg-[#2563eb]/[0.06] px-5 py-1.5 text-xs font-medium text-[var(--text-primary)] dark:bg-[#60a5fa]/[0.10]"
          >
            <span>{formatOfficeActivity(officeActivity, t.exam)}</span>
          </div>
        )}

      {/* Main Dock Instruction Pane */}
      <div className="flex-1 overflow-y-auto px-5 py-3.5">
        {isOfficeBusy ? (
          <ExamDockSkeleton />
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
                  {lang === 'vi' ? project.scenarioVi : project.scenarioEn}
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

                  {(() => {
                    const taskCompat = getTaskVersionCompat(task, project.subject, version);
                    if (!taskCompat) return null;
                    return (
                      <div className="flex items-start gap-2 border-l-2 border-sky-500/80 pl-2.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" strokeWidth={1.7} />
                        <div>
                          <span className="mr-1.5 inline-block rounded bg-sky-500/12 px-1.5 py-0.5 font-medium text-sky-700 dark:text-sky-300">
                            {taskCompat.minVersion === '365' ? t.exam.compatBadge365 : t.exam.compatBadge2019}
                          </span>
                          <span>{lang === 'vi' ? taskCompat.noteVi : taskCompat.noteEn}</span>
                        </div>
                      </div>
                    );
                  })()}

                  {examMode === 'training' &&
                    project.subject === 'excel' &&
                    listSeparator === ';' &&
                    task.domainId === 'E_D4' && (
                      <div className="border-l-2 border-amber-500/80 pl-2.5 text-[11.5px] text-amber-700 dark:text-amber-400">
                        {t.exam.listSepWarn}
                      </div>
                    )}

                  {(examMode === 'training' || project.gradingMode === 'guided') && showHint && (
                    <div className="space-y-2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {(lang === 'vi' ? task.hintVi : task.hintEn) && (
                        <div>
                          <span className="font-medium text-[var(--text-primary)]">
                            {lang === 'vi' ? 'Gợi ý: ' : 'Hint: '}
                          </span>
                          <span>
                            {adaptFormulaHintSeparator(
                              (lang === 'vi' ? task.hintVi : task.hintEn).replace(/\s*->\s*/g, ' → '),
                              project.subject === 'excel' ? listSeparator : ','
                            )}
                          </span>
                          {project.subject === 'excel' && task.domainId === 'E_D4' && (
                            <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)]">
                              ({t.exam.listSepHint}: &quot;{listSeparator}&quot;)
                            </span>
                          )}
                        </div>
                      )}
                      {((lang === 'vi' ? task.stepsVi : task.stepsEn) ?? task.stepsVi)?.length ? (
                        <ol className="list-decimal space-y-0.5 border-t border-[var(--border-hairline)] pt-1.5 pl-4">
                          {((lang === 'vi' ? task.stepsVi : task.stepsEn) ?? task.stepsVi ?? []).map((st, sIdx) => (
                            <li key={sIdx}>
                              {project.subject === 'excel'
                                ? adaptFormulaHintSeparator(st, listSeparator)
                                : st}
                            </li>
                          ))}
                        </ol>
                      ) : null}
                      {(lang === 'vi' ? task.verifyVi : task.verifyEn || task.verifyVi) && (
                        <div className="text-emerald-700 dark:text-emerald-400">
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

                  {(examMode === 'training' || project.gradingMode === 'guided') && showVisual && (
                <VisualSolutionCard
                  projectId={project.id}
                  taskId={task.id}
                  subject={project.subject}
                  listSeparator={listSeparator}
                  fallbackVerify={lang === 'vi' ? task.verifyVi : task.verifyEn || task.verifyVi}
                  fallbackRibbon={task.ribbonPath}
                  compact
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

      {/* Bottom Action Footer */}
      <footer
        className={`flex h-10 shrink-0 items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--surface-card)] px-4 transition-opacity ${
          isOfficeBusy ? 'pointer-events-none opacity-55' : ''
        }`}
      >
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

              {(examMode === 'training' || project.gradingMode === 'guided') && (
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

                  {project.gradingMode !== 'guided' && (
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

                  {project.subject === 'excel' && task.targetSheet && (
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

                  {project.gradingMode !== 'guided' && (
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

          {statusMsg && statusMsg !== t.exam.splitSuccessNote && (
            <span className="hidden truncate text-[11px] text-[var(--text-muted)] xl:inline">
              - {statusMsg}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
            title={t.exam.switchLangHint}
            aria-label={t.exam.switchLangHint}
            className="inline-flex h-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2 font-mono text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            {lang === 'vi' ? 'VI' : 'EN'}
          </button>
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
              } else if (activeTab < project.tasks.length - 1) {
                onSelectTab(activeTab + 1);
              } else if (currentProjectIdx < projects.length - 1) {
                onSwitchProject(currentProjectIdx + 1, 0);
              }
            }}
            disabled={
              typeof activeTab === 'number' &&
              activeTab === project.tasks.length - 1 &&
              currentProjectIdx === projects.length - 1
            }
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)] disabled:opacity-40"
          >
            <span>
              {typeof activeTab === 'number' &&
              activeTab === project.tasks.length - 1 &&
              currentProjectIdx < projects.length - 1
                ? t.exam.nextProject
                : t.exam.nextTask}
            </span>
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.65} />
          </button>
        </div>
      </footer>

      {/* Certiport Exam Summary Drawer Overlay */}
      {summaryOpen && (
        <div className="absolute inset-0 z-40 flex flex-col bg-[var(--surface-canvas)]/98 p-4 backdrop-blur-xs">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {t.exam.summaryTitle}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">{t.exam.summarySubtitle}</div>
            </div>
            <button
              type="button"
              onClick={() => setSummaryOpen(false)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          </div>

          <div className="mt-3 grid flex-1 grid-cols-1 gap-2.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-5">
            {projects.map((pr, pIdx) => (
              <div key={pr.id} className="surface-card rounded-xl p-2.5">
                <div className="mb-2 text-[11.5px] font-semibold text-[var(--text-primary)]">
                  P{pIdx + 1}: {cleanProjectTitle(lang === 'vi' ? pr.titleVi : pr.titleEn)}
                </div>
                <div className="divide-y divide-[var(--border-hairline)]">
                  {pr.tasks.map((tk, tIdx) => {
                    const res =
                      taskResults[tk.id] ?? projectReports[pr.id]?.tasks.find((r) => r.taskId === tk.id);
                    const stateCls = getTaskStateClass(
                      res?.passed,
                      completedTasks[tk.id],
                      flaggedTasks[tk.id]
                    );
                    return (
                      <button
                        key={tk.id}
                        type="button"
                        onClick={() => {
                          setSummaryOpen(false);
                          if (pIdx === currentProjectIdx) {
                            onSelectTab(tIdx);
                          } else {
                            onSwitchProject(pIdx, tIdx);
                          }
                        }}
                        className="flex w-full items-center gap-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                      >
                        <span
                          className={`inline-flex w-6 shrink-0 items-center justify-center rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
                            stateCls || 'bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          T{tIdx + 1}
                        </span>
                        <span className="truncate font-medium">
                          {lang === 'vi' ? tk.titleVi : tk.titleEn}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Confirmation Overlay for Reset / Finish / Exit */}
      {confirmConfig && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dock-confirm-title"
          className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4 backdrop-blur-[1px] dark:bg-black/55"
        >
          <div className="surface-card w-full max-w-[440px] rounded-xl p-4 shadow-xl">
            <div
              id="dock-confirm-title"
              className="text-[13.5px] font-semibold text-[var(--text-primary)]"
            >
              {confirmConfig.title}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              {confirmConfig.desc}
            </p>
            <div className="mt-3.5 flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {'meta' in confirmConfig ? confirmConfig.meta : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="inline-flex h-7 items-center rounded-lg px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                >
                  {t.exam.cancelAction}
                </button>
                <button
                  type="button"
                  onClick={confirmConfig.onConfirm}
                  className={`inline-flex h-7 items-center rounded-lg px-3 text-xs font-medium transition-colors ${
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
                    className="inline-flex h-7 items-center rounded-lg bg-[#2563eb] px-3 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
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
