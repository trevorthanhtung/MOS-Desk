import { useState } from 'react';
import { Check, Copy } from './AppIcons';
import { useTranslation } from '../locales';

interface PromptTextProps {
  text: string;
  /** Enables 1-click copy pills for quoted exact values (Training Mode only) */
  copyable: boolean;
}

interface TextSegment {
  kind: 'text' | 'quote';
  value: string;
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

export function PromptText({ text, copyable }: PromptTextProps) {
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

  if (!copyable) {
    return <>{text}</>;
  }

  const segments = parsePromptSegments(text);
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <span key={idx}>{seg.value}</span>;
        }
        const pillKey = `plain:${idx}`;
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
            className={`mx-0.5 inline-flex cursor-pointer select-none items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline font-mono text-[0.9em] font-medium transition-colors ${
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
      })}
    </>
  );
}

/**
 * Adapts Excel formula hint examples (including nested formulas like
 * `=IFERROR(VLOOKUP(A2, Table1, 2, FALSE), "N/A")`) to the user's
 * Windows Regional List Separator ("," vs ";").
 */
export function adaptFormulaHintSeparator(hint: string, listSeparator: string): string {
  if (listSeparator !== ';') return hint;
  const startRe = /=[A-Z][A-Z0-9_.]*\(/gi;
  let result = '';
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = startRe.exec(hint)) !== null) {
    if (match.index < cursor) continue;
    result += hint.slice(cursor, match.index);
    const fnHeadEnd = match.index + match[0].length;
    let i = fnHeadEnd;
    let depth = 1;
    let inQuotes = false;
    let converted = match[0];

    while (i < hint.length && depth > 0) {
      const ch = hint[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
        converted += ch;
      } else if (!inQuotes && ch === '(') {
        depth += 1;
        converted += ch;
      } else if (!inQuotes && ch === ')') {
        depth -= 1;
        converted += ch;
      } else if (!inQuotes && ch === ',') {
        converted += ';';
      } else {
        converted += ch;
      }
      i += 1;
    }

    result += converted;
    cursor = i;
    startRe.lastIndex = cursor;
  }

  if (cursor < hint.length) {
    result += hint.slice(cursor);
  }
  return result;
}
