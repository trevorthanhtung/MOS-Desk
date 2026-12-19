import { useEffect, useState } from 'react';
import { ArrowLeft, Check, X } from './AppIcons';
import { useTranslation } from '../locales';
import { EXAM_PROJECTS } from '../data/exams';
import type {
  DomainScoreBreakdown,
  FullExamGradeReport,
  MosSubject,
  MosVersion,
  ProjectGradeReport,
} from '../lib/tauri';
import { OfficeAppLogo } from './SubjectBadge';

interface CertiportScoreReportProps {
  subject: MosSubject;
  version: MosVersion;
  candidateName: string;
  fullReport?: FullExamGradeReport | null;
  singleReport?: ProjectGradeReport | null;
  projectDurationsSec?: Record<string, number>;
  fullPage?: boolean;
  defaultOnlyFailed?: boolean;
  backLabel?: string;
  notice?: string;
  onClose?: () => void;
  onRetake?: () => void;
  onDelete?: () => void;
  onPracticeFailed?: (failedProjectIds: string[]) => void;
}

const SUBJECT_DISPLAY: Record<MosSubject, string> = {
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
};

function cleanProjectTitle(raw: string): string {
  return raw.replace(/^Project\s*\d+\s*:\s*/i, '').trim();
}

function stripResultPrefix(raw: string): string {
  return raw.replace(/^(Chưa đạt|Đạt|Failed|Passed)\s*:\s*/i, '').trim();
}

function formatElapsedSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function CertiportScoreReport({
  subject,
  version,
  candidateName,
  fullReport,
  singleReport,
  projectDurationsSec,
  fullPage = false,
  defaultOnlyFailed = false,
  backLabel,
  notice,
  onClose,
  onRetake,
  onDelete,
  onPracticeFailed,
}: CertiportScoreReportProps) {
  const { lang, t } = useTranslation();
  const [selectedProjIdx, setSelectedProjIdx] = useState(0);
  const [onlyFailed, setOnlyFailed] = useState(defaultOnlyFailed);

  useEffect(() => {
    setSelectedProjIdx(0);
    setOnlyFailed(defaultOnlyFailed);
  }, [fullReport?.gradedAt, singleReport?.gradedAt, defaultOnlyFailed]);

  const isFull = Boolean(fullReport);
  const score = fullReport ? fullReport.score : singleReport?.score ?? 0;
  const passed = fullReport ? fullReport.passed : singleReport?.passed ?? false;
  const passedTasks = fullReport ? fullReport.passedTasks : singleReport?.passedTasks ?? 0;
  const totalTasks = fullReport ? fullReport.totalTasks : singleReport?.totalTasks ?? 0;
  const domains: DomainScoreBreakdown[] = fullReport
    ? fullReport.domains
    : singleReport?.domains ?? [];
  const projectReports: ProjectGradeReport[] = fullReport
    ? fullReport.projects
    : singleReport
      ? [singleReport]
      : [];

  const scorePct = Math.min(100, Math.round(score / 10));
  const projectPct = totalTasks > 0 ? Math.round((passedTasks / totalTasks) * 100) : 0;

  // Compact single-project inline card (embedded inside active Project workspace, NOT fullPage)
  if (!isFull && !fullPage && singleReport) {
    const meta = EXAM_PROJECTS.find((p) => p.id === singleReport.projectId);
    const failedCount = singleReport.tasks.filter((tk) => !tk.passed).length;
    const shownTasks = singleReport.tasks
      .map((res, idx) => ({ res, idx }))
      .filter(({ res }) => !onlyFailed || !res.passed);

    return (
      <section className="surface-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              {lang === 'vi' ? 'Kết quả chấm Project' : 'Project Results'}
            </span>
            {failedCount > 0 && (
              <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-black/[0.035] p-0.5 text-[11px] dark:bg-white/[0.04]">
                <button
                  type="button"
                  onClick={() => setOnlyFailed(false)}
                  className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                    !onlyFailed
                      ? 'surface-raised-active text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lang === 'vi' ? 'Tất cả' : 'All'}
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyFailed(true)}
                  className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                    onlyFailed
                      ? 'surface-raised-active text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lang === 'vi' ? `Chưa đạt (${failedCount})` : `Failed (${failedCount})`}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs font-medium tabular-nums">
            <span className="text-[var(--text-secondary)]">
              {passedTasks}/{totalTasks} {lang === 'vi' ? 'đúng' : 'passed'}
            </span>
            <span className="text-[var(--border-strong)]">-</span>
            <span
              className={
                passed
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {projectPct}%
            </span>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-hairline)]">
          {shownTasks.length === 0 ? (
            <div className="px-5 py-6 text-center text-xs text-emerald-700 dark:text-emerald-400">
              {lang === 'vi'
                ? 'Không có câu sai nào trong Project này.'
                : 'No failed tasks in this project.'}
            </div>
          ) : (
            shownTasks.map(({ res }) => {
              const taskMeta = meta?.tasks.find((tk) => tk.id === res.taskId);
              const taskTitle = taskMeta
                ? lang === 'vi'
                  ? taskMeta.titleVi
                  : taskMeta.titleEn
                : res.taskId;
              const instruction = taskMeta
                ? lang === 'vi'
                  ? taskMeta.instructionVi
                  : taskMeta.instructionEn
                : '';
              const rawDetail = stripResultPrefix(lang === 'vi' ? res.detailVi : res.detailEn);
              const detail = (rawDetail || taskMeta?.ribbonPath || '').replace(/\s*->\s*/g, ' → ');

              return (
                <div key={res.taskId} className="flex items-start gap-3 px-5 py-3 text-xs">
                  {res.passed ? (
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      strokeWidth={2.2}
                    />
                  ) : (
                    <X
                      className="mt-0.5 h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400"
                      strokeWidth={2.2}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[var(--text-primary)]">{taskTitle}</div>
                    {instruction && (
                      <div className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                        {instruction}
                      </div>
                    )}
                    {!res.passed && detail && (
                      <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">{detail}</div>
                    )}
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium ${
                      res.passed
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {res.passed
                      ? lang === 'vi'
                        ? 'Đạt'
                        : 'Passed'
                      : lang === 'vi'
                        ? 'Chưa đạt'
                        : 'Failed'}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </section>
    );
  }

  const activePr = projectReports[selectedProjIdx] ?? projectReports[0];
  const activeMeta = activePr ? EXAM_PROJECTS.find((p) => p.id === activePr.projectId) : null;
  const activeProjTitle = activeMeta
    ? cleanProjectTitle(lang === 'vi' ? activeMeta.titleVi : activeMeta.titleEn)
    : activePr?.projectId ?? '';
  const failedProjectIds = projectReports
    .filter((pr) => pr.tasks.some((tk) => !tk.passed))
    .map((pr) => pr.projectId);
  const totalElapsedSec = projectReports.reduce(
    (sum, pr) => sum + (projectDurationsSec?.[pr.projectId] ?? 0),
    0
  );
  const activeProjElapsed = activePr ? projectDurationsSec?.[activePr.projectId] ?? 0 : 0;
  const showCandidateName =
    Boolean(candidateName?.trim()) &&
    candidateName.trim() !== 'Thí sinh' &&
    candidateName.trim() !== 'Candidate';

  const renderTaskBreakdownPanel = () => {
    if (!activePr) return null;
    const hasFailedTasks = activePr.tasks.some((tk) => !tk.passed);
    const filteredTasks = activePr.tasks
      .map((res, idx) => ({ res, idx }))
      .filter(({ res }) => !onlyFailed || !res.passed);

    return (
      <div className="flex flex-col bg-[var(--surface-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {activeProjTitle}
            </h2>
            <p className="mt-0.5 text-xs tabular-nums text-[var(--text-muted)]">
              {activeProjElapsed > 0 ? `${formatElapsedSec(activeProjElapsed)} - ` : ''}
              {activePr.passedTasks}/{activePr.totalTasks} {lang === 'vi' ? 'đúng' : 'passed'}
            </p>
          </div>

          {hasFailedTasks && (
            <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-black/[0.035] p-0.5 text-[11.5px] dark:bg-white/[0.04]">
              <button
                type="button"
                onClick={() => setOnlyFailed(false)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  !onlyFailed
                    ? 'surface-raised-active text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {lang === 'vi' ? 'Tất cả' : 'All'}
              </button>
              <button
                type="button"
                onClick={() => setOnlyFailed(true)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  onlyFailed
                    ? 'surface-raised-active text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {lang === 'vi' ? 'Chưa đạt' : 'Failed'}
              </button>
            </div>
          )}
        </div>

        <div className="divide-y divide-[var(--border-hairline)]">
          {filteredTasks.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-emerald-700 dark:text-emerald-400">
              {lang === 'vi'
                ? 'Project này không có câu sai nào.'
                : 'No failed tasks in this project.'}
            </div>
          ) : (
            filteredTasks.map(({ res }) => {
              const taskMeta = activeMeta?.tasks.find((tk) => tk.id === res.taskId);
              const taskTitle = taskMeta
                ? lang === 'vi'
                  ? taskMeta.titleVi
                  : taskMeta.titleEn
                : res.taskId;
              const instruction = taskMeta
                ? lang === 'vi'
                  ? taskMeta.instructionVi
                  : taskMeta.instructionEn
                : '';
              const rawDetail = stripResultPrefix(lang === 'vi' ? res.detailVi : res.detailEn);
              const detail = (rawDetail || taskMeta?.ribbonPath || '').replace(/\s*->\s*/g, ' → ');

              return (
                <div key={res.taskId} className="flex items-start gap-3 px-5 py-3.5 text-xs">
                  {res.passed ? (
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      strokeWidth={2.2}
                    />
                  ) : (
                    <X
                      className="mt-0.5 h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400"
                      strokeWidth={2.2}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {taskTitle}
                    </div>
                    {instruction && (
                      <div className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                        {instruction}
                      </div>
                    )}
                    {!res.passed && detail && (
                      <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">{detail}</div>
                    )}
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium ${
                      res.passed
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {res.passed
                      ? lang === 'vi'
                        ? 'Đạt'
                        : 'Passed'
                      : lang === 'vi'
                        ? 'Chưa đạt'
                        : 'Failed'}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Clean Page Header */}
      {(onClose || onRetake || onDelete || isFull || fullPage) && (
        <header className="space-y-2.5">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>
                {backLabel ?? (lang === 'vi' ? 'Quay lại Phòng thi thử' : 'Back to Practice Exams')}
              </span>
            </button>
          )}

          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="h-6 w-[3px] shrink-0 rounded-full bg-[#3b82f6]" />
                <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
                  {isFull
                    ? lang === 'vi'
                      ? 'Kết quả bài thi'
                      : 'Exam Score Report'
                    : lang === 'vi'
                      ? 'Kết quả luyện Project'
                      : 'Project Practice Result'}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2 pl-3.5 text-[13px] text-[var(--text-secondary)]">
                <OfficeAppLogo subject={subject} className="h-4 w-4" />
                <span>
                  MOS {SUBJECT_DISPLAY[subject]} {version}
                </span>
                {showCandidateName && (
                  <>
                    <span className="text-[var(--border-strong)]">-</span>
                    <span>{candidateName.trim()}</span>
                  </>
                )}
                {totalElapsedSec > 0 && (
                  <>
                    <span className="text-[var(--border-strong)]">-</span>
                    <span className="tabular-nums text-[var(--text-muted)]">
                      {formatElapsedSec(totalElapsedSec)}
                    </span>
                  </>
                )}
              </div>
            </div>

            {(onRetake || onDelete || (onPracticeFailed && failedProjectIds.length > 0)) && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {onDelete && (
                  <button
                    type="button"
                    onClick={onDelete}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {lang === 'vi' ? 'Xóa lượt này' : 'Delete record'}
                  </button>
                )}
                {onPracticeFailed && failedProjectIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPracticeFailed(failedProjectIds)}
                    className={
                      !onRetake
                        ? 'inline-flex h-8 items-center rounded-lg bg-[#2563eb] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]'
                        : 'inline-flex h-8 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]'
                    }
                  >
                    {t.exam.practiceFailedBtn}
                  </button>
                )}
                {onRetake && (
                  <button
                    type="button"
                    onClick={onRetake}
                    className="inline-flex h-8 items-center rounded-lg bg-[#2563eb] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
                  >
                    {lang === 'vi' ? 'Làm lại bài này' : 'Retake exam'}
                  </button>
                )}
              </div>
            )}
          </div>
        </header>
      )}

      {notice && (
        <p className="border-l-2 border-[var(--border-strong)] pl-3 text-xs leading-relaxed text-[var(--text-muted)]">
          {notice}
        </p>
      )}

      {/* Score Overview + Objective Domains Card */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <div
          className={
            domains.length > 0
              ? 'grid grid-cols-1 divide-y divide-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-y-0'
              : 'flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6'
          }
        >
          {/* Left 5 cols: Score Hero */}
          <div
            className={
              domains.length > 0
                ? 'relative flex flex-col justify-between overflow-hidden p-5 sm:p-6 lg:col-span-5'
                : 'relative space-y-2 overflow-hidden'
            }
          >
            {domains.length > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-4 -top-4 -rotate-[10deg] select-none opacity-[0.08] dark:opacity-[0.11]"
              >
                <OfficeAppLogo subject={subject} className="h-24 w-24" />
              </div>
            )}

            <div className="relative z-10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {isFull
                    ? lang === 'vi'
                      ? 'Điểm tổng'
                      : 'Total score'
                    : lang === 'vi'
                      ? 'Tỷ lệ hoàn thành'
                      : 'Completion rate'}
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                    passed
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {passed ? (lang === 'vi' ? 'Đạt' : 'Passed') : lang === 'vi' ? 'Chưa đạt' : 'Not passed'}
                </span>
              </div>

              <div className="mt-2.5 flex items-baseline gap-1.5">
                {isFull ? (
                  <>
                    <span className="text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
                      {score}
                    </span>
                    <span className="text-sm tabular-nums text-[var(--text-muted)]">/ 1000</span>
                  </>
                ) : (
                  <span className="text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
                    {projectPct}%
                  </span>
                )}
              </div>

              <p className="mt-2.5 text-xs tabular-nums text-[var(--text-muted)]">
                {passedTasks}/{totalTasks} {lang === 'vi' ? 'câu đúng' : 'passed'} -{' '}
                {lang === 'vi'
                  ? `Ngưỡng đạt ${isFull ? '700' : '70%'}`
                  : `Pass threshold ${isFull ? '700' : '70%'}`}
              </p>
            </div>

            <div className={`relative z-10 ${domains.length > 0 ? 'mt-5' : 'w-full sm:mt-0 sm:w-56'}`}>
              <div
                className="relative h-2 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]"
                title={
                  isFull
                    ? lang === 'vi'
                      ? 'Ngưỡng đạt: 700 / 1000'
                      : 'Passing score: 700 / 1000'
                    : lang === 'vi'
                      ? 'Ngưỡng đạt Project: 70%'
                      : 'Passing threshold: 70%'
                }
              >
                <div
                  className={`h-full rounded-full transition-all ${
                    passed ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-[#2563eb]'
                  }`}
                  style={{ width: `${isFull ? scorePct : projectPct}%` }}
                />
                <div
                  className="absolute top-0 h-full w-[1.5px] bg-[var(--text-primary)]/45"
                  style={{ left: '70%' }}
                />
              </div>
            </div>
          </div>

          {/* Right 7 cols: Objective Domain Breakdown */}
          {domains.length > 0 && (
            <div className="p-5 sm:p-6 lg:col-span-7">
              <div className="mb-3.5 text-xs font-medium text-[var(--text-muted)]">
                {lang === 'vi' ? 'Theo nhóm kỹ năng' : 'Objective domains'}
              </div>
              <div className="space-y-3">
                {domains.map((dom) => (
                  <div
                    key={dom.domainId}
                    className="grid grid-cols-[minmax(0,1fr)_120px_44px] items-center gap-3.5 text-xs sm:grid-cols-[minmax(0,1fr)_150px_44px]"
                  >
                    <span className="truncate text-[13px] text-[var(--text-secondary)]">
                      {lang === 'vi' ? dom.nameVi : dom.nameEn}
                    </span>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      {dom.percent > 0 && (
                        <div
                          className={`h-full rounded-full ${
                            dom.percent >= 70
                              ? 'bg-emerald-600 dark:bg-emerald-500'
                              : 'bg-[#2563eb] dark:bg-[#3b82f6]'
                          }`}
                          style={{ width: `${dom.percent}%` }}
                        />
                      )}
                    </div>
                    <span className="text-right font-medium tabular-nums text-[var(--text-primary)]">
                      {dom.passedTasks}/{dom.totalTasks}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Bottom Project & Task Breakdown: Master-Detail when multi-project */}
      {activePr && (
        <section className="surface-card overflow-hidden rounded-2xl">
          {projectReports.length > 1 ? (
            <div className="grid divide-y divide-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              {/* Left 4 cols: Project Index */}
              <div className="divide-y divide-[var(--border-hairline)] bg-[var(--surface-subtle)]/45 lg:col-span-4">
                {projectReports.map((pr, idx) => {
                  const active = idx === selectedProjIdx;
                  const meta = EXAM_PROJECTS.find((p) => p.id === pr.projectId);
                  const title = meta
                    ? cleanProjectTitle(lang === 'vi' ? meta.titleVi : meta.titleEn)
                    : pr.projectId;
                  const allPassed = pr.totalTasks > 0 && pr.passedTasks === pr.totalTasks;
                  return (
                    <button
                      key={pr.projectId}
                      type="button"
                      onClick={() => setSelectedProjIdx(idx)}
                      className={`relative flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 ${
                        active
                          ? 'bg-[var(--surface-card)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-black/[0.03] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.035]'
                      }`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[#3b82f6]"
                        />
                      )}
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="w-5 shrink-0 text-xs tabular-nums text-[var(--text-muted)]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate text-[13px] font-medium">{title}</span>
                      </span>
                      <span
                        className={`shrink-0 text-xs font-medium tabular-nums ${
                          allPassed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {pr.passedTasks}/{pr.totalTasks}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Right 8 cols: Task Details */}
              <div className="lg:col-span-8">{renderTaskBreakdownPanel()}</div>
            </div>
          ) : (
            renderTaskBreakdownPanel()
          )}
        </section>
      )}
    </div>
  );
}
