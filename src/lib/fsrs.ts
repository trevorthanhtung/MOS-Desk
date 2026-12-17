import { DefaultScheduler, Rating, type Grade } from 'ts-fsrs';

export type FsrsRatingChoice = 'again' | 'hard' | 'good' | 'easy';

/** JSON-serializable FSRS card snapshot persisted in UserProgressState */
export interface StoredFsrsCard {
  cardId: string;
  dueAt: string;
  lastReviewAt: string | null;
  stability: number;
  stabilityFast: number;
  difficulty: number;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
  state: number;
  scheduleStatus?: string;
}

export interface FsrsPreviewOption {
  choice: FsrsRatingChoice;
  grade: Grade;
  nextDueAt: string;
  intervalLabelVi: string;
  intervalLabelEn: string;
}

type ActiveScheduler = Awaited<ReturnType<typeof DefaultScheduler<'FSRS-7'>>>;
type SchedulerCard = ReturnType<ActiveScheduler['newCard']>;

let schedulerPromise: Promise<ActiveScheduler> | null = null;

export function getFsrsScheduler(): Promise<ActiveScheduler> {
  if (!schedulerPromise) {
    schedulerPromise = DefaultScheduler({
      version: 'FSRS-7',
      desiredRetention: 0.9,
      enableShortTerm: true,
      learningSteps: ['1m', '10m'],
      relearningSteps: ['10m'],
      enableFuzz: false,
      maximumInterval: 180,
    });
  }
  return schedulerPromise;
}

function hydrateCard(scheduler: ActiveScheduler, cardId: string, stored?: StoredFsrsCard, now = new Date()): SchedulerCard {
  if (!stored) {
    return scheduler.newCard({ now, cardId });
  }
  const base = scheduler.newCard({ now, cardId });
  return {
    ...base,
    cardId,
    dueAt: new Date(stored.dueAt),
    lastReviewAt: stored.lastReviewAt ? new Date(stored.lastReviewAt) : null,
    stability: stored.stability,
    stabilityFast: stored.stabilityFast,
    difficulty: stored.difficulty,
    reps: stored.reps,
    lapses: stored.lapses,
    scheduledDays: stored.scheduledDays,
    learningStep: stored.learningStep,
    state: stored.state as SchedulerCard['state'],
    scheduleStatus: (stored.scheduleStatus ?? base.scheduleStatus) as SchedulerCard['scheduleStatus'],
  };
}

function serializeCard(cardId: string, card: SchedulerCard): StoredFsrsCard {
  return {
    cardId,
    dueAt: card.dueAt.toISOString(),
    lastReviewAt: card.lastReviewAt ? card.lastReviewAt.toISOString() : null,
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    state: Number(card.state),
    scheduleStatus: String(card.scheduleStatus),
  };
}

export function formatInterval(from: Date, to: Date, lang: 'vi' | 'en'): string {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const mins = Math.round(diffMs / 60_000);
  if (mins < 1) return lang === 'vi' ? '< 1 phút' : '< 1m';
  if (mins < 60) return lang === 'vi' ? `${mins} phút` : `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return lang === 'vi' ? `${hours} giờ` : `${hours}h`;
  const days = Math.max(1, Math.round(diffMs / 86_400_000));
  if (days < 30) return lang === 'vi' ? `${days} ngày` : `${days}d`;
  const months = Math.round(days / 30);
  return lang === 'vi' ? `${months} tháng` : `${months}mo`;
}

const CHOICE_TO_GRADE: Record<FsrsRatingChoice, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

const GRADE_TO_CHOICE: Record<number, FsrsRatingChoice> = {
  [Rating.Again]: 'again',
  [Rating.Hard]: 'hard',
  [Rating.Good]: 'good',
  [Rating.Easy]: 'easy',
};

export async function previewFsrsCard(
  cardId: string,
  stored?: StoredFsrsCard,
  now = new Date()
): Promise<FsrsPreviewOption[]> {
  const scheduler = await getFsrsScheduler();
  const card = hydrateCard(scheduler, cardId, stored, now);
  const out: FsrsPreviewOption[] = [];
  for (const item of scheduler.preview({ card, now })) {
    const choice = GRADE_TO_CHOICE[Number(item.grade)];
    if (!choice) continue;
    out.push({
      choice,
      grade: item.grade,
      nextDueAt: item.card.dueAt.toISOString(),
      intervalLabelVi: formatInterval(now, item.card.dueAt, 'vi'),
      intervalLabelEn: formatInterval(now, item.card.dueAt, 'en'),
    });
  }
  const order: FsrsRatingChoice[] = ['again', 'hard', 'good', 'easy'];
  out.sort((a, b) => order.indexOf(a.choice) - order.indexOf(b.choice));
  return out;
}

export async function reviewFsrsCard(
  cardId: string,
  choice: FsrsRatingChoice,
  stored?: StoredFsrsCard,
  now = new Date()
): Promise<StoredFsrsCard> {
  const scheduler = await getFsrsScheduler();
  const card = hydrateCard(scheduler, cardId, stored, now);
  const result = scheduler.review({ card, grade: CHOICE_TO_GRADE[choice], now });
  return serializeCard(cardId, result.card);
}

export function isCardDue(stored?: StoredFsrsCard, now = new Date()): boolean {
  if (!stored) return true;
  return new Date(stored.dueAt).getTime() <= now.getTime();
}
