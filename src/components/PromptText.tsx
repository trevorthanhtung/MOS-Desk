import { useState } from 'react';
import { Check, Copy } from './AppIcons';
import { useTranslation } from '../locales';

interface PromptTextProps {
  text: string;
  /** Enables 1-click copy pills for quoted exact values (Training Mode only) */
  copyable: boolean;
  /** Stable task key enabling click-to-strike per clause */
  taskKey?: string;
  struckClauses?: Record<string, boolean>;
  onToggleStrike?: (clauseKey: string) => void;
}

interface TextSegment {
  kind: 'text' | 'quote';
  value: string;
}

const ABBREV_SUFFIXES = ['vd.', 'mr.', 'mrs.', 'ms.', 'dr.', 'e.g.', 'i.e.', 'vs.', 'fig.', 'tp.'];

/**
 * Splits a multi-part exam prompt into individual sentences/clauses without
 * breaking inside quoted strings, parenthetical hints, numbers, or abbreviations.
 */
function splitPromptClauses(input: string): string[] {
  const clauses: string[] = [];
  let start = 0;
  let inDoubleQuote = false;
  let inSmartQuote = false;
  let parenDepth = 0;

  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const prev = i > 0 ? input[i - 1] : '';

    if (ch === '\u201C' && !inDoubleQuote) {
      inSmartQuote = true;
    } else if (ch === '\u201D' && inSmartQuote) {
      inSmartQuote = false;
    } else if (ch === '"' && !inSmartQuote) {
      if (!inDoubleQuote) {
        if (!/\d/.test(prev)) {
          inDoubleQuote = true;
        }
      } else {
        inDoubleQuote = false;
      }
    } else if (!inDoubleQuote && !inSmartQuote) {
      if (ch === '(') {
        parenDepth += 1;
      } else if (ch === ')' && parenDepth > 0) {
        parenDepth -= 1;
      } else if (parenDepth === 0) {
        if (ch === '\n') {
          const piece = input.slice(start, i + 1);
          if (piece.trim().length > 0) clauses.push(piece);
          start = i + 1;
        } else if ((ch === ';' || ch === '.') && i + 1 < input.length && /\s/.test(input[i + 1])) {
          let isAbbrev = false;
          if (ch === '.') {
            if (/\d/.test(prev)) {
              isAbbrev = true;
            } else {
              const prefix = input.slice(Math.max(start, i - 6), i + 1).toLowerCase();
              if (ABBREV_SUFFIXES.some((ab) => prefix.endsWith(ab))) {
                isAbbrev = true;
              }
            }
          }
          if (!isAbbrev) {
            let end = i + 1;
            while (end < input.length && input[end] === ' ') {
              end += 1;
            }
            const piece = input.slice(start, end);
            if (piece.trim().length > 0 && input.slice(end).trim().length > 0) {
              clauses.push(piece);
              start = end;
              i = end;
              continue;
            }
          }
        }
      }
    }
    i += 1;
  }

  const tail = input.slice(start);
  if (tail.length > 0 || clauses.length === 0) {
    clauses.push(tail);
  }
  return clauses;
}

/**
 * Splits an exam prompt into plain text and quoted exact values (e.g. "OrdersTable", "Q4-Final").
 * Ignores inch measurements like 0.5" by requiring opening quotes not preceded by a digit.
 */
function parsePromptSegments(input: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const regex = /(?<!\d)"([^"\n]{1,80})"|\u201C([^\u201D\n]{1,80})\u201D/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', value: input.slice(lastIndex, match.index) });
    }
    const quoted = match[1] ?? match[2] ?? '';
    segments.push({ kind: 'quote', value: quoted });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    segments.push({ kind: 'text', value: input.slice(lastIndex) });
  }
  return segments;
}

export function PromptText({
  text,
  copyable,
  taskKey,
  struckClauses,
  onToggleStrike,
}: PromptTextProps) {
  const { t } = useTranslation();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (val: string, key: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(val).catch(() => {});
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1400);
  };

  const renderSegments = (raw: string, prefix: string) => {
    if (!copyable) {
      return raw;
    }
    const segments = parsePromptSegments(raw);
    return segments.map((seg, idx) => {
      if (seg.kind === 'text') {
        return <span key={idx}>{seg.value}</span>;
      }
      const pillKey = `${prefix}:${idx}`;
      const isCopied = copiedKey === pillKey;
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleCopy(seg.value, pillKey);
          }}
          title={isCopied ? t.exam.copiedPill : t.exam.copyPillHint}
          className={`mx-0.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline font-mono text-[0.9em] font-medium transition-colors ${
            isCopied
              ? 'border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : 'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[#3b82f6] hover:text-[#2563eb] dark:hover:text-[#60a5fa]'
          }`}
        >
          <span>{seg.value}</span>
          {isCopied ? (
            <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={2.2} />
          ) : (
            <Copy className="h-2.5 w-2.5 shrink-0 opacity-55" strokeWidth={1.75} />
          )}
        </button>
      );
    });
  };

  if (taskKey && onToggleStrike) {
    const clauses = splitPromptClauses(text);
    return (
      <>
        {clauses.map((clause, cIdx) => {
          const cKey = `${taskKey}:${cIdx}`;
          const struck = Boolean(struckClauses?.[cKey]);
          return (
            <span
              key={cKey}
              role="button"
              tabIndex={0}
              aria-pressed={struck}
              title={t.exam.strikeClauseHint}
              onClick={() => onToggleStrike(cKey)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleStrike(cKey);
                }
              }}
              className={`cursor-pointer rounded-[4px] transition-opacity duration-150 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] ${
                struck ? 'line-through opacity-45 decoration-[var(--text-muted)]' : ''
              }`}
            >
              {renderSegments(clause, cKey)}
            </span>
          );
        })}
      </>
    );
  }

  return <>{renderSegments(text, 'plain')}</>;
}

/**
 * Adapts Excel formula hint examples to the user's Windows Regional List Separator ("," vs ";").
 */
export function adaptFormulaHintSeparator(hint: string, listSeparator: string): string {
  if (listSeparator !== ';') return hint;
  return hint.replace(/=[A-Z0-9_]+\([^)]*\)/gi, (formula) => {
    let inQuotes = false;
    let out = '';
    for (let i = 0; i < formula.length; i++) {
      const ch = formula[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
        out += ch;
      } else if (ch === ',' && !inQuotes) {
        out += ';';
      } else {
        out += ch;
      }
    }
    return out;
  });
}
