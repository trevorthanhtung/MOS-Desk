import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from './AppIcons';
import { useTranslation } from '../locales';

interface DatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD
  onChange: (isoDate: string) => void;
  placeholder?: string;
}

const MONTHS_VI = [
  'Tháng 1',
  'Tháng 2',
  'Tháng 3',
  'Tháng 4',
  'Tháng 5',
  'Tháng 6',
  'Tháng 7',
  'Tháng 8',
  'Tháng 9',
  'Tháng 10',
  'Tháng 11',
  'Tháng 12',
];

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAYS_EN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIso(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function formatDisplay(iso: string): string {
  const dt = parseIso(iso);
  if (!dt) return '';
  const d = String(dt.getDate()).padStart(2, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}/${dt.getFullYear()}`;
}

export function DatePicker({ id, value, onChange, placeholder }: DatePickerProps) {
  const { lang } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);

  const selectedDate = useMemo(() => parseIso(value), [value]);
  const todayStr = useMemo(() => toIso(new Date()), []);

  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() => {
    const base = selectedDate ?? new Date();
    return { year: base.getFullYear(), month: base.getMonth() };
  });

  // Keep view synchronized when opening
  useEffect(() => {
    if (open) {
      const base = selectedDate ?? new Date();
      setViewMonth({ year: base.getFullYear(), month: base.getMonth() });
    }
  }, [open, selectedDate]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewMonth.year, viewMonth.month, 1);
    // Monday-first offset: Sun(0) -> 6, Mon(1) -> 0, ...
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(viewMonth.year, viewMonth.month, 1 - startOffset);

    const cells: { iso: string; day: number; inMonth: boolean }[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      cells.push({
        iso: toIso(d),
        day: d.getDate(),
        inMonth: d.getMonth() === viewMonth.month,
      });
    }
    return cells;
  }, [viewMonth]);

  const shiftMonth = (delta: number) => {
    setViewMonth((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const selectOffsetDays = (daysFromToday: number) => {
    const dt = new Date();
    dt.setDate(dt.getDate() + daysFromToday);
    onChange(toIso(dt));
    setOpen(false);
  };

  const monthLabel =
    lang === 'vi'
      ? `${MONTHS_VI[viewMonth.month]}, ${viewMonth.year}`
      : `${MONTHS_EN[viewMonth.month]} ${viewMonth.year}`;

  const weekdays = lang === 'vi' ? WEEKDAYS_VI : WEEKDAYS_EN;
  const formatted = formatDisplay(value);

  return (
    <div ref={rootRef} className="relative">
      <button
        id={id}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-xl border bg-[var(--surface-canvas)] px-3.5 text-left text-sm transition-colors duration-150 ${
          open
            ? 'border-[var(--accent-bright)] ring-2 ring-blue-500/20'
            : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
        }`}
      >
        <span
          className={`font-mono text-[13.5px] tabular-nums ${
            formatted ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
          }`}
        >
          {formatted || placeholder || 'DD/MM/YYYY'}
        </span>
        <Calendar className="h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.6} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={monthLabel}
          className="absolute right-0 left-0 z-50 mt-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-3.5 shadow-[0_16px_40px_rgba(0,0,0,0.28)] sm:left-auto sm:w-[296px] dark:shadow-[0_18px_44px_rgba(0,0,0,0.55)]"
        >
          {/* Calendar Header */}
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              {monthLabel}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label={lang === 'vi' ? 'Tháng trước' : 'Previous month'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label={lang === 'vi' ? 'Tháng sau' : 'Next month'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Weekday Row */}
          <div className="grid grid-cols-7 gap-1 pb-1.5 text-center">
            {weekdays.map((wd) => (
              <div
                key={wd}
                className="py-1 font-mono text-[11px] font-medium text-[var(--text-muted)]"
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell) => {
              const isSelected = cell.iso === value;
              const isToday = cell.iso === todayStr;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  aria-pressed={isSelected}
                  className={`flex h-8 w-full items-center justify-center rounded-lg font-mono text-xs tabular-nums transition-colors duration-100 ${
                    isSelected
                      ? 'bg-[#2563eb] font-semibold text-white shadow-[0_2px_10px_rgba(37,99,235,0.45)]'
                      : isToday
                      ? 'border border-[#3b82f6]/60 bg-[#2563eb]/10 font-semibold text-[#2563eb] dark:text-[#60a5fa]'
                      : cell.inMonth
                      ? 'text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.06]'
                      : 'text-[var(--text-muted)] opacity-40 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Quick Exam Presets Footer */}
          <div className="mt-3 flex items-center justify-between gap-1.5 border-t border-[var(--border-hairline)] pt-2.5">
            <div className="flex items-center gap-1">
              {[7, 14, 30].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => selectOffsetDays(days)}
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  +{days}d
                </button>
              ))}
            </div>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="rounded-md px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
              >
                {lang === 'vi' ? 'Xóa' : 'Clear'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
