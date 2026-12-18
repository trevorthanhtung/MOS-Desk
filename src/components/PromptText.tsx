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
