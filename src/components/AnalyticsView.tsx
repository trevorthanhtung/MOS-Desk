import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowLeft } from './AppIcons';
import { useTranslation } from '../locales';
import {
  computeSubjectDomainBreakdown,
  computeSubjectScorePrediction,
} from '../lib/examAnalytics';
import { isFullExamScoreEntry, type UserProgressState } from '../lib/storage';
import type { MosSubject, MosVersion } from '../lib/tauri';
import { OfficeAppLogo } from './SubjectBadge';

interface AnalyticsViewProps {
  version: MosVersion;
  subjectFilter: MosSubject | 'all';
  progress: UserProgressState;
  onSelectSubject: (subject: MosSubject | 'all') => void;
  onPracticeDomain: (subject: MosSubject, domainId: string) => void;
  onOpenMistakes: () => void;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function probabilityToneClass(prob: number, hasData: boolean): string {
  if (!hasData) return 'text-[var(--text-primary)]';
  if (prob >= 70) return 'text-emerald-600 dark:text-emerald-400';
  if (prob >= 40) return 'text-amber-600 dark:text-amber-400';
  return 'text-[var(--text-primary)]';
}

export function AnalyticsView({
  version: _version,
  subjectFilter,
  progress,
  onSelectSubject,
  onPracticeDomain,
  onOpenMistakes,
}: AnalyticsViewProps) {
  const { lang, t } = useTranslation();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = useId();

  useEffect(() => {
    setHoverIdx(null);
  }, [subjectFilter]);

  const subjectNames: Record<MosSubject, string> = {
    word: t.common.word,
    excel: t.common.excel,
    powerpoint: t.common.powerpoint,
  };

  const allPredictions = useMemo(
    () => ({
      word: computeSubjectScorePrediction(progress, 'word'),
      excel: computeSubjectScorePrediction(progress, 'excel'),
      powerpoint: computeSubjectScorePrediction(progress, 'powerpoint'),
    }),
    [progress]
  );

  const fullExamScores = useMemo(() => {
    if (subjectFilter === 'all') return [];
    return progress.scoreHistory.filter(
      (s) => s.subject === subjectFilter && isFullExamScoreEntry(s)
    );
  }, [progress.scoreHistory, subjectFilter]);

  const trendEntries = useMemo(
    () => fullExamScores.slice(0, 16).reverse(),
    [fullExamScores]
  );

  const domainItems = useMemo(() => {
    if (subjectFilter === 'all') return [];
    return computeSubjectDomainBreakdown(progress, subjectFilter);
  }, [progress, subjectFilter]);

  const allScores = progress.scoreHistory;

  // Overview state when no subject is selected yet on TopBar
  if (subjectFilter === 'all') {
    const subjects: MosSubject[] = ['word', 'excel', 'powerpoint'];

    return (
      <div className="mx-auto w-full max-w-[1380px] space-y-5 px-4 pt-3 pb-10 sm:px-7">
        <div className="flex items-center gap-3">
          <span className="h-6 w-1 rounded-full bg-[#2563eb]" />
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
            {t.analytics.title}
          </h1>
        </div>

        {/* 3 Standalone Subject Cards (no nested card wrapper) */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {subjects.map((sub) => {
            const pred = allPredictions[sub];
            const pct = Math.min(100, Math.round((pred.projectedScore / 1000) * 100));
            const probTone = probabilityToneClass(pred.passProbability, pred.hasData);

            return (
              <button
                key={sub}
                type="button"
                onClick={() => onSelectSubject(sub)}
                className="surface-card group flex min-h-[196px] flex-col justify-between rounded-2xl p-5 text-left transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <OfficeAppLogo subject={sub} className="h-6 w-6 shrink-0" />
                    <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                      {subjectNames[sub]}
                    </span>
                  </div>
                  <span className="text-[12px] font-medium text-[#2563eb] opacity-0 transition-opacity group-hover:opacity-100">
                    {lang === 'vi' ? 'Chi tiết' : 'Details'}
                  </span>
                </div>

                {pred.hasData ? (
                  <div className="mt-5 space-y-4">
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[28px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
                          {pred.projectedScore}
                          <span className="ml-1 text-[12px] font-medium text-[var(--text-muted)]">
                            / 1000
                          </span>
                        </span>
                        <span className={`text-[12px] font-semibold tabular-nums ${probTone}`}>
                          {t.dashboard.passProbShort} {pred.passProbability}%
                        </span>
                      </div>

                      <div className="relative mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                        {pct > 0 && (
                          <div
                            className={`h-full rounded-full ${
                              pred.projectedScore >= 700 ? 'bg-emerald-500' : 'bg-[#2563eb]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        )}
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-[70%] w-px bg-[var(--text-muted)] opacity-45"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-[12px] tabular-nums text-[var(--text-muted)]">
                      <span>
                        {pred.fullExamCount} {lang === 'vi' ? 'đề đầy đủ' : 'full exams'}
                      </span>
                      <span>
                        {pred.domainsCovered}/{pred.domainsTotal}{' '}
                        {lang === 'vi' ? 'kỹ năng' : 'skills'}
                      </span>
                      <span>
                        {pred.unresolvedMisses} {lang === 'vi' ? 'câu sai' : 'misses'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-6 flex flex-1 flex-col justify-between">
                    <p className="text-[13px] text-[var(--text-muted)]">
                      {t.dashboard.notTestedYet}
                    </p>
                    <div className="border-t border-[var(--border-hairline)] pt-3 text-[12px] font-medium text-[var(--text-secondary)] group-hover:text-[#2563eb]">
                      {lang === 'vi' ? 'Xem phân tích' : 'Open analytics'}
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Full Graded Score History across subjects */}
        {allScores.length > 0 && (
          <section className="surface-card rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                {t.dashboard.recentScores}{' '}
                <span className="ml-1 text-[12px] font-medium tabular-nums text-[var(--text-muted)]">
                  ({allScores.length})
                </span>
              </h2>
              <span className="text-[12px] text-[var(--text-muted)]">
                {lang === 'vi' ? 'Bấm để xem phân tích môn' : 'Click to inspect subject'}
              </span>
            </div>

            <div className="max-h-[320px] divide-y divide-[var(--border-hairline)] overflow-y-auto pr-1">
              {allScores.map((entry) => {
                const isFull = isFullExamScoreEntry(entry);
                const pass = isFull
                  ? entry.passed || entry.score >= 700
                  : entry.totalTasks > 0 && entry.passedTasks / entry.totalTasks >= 0.7;
                const pct =
                  entry.totalTasks > 0
                    ? Math.round((entry.passedTasks / entry.totalTasks) * 100)
                    : 0;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onSelectSubject(entry.subject)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors first:pt-1 last:pb-1 hover:bg-[var(--surface-subtle)]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <OfficeAppLogo subject={entry.subject} className="h-5 w-5 shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {entry.projectTitle}
                        </div>
                        <div className="mt-0.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                          {!isFull && <span>{t.dashboard.singleProjectLabel} - </span>}
                          {entry.passedTasks}/{entry.totalTasks}{' '}
                          {lang === 'vi' ? 'câu đúng' : 'correct'} -{' '}
                          {formatShortDate(entry.gradedAt)}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <span
                        className={`text-[14px] font-semibold ${
                          pass
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {isFull ? entry.score : `${pct}%`}
                      </span>
                      {isFull && (
                        <span className="ml-1 text-[11.5px] text-[var(--text-muted)]">/ 1000</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  // Detailed Single-Subject Analytics View
  const activeSubject: MosSubject = subjectFilter;
  const pred = allPredictions[activeSubject];

  // Proportional chart geometry inside 5-col card
  const W = 420;
  const H = 216;
  const padL = 34;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const innerPad = trendEntries.length <= 3 ? plotW * 0.14 : 8;
  const spanW = Math.max(1, plotW - innerPad * 2);

  const points = trendEntries.map((entry, idx) => {
    const x =
      trendEntries.length <= 1
        ? padL + plotW / 2
        : padL + innerPad + (idx / (trendEntries.length - 1)) * spanW;
    const clamped = Math.max(0, Math.min(1000, entry.score));
    const y = padT + plotH * (1 - clamped / 1000);
    return { x, y, entry };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const hovered = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const hasExams = fullExamScores.length > 0;
  const subjectLabel = subjectNames[activeSubject];

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-5 px-4 pt-3 pb-10 sm:px-7">
      {/* Clean Header with explicit Back action */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => onSelectSubject('all')}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{lang === 'vi' ? 'Quay lại Phân tích' : 'Back to Analytics'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-3">
          <span className="h-6 w-1 rounded-full bg-[#2563eb]" />
          <OfficeAppLogo subject={activeSubject} className="h-5 w-5 shrink-0" />
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
            {t.analytics.title} - {subjectLabel}
          </h1>
        </div>
      </div>

      {/* Unified 4-Column Stat Strip */}
      <div className="surface-card grid grid-cols-2 divide-x divide-y divide-[var(--border-hairline)] overflow-hidden rounded-2xl sm:grid-cols-4 sm:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-[12px] font-medium text-[var(--text-muted)]">
            {t.analytics.projectedScore}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[26px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
              {pred.hasData ? pred.projectedScore : '--'}
            </span>
            {pred.hasData && (
              <span className="text-[13px] font-medium tabular-nums text-[var(--text-muted)]">
                /1000
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
            {pred.hasData
              ? `${t.analytics.scoreRangeLabel} ${pred.rangeLow} - ${pred.rangeHigh}`
              : t.dashboard.notTestedYet}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-[12px] font-medium text-[var(--text-muted)]">
            {t.analytics.passProbability}
          </div>
          <div
            className={`mt-1.5 text-[26px] font-bold leading-none tracking-[-0.02em] tabular-nums ${probabilityToneClass(
              pred.passProbability,
              pred.hasData
            )}`}
          >
            {pred.hasData ? `${pred.passProbability}%` : '--'}
          </div>
          <div className="mt-1.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
            {pred.domainsCovered}/{pred.domainsTotal} {t.analytics.domainsCoveredSuffix}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-[12px] font-medium text-[var(--text-muted)]">
            {t.analytics.avgScore}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[26px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
              {hasExams ? pred.avgFullScore : '--'}
            </span>
            {hasExams && (
              <span className="text-[13px] font-medium tabular-nums text-[var(--text-muted)]">
                /1000
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
            {pred.fullExamCount} {lang === 'vi' ? 'đề đầy đủ' : 'full exams'}
          </div>
        </div>

        {pred.unresolvedMisses > 0 ? (
          <button
            type="button"
            onClick={onOpenMistakes}
            className="group flex flex-col justify-between px-5 py-4 text-left transition-colors hover:bg-[var(--surface-subtle)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                {t.analytics.mistakesCount}
              </span>
              <span className="text-[12px] font-semibold text-[#2563eb] group-hover:underline">
                {lang === 'vi' ? 'Ôn lại' : 'Review'}
              </span>
            </div>
            <div className="mt-1.5 text-[26px] font-bold leading-none tracking-[-0.02em] tabular-nums text-rose-600 dark:text-rose-400">
              {pred.unresolvedMisses}
            </div>
            <div className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
              {subjectLabel}
            </div>
          </button>
        ) : (
          <div className="px-5 py-4">
            <div className="text-[12px] font-medium text-[var(--text-muted)]">
              {t.analytics.mistakesCount}
            </div>
            <div className="mt-1.5 text-[26px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[var(--text-primary)]">
              0
            </div>
            <div className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
              {subjectLabel}
            </div>
          </div>
        )}
      </div>

      {/* Main Balanced 2-Column Analytical Grid */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        {/* Left: Subject Score Trend Chart */}
        <section className="surface-card flex flex-col rounded-2xl p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
              {t.dashboard.scoreTrendTitle}
            </h2>
            <span className="text-[12px] font-medium tabular-nums text-[var(--text-muted)]">
              {hovered
                ? `${hovered.entry.score}/1000 - ${formatShortDate(hovered.entry.gradedAt)}`
                : t.dashboard.passLineLabel}
            </span>
          </div>

          {trendEntries.length === 0 ? (
            <div className="flex h-[216px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] px-4 text-center">
              <p className="text-[13px] font-medium text-[var(--text-secondary)]">
                {t.analytics.scoreTrendEmptyFull}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                {t.analytics.noHistoryHint}
              </p>
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-[216px] w-full overflow-visible select-none"
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 250, 500, 700, 1000].map((val) => {
                const gy = padT + plotH * (1 - val / 1000);
                const isPass = val === 700;
                return (
                  <g key={val}>
                    <line
                      x1={padL}
                      y1={gy}
                      x2={W - padR}
                      y2={gy}
                      stroke={isPass ? '#2563eb' : 'var(--border-hairline)'}
                      strokeWidth={isPass ? 1.15 : 1}
                      strokeDasharray={isPass ? '4 4' : undefined}
                      opacity={isPass ? 0.55 : 0.7}
                    />
                    <text
                      x={padL - 7}
                      y={gy + 3.5}
                      textAnchor="end"
                      fontSize="10"
                      fontWeight={isPass ? 600 : 500}
                      fill={isPass ? '#2563eb' : 'var(--text-muted)'}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {points.length > 1 && <path d={areaPath} fill={`url(#${gradId})`} />}
              {points.length > 1 && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {points.map((p, idx) => {
                const pass = p.entry.score >= 700;
                const isHovered = hoverIdx === idx;
                return (
                  <g
                    key={p.entry.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverIdx(idx)}
                  >
                    {isHovered && (
                      <line
                        x1={p.x}
                        y1={padT}
                        x2={p.x}
                        y2={padT + plotH}
                        stroke="var(--border-strong)"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                      />
                    )}
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isHovered ? 5 : 3.5}
                      fill={pass ? '#10b981' : '#e11d48'}
                      stroke="var(--surface-card)"
                      strokeWidth="1.75"
                    />
                    <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
                  </g>
                );
              })}

              {points.length === 1 ? (
                <text
                  x={points[0].x}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="var(--text-muted)"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatShortDate(points[0].entry.gradedAt)}
                </text>
              ) : (
                <>
                  <text
                    x={points[0].x}
                    y={H - 6}
                    textAnchor="middle"
                    fontSize="10.5"
                    fill="var(--text-muted)"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatShortDate(points[0].entry.gradedAt)}
                  </text>
                  <text
                    x={points[points.length - 1].x}
                    y={H - 6}
                    textAnchor="middle"
                    fontSize="10.5"
                    fill="var(--text-muted)"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatShortDate(points[points.length - 1].entry.gradedAt)}
                  </text>
                </>
              )}
            </svg>
          )}

          <p className="mt-3 border-t border-[var(--border-hairline)] pt-2.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            {t.analytics.predictionFormulaHint}
          </p>
        </section>

        {/* Right: 5 Official Skill Areas for Selected Subject */}
        <section className="surface-card rounded-2xl p-5 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
              {lang === 'vi' ? 'Theo nhóm kỹ năng' : 'By skill area'}
            </h2>
            <span className="text-[12px] text-[var(--text-muted)]">
              {subjectLabel} - {lang === 'vi' ? 'Yếu nhất trước' : 'Lowest first'}
            </span>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {domainItems.map((dom) => {
              const label = lang === 'vi' ? dom.nameVi : dom.nameEn;
              const barColor = dom.percent >= 70 ? 'bg-emerald-500' : 'bg-[#2563eb]';

              return (
                <div
                  key={`${dom.subject}-${dom.domainId}`}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <OfficeAppLogo subject={dom.subject} className="h-4 w-4 shrink-0" />
                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                      {label}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--border-hairline)] sm:w-28">
                      {dom.hasAttempts && dom.percent > 0 && (
                        <div
                          className={`h-full rounded-full ${barColor} transition-all duration-300`}
                          style={{ width: `${Math.min(100, dom.percent)}%` }}
                        />
                      )}
                    </div>

                    <span className="w-16 text-right text-[12px] font-medium tabular-nums text-[var(--text-muted)]">
                      {dom.hasAttempts
                        ? `${dom.passed}/${dom.total}`
                        : t.analytics.untestedDomain}
                    </span>

                    <button
                      type="button"
                      onClick={() => onPracticeDomain(dom.subject, dom.domainId)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
                    >
                      {t.dashboard.practiceDomainBtn}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
