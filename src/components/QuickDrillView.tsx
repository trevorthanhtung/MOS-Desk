import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  XCircle,
} from './AppIcons';
import { useTranslation } from '../locales';
import {
  FLASHCARDS,
  FORMULA_CARDS,
  RIBBON_QUESTIONS,
  getFlashcardRibbonHint,
  getRibbonQuestionForVersion,
  matchesMosVersion,
} from '../data/drills';
import { RIBBON_CHALLENGES } from '../data/ribbon';
import {
  isCardDue,
  previewFsrsCard,
  reviewFsrsCard,
  type FsrsPreviewOption,
  type FsrsRatingChoice,
  type StoredFsrsCard,
} from '../lib/fsrs';
import type { MosSubject, MosVersion } from '../lib/tauri';
import { adaptFormulaHintSeparator } from './PromptText';
import { OfficeAppLogo, SubjectBadge } from './SubjectBadge';
import { RibbonSimulator } from './RibbonSimulator';

export type DrillSubTab = 'sim' | 'ribbon' | 'formula' | 'flashcard';

interface QuickDrillViewProps {
  version: MosVersion;
  subjectFilter: MosSubject | 'all';
  listSeparator?: string;
  masteredFlashcards: string[];
  fsrsCards: Record<string, StoredFsrsCard>;
  activeSubTab?: DrillSubTab;
  onChangeSubTab?: (tab: DrillSubTab) => void;
  onToggleMastered: (cardId: string) => void;
  onRateFsrsCard: (cardId: string, updated: StoredFsrsCard, markMastered: boolean) => void;
}

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

const SUBJECT_LABEL: Record<MosSubject, string> = {
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
};

function renderFlashcardRibbon(path: string) {
  const parts = path.split('->').map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) {
    return <span className="font-mono text-[12.5px] text-[var(--text-primary)]">{path}</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[12.5px]">
      {parts.map((part, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 && (
            <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
          )}
          <span
            className={
              i === parts.length - 1
                ? 'font-medium text-[#2563eb] dark:text-[#60a5fa]'
                : 'text-[var(--text-secondary)]'
            }
          >
            {part}
          </span>
        </span>
      ))}
    </div>
  );
}

export function QuickDrillView({
  version,
  subjectFilter,
  listSeparator = ',',
  masteredFlashcards,
  fsrsCards,
  activeSubTab: controlledSubTab,
  onChangeSubTab,
  onToggleMastered,
  onRateFsrsCard,
}: QuickDrillViewProps) {
  const { lang, t } = useTranslation();
  const [internalSubTab, setInternalSubTab] = useState<DrillSubTab>('sim');
  const activeSubTab = controlledSubTab ?? internalSubTab;
  const setActiveSubTab = (tab: DrillSubTab) => {
    setInternalSubTab(tab);
    onChangeSubTab?.(tab);
  };

  // Interactive Ribbon Simulator Challenge state
  const baseSimChallenges = useMemo(() => {
    const list = RIBBON_CHALLENGES.filter(
      (c) =>
        (subjectFilter === 'all' || c.subject === subjectFilter) &&
        matchesMosVersion(c.versions, version)
    );
    return list.length ? list : RIBBON_CHALLENGES;
  }, [subjectFilter, version]);
  const [simOrder, setSimOrder] = useState<string[] | null>(null);
  const simChallenges = useMemo(() => {
    if (!simOrder) return baseSimChallenges;
    const byId = new Map(baseSimChallenges.map((c) => [c.id, c]));
    const ordered = simOrder
      .map((id) => byId.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const orderedIds = new Set(ordered.map((c) => c.id));
    const remaining = baseSimChallenges.filter((c) => !orderedIds.has(c.id));
    return [...ordered, ...remaining];
  }, [baseSimChallenges, simOrder]);
  const [simIdx, setSimIdx] = useState(0);
  const [simSolvedIds, setSimSolvedIds] = useState<Record<string, boolean>>({});
  const [simReveal, setSimReveal] = useState(false);
  const [simFeedback, setSimFeedback] = useState<{
    tab: string;
    command: string;
    correct: boolean;
  } | null>(null);

  const simScore = Object.keys(simSolvedIds).length;
  const safeSimIdx = simIdx < simChallenges.length ? simIdx : 0;
  const currentSim = simChallenges[safeSimIdx];

  const handleSimClick = (tab: string, _group: string, command: string) => {
    if (!currentSim) return;
    const isCorrect = tab === currentSim.targetTab && command === currentSim.targetCommand;
    if (isCorrect && !simSolvedIds[currentSim.id]) {
      setSimSolvedIds((prev) => ({ ...prev, [currentSim.id]: true }));
    }
    setSimFeedback({ tab, command, correct: isCorrect });
  };

  const handleResetSim = () => {
    setSimOrder(null);
    setSimIdx(0);
    setSimSolvedIds({});
    setSimFeedback(null);
    setSimReveal(false);
  };

  const handleShuffleSim = () => {
    const ids = baseSimChallenges.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setSimOrder(ids);
    setSimIdx(0);
    setSimSolvedIds({});
    setSimFeedback(null);
    setSimReveal(false);
  };

  const goSimStep = (delta: number) => {
    const next = Math.max(0, Math.min(simChallenges.length - 1, safeSimIdx + delta));
    if (next === safeSimIdx) return;
    setSimFeedback(null);
    setSimReveal(false);
    setSimIdx(next);
  };

  // Ribbon Quiz state
  const ribbonList = useMemo(() => {
    const list = RIBBON_QUESTIONS.filter(
      (q) =>
        (subjectFilter === 'all' || q.subject === subjectFilter) &&
        matchesMosVersion(q.versions, version)
    );
    return list.length ? list : RIBBON_QUESTIONS;
  }, [subjectFilter, version]);
  const [qIndex, setQIndex] = useState(0);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [quizScore, setQuizScore] = useState(0);

  useEffect(() => {
    setSimIdx(0);
    setSimSolvedIds({});
    setSimFeedback(null);
    setSimReveal(false);
    setSimOrder(null);
    setQIndex(0);
    setSelectedOpt(null);
    setQuizScore(0);
  }, [subjectFilter, version]);

  const safeQIndex = qIndex < ribbonList.length ? qIndex : 0;
  const currentQ = ribbonList[safeQIndex];
  const resolvedQ = currentQ ? getRibbonQuestionForVersion(currentQ, version) : null;

  // Formula Lab state (Master-Detail)
  const [selectedFormulaIdx, setSelectedFormulaIdx] = useState(0);
  const [revealedFormulaIds, setRevealedFormulaIds] = useState<Record<string, boolean>>({});
  const formulas = useMemo(() => {
    return FORMULA_CARDS.filter((f) => matchesMosVersion(f.versions, version));
  }, [version]);
  const safeFormulaIdx = formulas.length ? selectedFormulaIdx % formulas.length : 0;
  const activeFormula = formulas[safeFormulaIdx];

  // Flashcard + FSRS Spaced Repetition state
  const [deckMode, setDeckMode] = useState<'due' | 'unmastered' | 'all'>('due');
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [fsrsPreviews, setFsrsPreviews] = useState<FsrsPreviewOption[]>([]);

  const versionFlashcards = useMemo(() => {
    return FLASHCARDS.filter((c) => matchesMosVersion(c.versions, version));
  }, [version]);

  const versionMasteredCount = useMemo(() => {
    const valid = new Set(versionFlashcards.map((c) => c.id));
    return masteredFlashcards.filter((id) => valid.has(id)).length;
  }, [versionFlashcards, masteredFlashcards]);

  const subjectFlashcards = useMemo(() => {
    return versionFlashcards.filter((c) => subjectFilter === 'all' || c.subject === subjectFilter);
  }, [versionFlashcards, subjectFilter]);

  const dueCount = useMemo(() => {
    const now = new Date();
    return subjectFlashcards.filter((c) => isCardDue(fsrsCards[c.id], now)).length;
  }, [subjectFlashcards, fsrsCards]);

  const deck = useMemo(() => {
    const now = new Date();
    const list = subjectFlashcards.filter((c) => {
      if (deckMode === 'due') return isCardDue(fsrsCards[c.id], now);
      if (deckMode === 'unmastered') return !masteredFlashcards.includes(c.id);
      return true;
    });
    // Sort due cards with overdue/previously missed cards first
    if (deckMode === 'due') {
      return [...list].sort((a, b) => {
        const fa = fsrsCards[a.id];
        const fb = fsrsCards[b.id];
        if (fa && !fb) return -1;
        if (!fa && fb) return 1;
        if (fa && fb) return new Date(fa.dueAt).getTime() - new Date(fb.dueAt).getTime();
        return 0;
      });
    }
    return list;
  }, [subjectFlashcards, deckMode, fsrsCards, masteredFlashcards]);

  const safeCardIdx = deck.length ? cardIdx % deck.length : 0;
  const currentCard = deck[safeCardIdx];

  useEffect(() => {
    if (activeSubTab !== 'flashcard' || !currentCard || !flipped) {
      setFsrsPreviews([]);
      return;
    }
    let cancelled = false;
    previewFsrsCard(currentCard.id, fsrsCards[currentCard.id])
      .then((opts) => {
        if (!cancelled) setFsrsPreviews(opts);
      })
      .catch(() => {
        if (!cancelled) setFsrsPreviews([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubTab, currentCard?.id, flipped, fsrsCards]);

  const handleRateCard = async (choice: FsrsRatingChoice) => {
    if (!currentCard) return;
    try {
      const updated = await reviewFsrsCard(currentCard.id, choice, fsrsCards[currentCard.id]);
      const markMastered = choice === 'easy' || (choice === 'good' && updated.scheduledDays >= 1);
      onRateFsrsCard(currentCard.id, updated, markMastered);
      setFlipped(false);
      if (deckMode !== 'due') {
        setCardIdx((prev) => (prev + 1) % Math.max(1, deck.length));
      } else {
        setCardIdx(0);
      }
    } catch {
      // Ignore scheduler errors
    }
  };

  useEffect(() => {
    if (activeSubTab !== 'flashcard' || !currentCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
        return;
      }
      if (e.key === 'ArrowLeft' && safeCardIdx > 0) {
        e.preventDefault();
        setFlipped(false);
        setCardIdx(safeCardIdx - 1);
        return;
      }
      if (e.key === 'ArrowRight' && safeCardIdx < deck.length - 1) {
        e.preventDefault();
        setFlipped(false);
        setCardIdx(safeCardIdx + 1);
        return;
      }
      if (flipped && fsrsPreviews.length > 0) {
        const keyMap: Record<string, FsrsRatingChoice> = {
          '1': 'again',
          '2': 'hard',
          '3': 'good',
          '4': 'easy',
        };
        const choice = keyMap[e.key];
        if (choice) {
          e.preventDefault();
          void handleRateCard(choice);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSubTab, currentCard, safeCardIdx, deck.length, flipped, fsrsPreviews.length, fsrsCards, deckMode]);

  const handleSelectOption = (idx: number) => {
    if (selectedOpt !== null) return;
    setSelectedOpt(idx);
    if (idx === currentQ.correctIndex) {
      setQuizScore((s) => s + 1);
    }
  };

  const handleNextQuestion = () => {
    setSelectedOpt(null);
    if (safeQIndex + 1 < ribbonList.length) {
      setQIndex(safeQIndex + 1);
    } else {
      setQIndex(0);
      setQuizScore(0);
    }
  };

  const subTabs: { id: 'sim' | 'ribbon' | 'formula' | 'flashcard'; label: string }[] = [
    { id: 'sim', label: t.drill.tabRibbon },
    { id: 'ribbon', label: t.drill.tabRibbonQuiz },
    { id: 'formula', label: t.drill.tabFormula },
    { id: 'flashcard', label: t.drill.tabFlashcard },
  ];

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-4 px-4 pt-3 pb-8 sm:px-7">
      {/* Compact Header */}
      <header className="space-y-1">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-[3px] shrink-0 rounded-full bg-[#3b82f6]" />
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
            {t.drill.title}
          </h1>
        </div>
        <p className="pl-3.5 text-[13.5px] text-[var(--text-secondary)]">{t.drill.subtitle}</p>
      </header>

      {/* Single Unified Surface Container with Integrated Underline Tabs */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5">
          <div role="tablist" className="flex items-center gap-6 overflow-x-auto">
            {subTabs.map((tab) => {
              const active = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`relative shrink-0 py-3.5 text-[13.5px] font-medium transition-colors duration-150 ${
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#3b82f6]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <span className="shrink-0 font-mono text-xs tabular-nums text-[var(--text-secondary)]">
            {activeSubTab === 'sim' && `${t.drill.scoreLabel}: ${simScore}/${simChallenges.length}`}
            {activeSubTab === 'ribbon' && `${t.drill.scoreLabel}: ${quizScore}/${ribbonList.length}`}
            {activeSubTab === 'formula' && `${formulas.length} - MOS ${version}`}
            {activeSubTab === 'flashcard' &&
              `${dueCount} ${t.drill.fsrsDueCount} - ${versionMasteredCount}/${versionFlashcards.length} ${t.drill.flashcardMastered.toLowerCase()}`}
          </span>
        </div>

        {/* TAB 1: INTERACTIVE VISUAL RIBBON SIMULATOR */}
        {activeSubTab === 'sim' && currentSim && (
          <div className="space-y-5 p-5 sm:p-6">
            {/* Top status + question prompt */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <SubjectBadge subject={currentSim.subject} />
                <span className="font-mono text-xs font-medium tabular-nums text-[var(--text-secondary)]">
                  {t.drill.questionProgress} {safeSimIdx + 1} / {simChallenges.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleShuffleSim}
                  className="inline-flex h-9 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                >
                  {t.drill.shuffle}
                </button>
                <button
                  type="button"
                  onClick={handleResetSim}
                  className="inline-flex h-9 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                >
                  {t.drill.restartQuiz}
                </button>
                <button
                  type="button"
                  onClick={() => setSimReveal((r) => !r)}
                  aria-pressed={simReveal}
                  className={`inline-flex h-9 items-center rounded-xl border px-3.5 text-xs font-medium transition-colors ${
                    simReveal
                      ? 'border-[#3b82f6] bg-blue-500/12 text-[#2563eb] dark:text-[#60a5fa]'
                      : 'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'
                  }`}
                >
                  {t.drill.simShowTarget}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-[17px] font-semibold leading-snug text-[var(--text-primary)] sm:text-[18px]">
                {lang === 'vi' ? currentSim.promptVi : currentSim.promptEn}
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)]">{t.drill.simClickHint}</p>
            </div>

            <RibbonSimulator
              subject={currentSim.subject}
              version={version}
              spotlight={
                simReveal
                  ? {
                      tab: currentSim.targetTab,
                      group: currentSim.targetGroup,
                      command: currentSim.targetCommand,
                    }
                  : undefined
              }
              feedbackCommand={simFeedback}
              onCommandClick={handleSimClick}
            />

            {/* Feedback & Previous/Next Navigation */}
            <div className="flex flex-col justify-between gap-3 border-t border-[var(--border-hairline)] pt-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                {simFeedback && (
                  <div
                    className={`border-l-2 pl-3 text-[13px] leading-relaxed ${
                      simFeedback.correct ? 'border-emerald-500' : 'border-rose-500'
                    }`}
                  >
                    <span
                      className={`font-semibold ${
                        simFeedback.correct
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {simFeedback.correct
                        ? `${t.drill.correctMsg}: `
                        : `${t.drill.wrongMsg} ${currentSim.targetTab} -> ${currentSim.targetGroup} -> ${currentSim.targetCommand} - `}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {lang === 'vi' ? currentSim.tipVi : currentSim.tipEn}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
                {safeSimIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => goSimStep(-1)}
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>{lang === 'vi' ? 'Câu trước' : 'Previous'}</span>
                  </button>
                )}
                {safeSimIdx < simChallenges.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => goSimStep(1)}
                    className={`inline-flex h-9 items-center gap-1 rounded-full px-4 text-xs font-medium transition-colors ${
                      simFeedback?.correct
                        ? 'cta-cobalt'
                        : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'
                    }`}
                  >
                    <span>{t.drill.nextQuestion}</span>
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                ) : (
                  simFeedback && (
                    <button
                      type="button"
                      onClick={handleResetSim}
                      className="cta-cobalt inline-flex h-9 items-center gap-1 rounded-full px-4 text-xs font-medium"
                    >
                      <span>{t.drill.restartQuiz}</span>
                    </button>
                  )
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: RIBBON PATH SPEED QUIZ */}
        {activeSubTab === 'ribbon' && currentQ && (
          <div className="space-y-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <SubjectBadge subject={currentQ.subject} />
                <span className="font-mono text-xs font-medium tabular-nums text-[var(--text-secondary)]">
                  {t.drill.questionProgress} {safeQIndex + 1} / {ribbonList.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setQIndex(0);
                  setSelectedOpt(null);
                  setQuizScore(0);
                }}
                className="inline-flex h-9 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
              >
                {t.drill.restartQuiz}
              </button>
            </div>

            <h2 className="max-w-3xl text-[17px] font-semibold leading-snug text-[var(--text-primary)] sm:text-[18px]">
              {lang === 'vi' ? currentQ.promptVi : currentQ.promptEn}
            </h2>

            <div className="grid gap-2.5">
              {(resolvedQ?.options ?? currentQ.options).map((opt, idx) => {
                const isChosen = selectedOpt === idx;
                const isCorrect = idx === currentQ.correctIndex;
                let cls =
                  'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[#3b82f6] hover:bg-blue-500/[0.04]';
                let badgeCls =
                  'border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]';

                if (selectedOpt !== null) {
                  if (isCorrect) {
                    cls =
                      'border-emerald-500/70 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
                    badgeCls = 'border-emerald-500 bg-emerald-500 text-white';
                  } else if (isChosen && !isCorrect) {
                    cls = 'border-rose-500/70 bg-rose-500/12 text-rose-700 dark:text-rose-300';
                    badgeCls = 'border-rose-500 bg-rose-500 text-white';
                  } else {
                    cls =
                      'border-[var(--border-hairline)] bg-[var(--surface-subtle)] opacity-50';
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectOption(idx)}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors duration-150 ${cls}`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-semibold ${badgeCls}`}
                      >
                        {OPTION_KEYS[idx] ?? idx + 1}
                      </span>
                      <span className="font-mono text-[13px] font-medium">{opt}</span>
                    </div>
                    {selectedOpt !== null && isCorrect && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" strokeWidth={1.8} />
                    )}
                    {selectedOpt !== null && isChosen && !isCorrect && (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-500" strokeWidth={1.8} />
                    )}
                  </button>
                );
              })}
            </div>

            {selectedOpt !== null && (
              <div className="flex flex-col justify-between gap-3 border-t border-[var(--border-hairline)] pt-4 sm:flex-row sm:items-center">
                <div
                  className={`border-l-2 pl-3 text-[13px] leading-relaxed ${
                    selectedOpt === currentQ.correctIndex
                      ? 'border-emerald-500'
                      : 'border-rose-500'
                  }`}
                >
                  <span className="font-semibold text-[var(--text-primary)]">
                    {selectedOpt === currentQ.correctIndex ? t.drill.correctMsg : t.drill.wrongMsg}{' '}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {lang === 'vi'
                      ? (resolvedQ?.explanationVi ?? currentQ.explanationVi)
                      : (resolvedQ?.explanationEn ?? currentQ.explanationEn)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleNextQuestion}
                  className="cta-cobalt inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-5 text-xs font-medium"
                >
                  <span>
                    {safeQIndex < ribbonList.length - 1
                      ? t.drill.nextQuestion
                      : t.drill.restartQuiz}
                  </span>
                  {safeQIndex < ribbonList.length - 1 && (
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: EXCEL FORMULA LAB — Clean Master-Detail (no jagged 2-column grid) */}
        {activeSubTab === 'formula' && activeFormula && (
          <div className="grid divide-y divide-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Left 4 cols: Uniform formula index list */}
            <div className="divide-y divide-[var(--border-hairline)] bg-[var(--surface-subtle)]/50 lg:col-span-4">
              {formulas.map((card, idx) => {
                const isSelected = idx === safeFormulaIdx;
                const isRevealed = !!revealedFormulaIds[card.id];
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setSelectedFormulaIdx(idx)}
                    className={`relative flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-black/[0.025] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-emerald-500"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-mono text-[13.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {card.name}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                        {card.versions.join(' / ')}
                      </div>
                    </div>
                    {isRevealed && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Right 8 cols: Focused single-formula practice workspace */}
            <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-8">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-base font-semibold text-emerald-600 dark:text-emerald-400">
                      {activeFormula.name}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {activeFormula.versions.join(' / ')}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setRevealedFormulaIds((prev) => ({
                        ...prev,
                        [activeFormula.id]: !prev[activeFormula.id],
                      }))
                    }
                    className={`inline-flex h-9 items-center rounded-xl border px-3.5 text-xs font-medium transition-colors ${
                      revealedFormulaIds[activeFormula.id]
                        ? 'border-[#3b82f6] bg-blue-500/10 text-[#2563eb] dark:text-[#60a5fa]'
                        : 'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'
                    }`}
                  >
                    {revealedFormulaIds[activeFormula.id]
                      ? t.drill.formulaHideAnswer
                      : t.drill.formulaShowAnswer}
                  </button>
                </div>

                <div>
                  <div className="text-xs font-medium text-[var(--text-muted)]">
                    {t.drill.formulaPrompt}
                  </div>
                  <h2 className="mt-1.5 text-[17px] font-semibold leading-snug text-[var(--text-primary)]">
                    {lang === 'vi' ? activeFormula.scenarioVi : activeFormula.scenarioEn}
                  </h2>
                </div>

                {revealedFormulaIds[activeFormula.id] && (
                  <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-secondary)]">
                        <span>{t.drill.formulaSyntax}</span>
                        {listSeparator === ';' && (
                          <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                            {lang === 'vi' ? 'Dấu ngăn đối số: ;' : 'Regional separator: ;'}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-4 py-2.5 font-mono text-[13px] text-[var(--text-primary)]">
                        {adaptFormulaHintSeparator(activeFormula.syntax, listSeparator)}
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-medium text-[var(--text-secondary)]">
                        {t.drill.formulaExample}
                      </div>
                      <div className="mt-1.5 overflow-x-auto rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] px-4 py-2.5 font-mono text-[13px] text-emerald-700 dark:text-emerald-300">
                        {adaptFormulaHintSeparator(activeFormula.example, listSeparator)}
                      </div>
                    </div>

                    <div className="border-l-2 border-emerald-500/80 pl-3 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {lang === 'vi' ? activeFormula.noteVi : activeFormula.noteEn}
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Next / Prev bar */}
              <div className="mt-6 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4">
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {safeFormulaIdx + 1} / {formulas.length}
                </span>
                <div className="flex items-center gap-2">
                  {safeFormulaIdx > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedFormulaIdx((prev) => Math.max(0, prev - 1))}
                      className="inline-flex h-9 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>{lang === 'vi' ? 'Hàm trước' : 'Previous'}</span>
                    </button>
                  )}
                  {safeFormulaIdx < formulas.length - 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedFormulaIdx((prev) => Math.min(formulas.length - 1, prev + 1))
                      }
                      className="inline-flex h-9 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                    >
                      <span>{lang === 'vi' ? 'Hàm tiếp' : 'Next'}</span>
                      <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: BILINGUAL FLASHCARDS WITH FSRS SPACED REPETITION */}
        {activeSubTab === 'flashcard' && (
          <div className="relative">
            {/* Subtle 2px hairline deck progress bar along top edge */}
            <div className="h-[2px] w-full bg-black/[0.04] dark:bg-white/[0.05]">
              <div
                className="h-full bg-[#2563eb] transition-[width] duration-200 dark:bg-[#3b82f6]"
                style={{
                  width: deck.length ? `${Math.round(((safeCardIdx + 1) / deck.length) * 100)}%` : '0%',
                }}
              />
            </div>

            <div className="space-y-6 p-5 sm:p-7">
              {/* Clean deck filter bar + single counter */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="group"
                  aria-label={lang === 'vi' ? 'Chế độ lọc thẻ' : 'Flashcard deck mode'}
                  className="inline-flex items-center gap-0.5 rounded-[10px] border border-[var(--border-hairline)] bg-black/[0.035] p-[3px] dark:bg-white/[0.04]"
                >
                  {(
                    [
                      { id: 'due', label: `${lang === 'vi' ? 'Cần ôn' : 'Due'} (${dueCount})` },
                      { id: 'unmastered', label: lang === 'vi' ? 'Chưa thuộc' : 'Unmastered' },
                      { id: 'all', label: `${t.vault.catAll} (${subjectFlashcards.length})` },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={deckMode === mode.id}
                      onClick={() => {
                        setDeckMode(mode.id);
                        setCardIdx(0);
                        setFlipped(false);
                      }}
                      className={`h-7 rounded-[7px] px-2.5 text-xs font-medium transition-colors ${
                        deckMode === mode.id
                          ? 'surface-raised-active text-[var(--text-primary)]'
                          : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {deck.length ? `${safeCardIdx + 1} / ${deck.length}` : '0 / 0'}
                </span>
              </div>

              {!currentCard ? (
                <div className="mx-auto max-w-2xl space-y-3 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--surface-subtle)]/60 p-12 text-center">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {deckMode === 'due'
                      ? t.drill.fsrsAllDone
                      : `${t.drill.flashcardMastered} (${versionMasteredCount}/${versionFlashcards.length})`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setDeckMode('all');
                      setCardIdx(0);
                      setFlipped(false);
                    }}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-raised)]"
                  >
                    {t.drill.fsrsShowAll}
                  </button>
                </div>
              ) : (
                <div className="mx-auto max-w-2xl space-y-5">
                  {/* Focused Single-Surface Flashcard (no nested code boxes) */}
                  <button
                    type="button"
                    onClick={() => setFlipped((f) => !f)}
                    className="group relative flex min-h-[268px] w-full flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)]/80 p-6 text-left transition-colors duration-150 hover:border-[var(--border-strong)] sm:p-7 dark:bg-[var(--surface-raised)]/40"
                  >
                    {/* Subtle Office app watermark in top-right corner */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-4 -top-4 -rotate-[10deg] select-none opacity-[0.09] transition-[opacity,transform] duration-300 ease-out group-hover:-rotate-[6deg] group-hover:opacity-[0.14] dark:opacity-[0.11] dark:group-hover:opacity-[0.16]"
                    >
                      <OfficeAppLogo subject={currentCard.subject} className="h-28 w-28" />
                    </div>

                    {/* Top meta row */}
                    <div className="relative z-10 flex w-full items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                        <OfficeAppLogo subject={currentCard.subject} className="h-4 w-4" />
                        <span>{SUBJECT_LABEL[currentCard.subject]}</span>
                        {fsrsCards[currentCard.id] && (
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            - {fsrsCards[currentCard.id].reps}x
                          </span>
                        )}
                      </span>

                      {masteredFlashcards.includes(currentCard.id) && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                          <span>{t.drill.flashcardMastered}</span>
                        </span>
                      )}
                    </div>

                    {/* Card Face Content */}
                    {!flipped ? (
                      <div className="relative z-10 my-8 w-full text-center">
                        <div className="text-[28px] font-semibold leading-tight tracking-[-0.025em] text-[var(--text-primary)] sm:text-[32px]">
                          {currentCard.termEn}
                        </div>
                        <p className="mt-3 text-xs text-[var(--text-muted)]">
                          {lang === 'vi'
                            ? 'Nhấn vào thẻ hoặc phím Space để xem nghĩa và đường dẫn Ribbon'
                            : 'Click card or press Space to reveal meaning & Ribbon path'}
                        </p>
                      </div>
                    ) : (
                      <div className="relative z-10 my-4 w-full space-y-4">
                        <div>
                          <div className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                            {currentCard.termEn}
                          </div>
                          <p className="mt-1.5 text-[15px] font-medium text-[var(--text-secondary)]">
                            {lang === 'vi' ? currentCard.meaningVi : currentCard.meaningEn}
                          </p>
                        </div>

                        <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-3.5">
                          <div className="border-l-2 border-[#3b82f6] pl-3">
                            {renderFlashcardRibbon(getFlashcardRibbonHint(currentCard, version))}
                          </div>
                          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                            {lang === 'vi' ? currentCard.examTipVi : currentCard.examTipEn}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Quiet flip hint footer */}
                    <div className="relative z-10 flex w-full items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                      <span>
                        {flipped
                          ? lang === 'vi'
                            ? 'Nhấn thẻ để úp lại'
                            : 'Click card to flip back'
                          : lang === 'vi'
                            ? 'Mặt trước'
                            : 'Front'}
                      </span>
                      <span className="hidden font-mono text-[10.5px] opacity-70 sm:inline">
                        Space
                      </span>
                    </div>
                  </button>

                  {/* Flat, neutral FSRS Recall Rating Bar (no outer box, no pastel candy fill) */}
                  {flipped && fsrsPreviews.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>{t.drill.fsrsRatePrompt}</span>
                        <span className="hidden font-mono text-[11px] opacity-75 sm:inline">
                          1 - 4
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {fsrsPreviews.map((opt, idx) => {
                          const label =
                            opt.choice === 'again'
                              ? t.drill.fsrsAgain
                              : opt.choice === 'hard'
                                ? t.drill.fsrsHard
                                : opt.choice === 'good'
                                  ? t.drill.fsrsGood
                                  : t.drill.fsrsEasy;
                          const dotCls =
                            opt.choice === 'again'
                              ? 'bg-rose-500'
                              : opt.choice === 'hard'
                                ? 'bg-amber-500'
                                : opt.choice === 'good'
                                  ? 'bg-emerald-500'
                                  : 'bg-[#3b82f6]';
                          const hoverCls =
                            opt.choice === 'again'
                              ? 'hover:border-rose-500/45 hover:bg-rose-500/[0.04]'
                              : opt.choice === 'hard'
                                ? 'hover:border-amber-500/45 hover:bg-amber-500/[0.04]'
                                : opt.choice === 'good'
                                  ? 'hover:border-emerald-500/45 hover:bg-emerald-500/[0.04]'
                                  : 'hover:border-[#3b82f6]/45 hover:bg-blue-500/[0.04]';
                          return (
                            <button
                              key={opt.choice}
                              type="button"
                              onClick={() => handleRateCard(opt.choice)}
                              className={`flex flex-col items-start justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3.5 py-2.5 text-left transition-colors duration-150 ${hoverCls}`}
                            >
                              <div className="flex w-full items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotCls}`} />
                                  <span>{label}</span>
                                </span>
                                <span className="hidden font-mono text-[10.5px] text-[var(--text-muted)]/70 sm:inline">
                                  {idx + 1}
                                </span>
                              </div>
                              <span className="mt-1 pl-3.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                                {lang === 'vi' ? opt.intervalLabelVi : opt.intervalLabelEn}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Quiet Bottom Navigation Row */}
                  <div className="grid grid-cols-3 items-center gap-2 pt-1">
                    <div className="justify-self-start">
                      {safeCardIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setFlipped(false);
                            setCardIdx(safeCardIdx - 1);
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.045] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>{t.drill.flashcardPrev}</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleMastered(currentCard.id)}
                      className={`inline-flex h-9 items-center justify-self-center rounded-full px-4 text-xs font-medium transition-colors ${
                        masteredFlashcards.includes(currentCard.id)
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'
                      }`}
                    >
                      <span>
                        {masteredFlashcards.includes(currentCard.id)
                          ? t.drill.flashcardMastered
                          : t.drill.flashcardMarkMastered}
                      </span>
                    </button>

                    <div className="justify-self-end">
                      {safeCardIdx < deck.length - 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setFlipped(false);
                            setCardIdx(safeCardIdx + 1);
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-black/[0.045] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                        >
                          <span>{t.drill.flashcardNext}</span>
                          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
