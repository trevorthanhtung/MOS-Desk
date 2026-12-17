import { useState } from 'react';
import { ArrowLeft } from './AppIcons';
import { useTranslation } from '../locales';
import { EXAM_PROJECTS } from '../data/exams';
import type {
  DomainScoreBreakdown,
  FullExamGradeReport,
  MosSubject,
  MosVersion,
  ProjectGradeReport,
} from '../lib/tauri';
import { SubjectBadge } from './SubjectBadge';

interface CertiportScoreReportProps {
  subject: MosSubject;
  version: MosVersion;
  candidateName: string;
  fullReport?: FullExamGradeReport | null;
  singleReport?: ProjectGradeReport | null;
  fullPage?: boolean;
  defaultOnlyFailed?: boolean;
  backLabel?: string;
  notice?: string;
  onClose?: () => void;
  onRetake?: () => void;
  onDelete?: () => void;
}

function cleanProjectTitle(raw: string): string {
  return raw.replace(/^Project\s*\d+\s*:\s*/i, '').trim();
}

function stripResultPrefix(raw: string): string {
  return raw.replace(/^(Chưa đạt|Đạt|Failed|Passed)\s*:\s*/i, '').trim();
}

export function CertiportScoreReport({
  subject,
  version,
  candidateName,
  fullReport,
  singleReport,
  fullPage = false,
  defaultOnlyFailed = false,
  backLabel,
  notice,
  onClose,
  onRetake,
  onDelete,
}: CertiportScoreReportProps) {
  const { lang, t } = useTranslation();
  const [selectedProjIdx, setSelectedProjIdx] = useState(0);
  const [onlyFailed, setOnlyFailed] = useState(defaultOnlyFailed);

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

  // Compact single-project inline card (only when embedded inside active Project workspace, NOT fullPage)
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
              <button
                type="button"
                onClick={() => setOnlyFailed((v) => !v)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  onlyFailed
                    ? 'border-[var(--border-strong)] bg-[var(--surface-raised)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]'
                }`}
              >
                {onlyFailed
                  ? lang === 'vi'
                    ? `Chưa đạt (${failedCount})`
                    : `Failed (${failedCount})`
                  : lang === 'vi'
                    ? `Lọc câu chưa đạt (${failedCount})`
                    : `Filter failed (${failedCount})`}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
            <span className="text-[var(--text-secondary)]">
              {passedTasks}/{totalTasks} {lang === 'vi' ? 'đúng' : 'passed'}
            </span>
            <span className="text-[var(--border-strong)]">-</span>
            <span
              className={`font-semibold ${
                passed
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {score}/1000
            </span>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-hairline)] px-5">
          {shownTasks.length === 0 ? (
            <div className="py-5 text-center text-xs text-emerald-700 dark:text-emerald-400">
              {lang === 'vi'
                ? 'Không có câu sai nào trong Project này.'
                : 'No failed tasks in this project.'}
            </div>
          ) : (
            shownTasks.map(({ res, idx }) => {
              const taskMeta = meta?.tasks.find((tk) => tk.id === res.taskId);
              const rawDetail = stripResultPrefix(lang === 'vi' ? res.detailVi : res.detailEn);
              const detail = (rawDetail || taskMeta?.ribbonPath || '').replace(/\s*->\s*/g, ' → ');
              return (
                <div key={res.taskId} className="flex items-start gap-3 py-2.5 text-xs">
                  <span className="mt-0.5 inline-flex w-8 shrink-0 items-center gap-1.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        res.passed ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-rose-500/85'
                      }`}
                    />
                    T{idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[var(--text-primary)]">
                      {taskMeta
                        ? lang === 'vi'
                          ? taskMeta.titleVi
                          : taskMeta.titleEn
                        : res.taskId}
                    </div>
                    {detail && (
                      <div className="mt-0.5 leading-relaxed text-[var(--text-muted)]">{detail}</div>
                    )}
                  </div>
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

  return (
    <div className="space-y-4">
      {/* Page Header — matches Dashboard / ExamCenter clean hierarchy */}
      {(onClose || onRetake || onDelete || isFull || fullPage) && (
        <header className="space-y-2">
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

          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 space-y-1">
              <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {lang === 'vi' ? 'Kết quả bài thi' : 'Exam Score Report'}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                <SubjectBadge subject={subject} />
                <span>MOS {version}</span>
                <span>-</span>
                <span>{candidateName || t.dashboard.defaultPartnerName}</span>
              </div>
            </div>

            {(onRetake || onDelete) && (
              <div className="flex shrink-0 items-center gap-2">
                {onDelete && (
                  <button
                    type="button"
                    onClick={onDelete}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {lang === 'vi' ? 'Xóa lượt này' : 'Delete record'}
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

      {/* Balanced Score + Domain Summary Card (no 900px empty bar, no uneven 3-vs-2 grid hole) */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <div
          className={
            domains.length > 0
              ? 'grid grid-cols-1 md:grid-cols-12'
              : 'flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center'
          }
        >
          {/* Score Block */}
          <div
            className={
              domains.length > 0
                ? 'flex flex-col justify-between border-b border-[var(--border-hairline)] p-5 md:col-span-4 md:border-r md:border-b-0'
                : 'space-y-1'
            }
          >
            <div>
              <div className="text-xs font-medium text-[var(--text-muted)]">
                {lang === 'vi' ? 'Điểm tổng' : 'Total score'}
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-[32px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
                  {score}
                </span>
                <span className="text-sm tabular-nums text-[var(--text-muted)]">/ 1000</span>
              </div>
              <div className="mt-2 text-xs text-[var(--text-muted)]">
                <span className="tabular-nums">
                  {passedTasks}/{totalTasks} {lang === 'vi' ? 'câu đúng' : 'passed'}
                </span>
                <span> - </span>
                <span
                  className={`font-medium ${
                    passed
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {passed
                    ? lang === 'vi'
                      ? 'Đạt'
                      : 'Passed'
                    : lang === 'vi'
                      ? 'Chưa đạt (cần 700)'
                      : 'Not passed (700 min)'}
                </span>
              </div>
            </div>

            <div className={domains.length > 0 ? 'mt-4' : 'mt-2 w-full sm:mt-0 sm:w-52'}>
              <div
                className="relative h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]"
                title={lang === 'vi' ? 'Ngưỡng đạt: 700 / 1000' : 'Passing score: 700 / 1000'}
              >
                <div
                  className={`h-full rounded-full transition-all ${
                    passed ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-[#2563eb]/70'
                  }`}
                  style={{ width: `${scorePct}%` }}
                />
                <div
                  className="absolute top-0 h-full w-[1.5px] bg-[var(--text-primary)]/40"
                  style={{ left: '70%' }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-[var(--text-muted)]">
                <span>0</span>
                <span>700</span>
                <span>1000</span>
              </div>
            </div>
          </div>

          {/* Balanced Objective Domain Breakdown */}
          {domains.length > 0 && (
            <div className="p-5 md:col-span-8">
              <div className="mb-3 text-xs font-medium text-[var(--text-muted)]">
                {lang === 'vi' ? 'Theo nhóm kỹ năng' : 'Objective domains'}
              </div>
              <div className="space-y-2.5">
                {domains.map((dom) => (
                  <div key={dom.domainId} className="grid grid-cols-[minmax(0,1fr)_88px_54px] items-center gap-3 text-xs">
                    <span className="truncate text-[var(--text-secondary)]">
                      {lang === 'vi' ? dom.nameVi : dom.nameEn}
                    </span>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      {dom.percent > 0 && (
                        <div
                          className="h-full rounded-full bg-[#2563eb] dark:bg-[#3b82f6]"
                          style={{ width: `${dom.percent}%` }}
                        />
                      )}
                    </div>
                    <span className="text-right font-mono tabular-nums text-[var(--text-primary)]">
                      {dom.passedTasks}/{dom.totalTasks}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Per-Project Tabbed Details */}
      {activePr && (
        <section className="surface-card overflow-hidden rounded-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5">
            <div className="flex items-center gap-5 overflow-x-auto">
              {projectReports.map((pr, idx) => {
                const active = idx === selectedProjIdx;
                return (
                  <button
                    key={pr.projectId}
                    type="button"
                    onClick={() => setSelectedProjIdx(idx)}
                    className={`relative shrink-0 py-3 text-xs font-medium transition-colors ${
                      active
                        ? 'font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>Project {idx + 1}</span>
                    <span className="ml-1.5 font-mono text-[11px] tabular-nums opacity-75">
                      {pr.passedTasks}/{pr.totalTasks}
                    </span>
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

            {activePr.tasks.some((tk) => !tk.passed) && (
              <div className="flex items-center gap-1 rounded-lg bg-black/[0.04] p-0.5 text-[11px] dark:bg-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setOnlyFailed(false)}
                  className={`rounded-md px-2 py-1 font-medium transition-colors ${
                    !onlyFailed
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lang === 'vi' ? 'Tất cả' : 'All'}
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyFailed(true)}
                  className={`rounded-md px-2 py-1 font-medium transition-colors ${
                    onlyFailed
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lang === 'vi' ? 'Chưa đạt' : 'Failed'}
                </button>
              </div>
            )}
          </div>

          <div className="px-5 py-4">
            <div className="mb-3 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">{activeProjTitle}</span>
              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                {activePr.passedTasks}/{activePr.totalTasks} {lang === 'vi' ? 'đúng' : 'passed'}
              </span>
            </div>

            <div className="divide-y divide-[var(--border-hairline)]">
              {activePr.tasks
                .map((res, idx) => ({ res, idx }))
                .filter(({ res }) => !onlyFailed || !res.passed)
                .map(({ res, idx }) => {
                  const taskMeta = activeMeta?.tasks.find((tk) => tk.id === res.taskId);
                  const rawDetail = stripResultPrefix(lang === 'vi' ? res.detailVi : res.detailEn);
                  const detail = (rawDetail || taskMeta?.ribbonPath || '').replace(/\s*->\s*/g, ' → ');
                  return (
                    <div key={res.taskId} className="flex items-start gap-3 py-2.5 text-xs">
                      <span
                        className={`mt-0.5 w-6 shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                          res.passed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600/85 dark:text-rose-400'
                        }`}
                      >
                        T{idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[var(--text-primary)]">
                          {taskMeta
                            ? lang === 'vi'
                              ? taskMeta.titleVi
                              : taskMeta.titleEn
                            : res.taskId}
                        </div>
                        {!res.passed && detail && (
                          <div className="mt-0.5 leading-relaxed text-[var(--text-muted)]">
                            {detail}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              {onlyFailed && activePr.tasks.every((tk) => tk.passed) && (
                <div className="py-4 text-center text-xs text-emerald-700 dark:text-emerald-400">
                  {lang === 'vi'
                    ? 'Project này không có câu sai nào.'
                    : 'No failed tasks in this project.'}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
