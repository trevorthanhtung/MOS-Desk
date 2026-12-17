import { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
} from './AppIcons';
import { useTranslation } from '../locales';
import {
  getTaskExpectedSpec,
  openLocalFile,
  type ExpectedCheckSpec,
  type MosSubject,
  type TaskExpectedSpec,
} from '../lib/tauri';
import { adaptFormulaHintSeparator } from './PromptText';

interface VisualSolutionCardProps {
  projectId: string;
  taskId: string;
  subject: MosSubject;
  listSeparator: string;
  fallbackVerify?: string;
  fallbackRibbon?: string;
  compact?: boolean;
}

const SPEC_CACHE = new Map<string, TaskExpectedSpec | null>();

function formatCheckTypeLabel(raw: string): string {
  return raw
    .replace(/^(word|ppt|excel)_/i, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatLegendPos(pos: string | null, lang: 'vi' | 'en'): string {
  if (!pos) return '';
  const map: Record<string, [string, string]> = {
    t: ['Chú giải: Trên', 'Legend: Top'],
    b: ['Chú giải: Dưới', 'Legend: Bottom'],
    r: ['Chú giải: Phải', 'Legend: Right'],
    l: ['Chú giải: Trái', 'Legend: Left'],
  };
  const pair = map[pos.toLowerCase()];
  return pair ? (lang === 'vi' ? pair[0] : pair[1]) : `Legend: ${pos}`;
}

export function VisualSolutionCard({
  projectId,
  taskId,
  subject,
  listSeparator,
  fallbackVerify,
  fallbackRibbon,
  compact = false,
}: VisualSolutionCardProps) {
  const { lang, t } = useTranslation();
  const cacheKey = `${projectId}::${taskId}`;
  const [spec, setSpec] = useState<TaskExpectedSpec | null>(() => SPEC_CACHE.get(cacheKey) ?? null);
  const [loading, setLoading] = useState(!SPEC_CACHE.has(cacheKey));

  useEffect(() => {
    if (SPEC_CACHE.has(cacheKey)) {
      setSpec(SPEC_CACHE.get(cacheKey) ?? null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getTaskExpectedSpec(projectId, taskId)
      .then((res) => {
        SPEC_CACHE.set(cacheKey, res);
        if (!cancelled) {
          setSpec(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, projectId, taskId]);

  const checks: ExpectedCheckSpec[] = spec?.checks ?? [];
  const primarySheet = checks.find((c) => c.sheet)?.sheet ?? null;
  const primaryCell = checks.find((c) => c.cell)?.cell ?? null;
  const primaryRange = checks.find((c) => c.range)?.range ?? null;
  const primarySlide = checks.find((c) => c.slide != null)?.slide ?? null;
  const primaryTable = checks.find((c) => c.rows != null || c.cols != null) ?? null;
  const primaryFormula = checks.find((c) => c.formulaTokens.length > 0)?.formulaTokens ?? [];
  const primaryColor = checks.find((c) => c.colorFamily)?.colorFamily ?? null;
  const primaryLegend = checks.find((c) => c.legendPos)?.legendPos ?? null;
  const primaryChart = checks.find((c) => c.chartType)?.chartType ?? null;
  const primaryName = checks.find((c) => c.name)?.name ?? null;
  const allBadges = Array.from(new Set(checks.flatMap((c) => c.extraBadges))).slice(0, 4);

  const rawFormula =
    primaryFormula.length > 0
      ? primaryFormula[0].startsWith('=')
        ? primaryFormula[0]
        : `=${primaryFormula.join(' / ')}`
      : null;
  const adaptedFormula = rawFormula
    ? adaptFormulaHintSeparator(rawFormula, subject === 'excel' ? listSeparator : ',')
    : null;
  const expectedTokensLine =
    !adaptedFormula && checks[0]?.expectedTokens.length > 0
      ? checks[0].expectedTokens.slice(0, 3).join(' - ')
      : null;
  const codeLine = adaptedFormula ?? expectedTokensLine;

  const metaParts: string[] = [];
  if (primarySheet) metaParts.push(primarySheet);
  if (primaryCell || primaryRange) metaParts.push(primaryCell || primaryRange || '');
  if (primarySlide != null) metaParts.push(`Slide ${primarySlide}`);
  if (primaryTable) metaParts.push(`${primaryTable.rows ?? '?'}x${primaryTable.cols ?? '?'}`);
  if (primaryName) metaParts.push(primaryName);
  if (primaryChart) metaParts.push(primaryChart);
  if (primaryLegend) metaParts.push(formatLegendPos(primaryLegend, lang));
  if (primaryColor) metaParts.push(primaryColor);
  for (const badge of allBadges) {
    if (badge && !metaParts.includes(badge)) metaParts.push(badge);
  }
  if (metaParts.length === 0 && checks.length > 0) {
    const fallbackType = formatCheckTypeLabel(checks[0].checkType);
    if (fallbackType) metaParts.push(fallbackType);
  }
  const metaSummary = Array.from(new Set(metaParts.filter(Boolean))).join(' - ');

  return (
    <div
      className={`border-l-2 border-emerald-500/80 pl-3.5 text-xs ${
        compact ? 'space-y-1.5' : 'space-y-2'
      }`}
    >
      {/* Compact top line: Label + inline metadata (left) & optional Open Solution link (right) */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-semibold text-[var(--text-primary)]">
            {lang === 'vi' ? 'Đáp án' : 'Answer'}
          </span>
          {metaSummary && (
            <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
              {metaSummary}
            </span>
          )}
        </div>

        {spec?.solutionFilePath && (
          <button
            type="button"
            onClick={() => void openLocalFile(spec.solutionFilePath!)}
            className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[#2563eb] hover:underline dark:text-[#60a5fa]"
          >
            <ExternalLink className="h-3 w-3" strokeWidth={1.7} />
            <span>{t.exam.openSolutionFile}</span>
          </button>
        )}
      </div>

      {/* Optional compact selectable formula / expected value */}
      {!loading && codeLine && (
        <div>
          <code className="inline-block max-w-full truncate rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11.5px] text-[var(--text-primary)] select-text">
            {codeLine}
          </code>
        </div>
      )}

      {/* Direct criteria checklist */}
      {checks.length > 0 ? (
        <ul className="space-y-1">
          {checks.map((ch, idx) => (
            <li
              key={`${ch.checkType}-${idx}`}
              className="flex items-start gap-2 text-[12.5px] leading-snug text-[var(--text-secondary)]"
            >
              <Check
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                strokeWidth={2.2}
              />
              <span>{ch.desc || formatCheckTypeLabel(ch.checkType)}</span>
            </li>
          ))}
        </ul>
      ) : !loading && (fallbackVerify || fallbackRibbon) ? (
        <div className="space-y-1 text-[12px] text-[var(--text-secondary)]">
          {fallbackVerify && <div>{fallbackVerify}</div>}
          {fallbackRibbon && (
            <div className="font-mono text-[11px] text-[var(--text-muted)]">{fallbackRibbon}</div>
          )}
        </div>
      ) : !loading ? (
        <div className="text-[12px] text-[var(--text-muted)]">{t.exam.noVisualSpec}</div>
      ) : null}
    </div>
  );
}
