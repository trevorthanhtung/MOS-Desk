import { useEffect, useState } from 'react';
import { OfficeAppLogo } from './SubjectBadge';
import { useTranslation, type Language } from '../locales';
import type { MosSubject } from '../lib/tauri';

export interface ExamLanguageModalProps {
  title: string;
  subject: MosSubject;
  examMode: 'training' | 'testing';
  projectCount: number;
  taskCount: number;
  durationMinutes: number;
  defaultLang: Language;
  onConfirm: (selectedLang: Language) => void;
  onCancel: () => void;
}

export function ExamLanguageModal({
  title,
  subject,
  examMode,
  projectCount,
  taskCount,
  durationMinutes,
  defaultLang,
  onConfirm,
  onCancel,
}: ExamLanguageModalProps) {
  const { t } = useTranslation();
  const [selectedLang, setSelectedLang] = useState<Language>(defaultLang);

  useEffect(() => {
    setSelectedLang(defaultLang);
  }, [defaultLang]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm(selectedLang);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, onConfirm, selectedLang]);

  const isTesting = examMode === 'testing';
  const modeLabel = isTesting ? t.exam.modeTesting : t.exam.modeTraining;

  const options: { id: Language; label: string }[] = [
    { id: 'vi', label: t.exam.langViLabel },
    { id: 'en', label: t.exam.langEnLabel },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exam-lang-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4 backdrop-blur-[1px] dark:bg-black/60"
    >
      <div className="surface-card w-full max-w-[392px] rounded-2xl p-5 shadow-2xl">
        {/* Header */}
        <div className="min-w-0">
          <h3
            id="exam-lang-modal-title"
            className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
          >
            {t.exam.langModalTitle}
          </h3>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <OfficeAppLogo subject={subject} className="h-4 w-4 shrink-0" />
            <span className="truncate font-medium text-[var(--text-secondary)]">{title}</span>
          </div>
          <div className="mt-0.5 pl-6 text-[11.5px] tabular-nums text-[var(--text-muted)]">
            {modeLabel} - {projectCount} {projectCount > 1 ? 'Projects' : 'Project'} - {taskCount}{' '}
            {t.exam.tasksCount} - {durationMinutes} {t.exam.minutesUnit}
          </div>
        </div>

        {/* Clean 2-column language selector */}
        <div
          className="mt-5 grid grid-cols-2 gap-2.5"
          role="radiogroup"
          aria-labelledby="exam-lang-modal-title"
        >
          {options.map((opt) => {
            const active = selectedLang === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSelectedLang(opt.id)}
                className={`flex items-center justify-center rounded-xl border px-3.5 py-3 text-center transition-colors ${
                  active
                    ? 'border-slate-900/30 bg-[var(--surface-card)] font-semibold text-[var(--text-primary)] shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:border-white/30 dark:bg-white/[0.09]'
                    : 'border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="text-[13px]">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {isTesting && (
          <p className="mt-3 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            {t.exam.langModalNoteTesting}
          </p>
        )}

        {/* Footer actions */}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
          >
            {t.exam.cancelAction}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(selectedLang)}
            className="inline-flex h-8 items-center rounded-lg bg-[#2563eb] px-4 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
          >
            {isTesting ? t.exam.langModalConfirmTesting : t.exam.langModalConfirmTraining}
          </button>
        </div>
      </div>
    </div>
  );
}
