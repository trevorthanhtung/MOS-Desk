import {
  loadUserStateNative,
  saveUserStateNative,
  type FullExamGradeReport,
  type MosSubject,
  type MosVersion,
  type ProjectGradeReport,
  type TaskGradeResult,
} from './tauri';
import type { StoredFsrsCard } from './fsrs';

export interface SavedExamDraft {
  packId: string | null;
  titleVi: string;
  titleEn: string;
  subject: MosSubject;
  projectIds: string[];
  isFullExam: boolean;
  examMode: 'training' | 'testing';
  examLang?: 'vi' | 'en';
  currentProjectIdx: number;
  currentTaskIdx: number;
  secondsLeft: number;
  completedTasks: Record<string, boolean>;
  flaggedTasks: Record<string, boolean>;
  workingPaths: Record<string, string>;
  projectSeconds?: Record<string, number>;
  savedAt: string;
}

export interface MissedTaskRecord {
  taskId: string;
  projectId: string;
  subject: MosSubject;
  domainId: string;
  missCount: number;
  lastMissedAt: string;
  lastDetailVi: string;
  lastDetailEn: string;
}

export interface DomainStatRecord {
  passed: number;
  total: number;
}

export interface ScoreHistoryEntry {
  id: string;
  projectId: string;
  projectTitle: string;
  subject: 'word' | 'excel' | 'powerpoint';
  version: MosVersion;
  score: number;
  passed: boolean;
  passedTasks: number;
  totalTasks: number;
  gradedAt: string;
  projectDurationsSec?: Record<string, number>;
  singleReport?: ProjectGradeReport;
  fullReport?: FullExamGradeReport;
}

export function isFullExamScoreEntry(entry: ScoreHistoryEntry): boolean {
  if (entry.fullReport) return true;
  if (entry.singleReport) return false;
  return entry.totalTasks >= 15;
}

export interface UserProgressState {
  partnerName: string;
  examDate: string; // YYYY-MM-DD
  encouragementNote: string;
  completedLessons: string[];
  masteredFlashcards: string[];
  fsrsCards: Record<string, StoredFsrsCard>;
  checkInDates: string[]; // YYYY-MM-DD
  scoreHistory: ScoreHistoryEntry[];
  passedProjectIds: string[];
  customVaultDir: string;
  savedExamDraft: SavedExamDraft | null;
  missedTasks: Record<string, MissedTaskRecord>;
  domainStats: Record<string, DomainStatRecord>;
}

const LOCAL_KEY = 'mos_studio_progress_v1';

export function getDefaultProgressState(): UserProgressState {
  const target = new Date();
  target.setDate(target.getDate() + 30);
  const isoDate = target.toISOString().slice(0, 10);
  return {
    partnerName: '',
    examDate: isoDate,
    encouragementNote: '',
    completedLessons: [],
    masteredFlashcards: [],
    fsrsCards: {},
    checkInDates: [],
    scoreHistory: [],
    passedProjectIds: [],
    customVaultDir: '',
    savedExamDraft: null,
    missedTasks: {},
    domainStats: {},
  };
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStreak(dates: string[]): number {
  if (!dates.length) return 0;
  const unique = new Set(dates);
  let streak = 0;
  const cursor = new Date();
  const todayStr = todayIso();
  if (!unique.has(todayStr)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (true) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    const key = `${y}-${m}-${d}`;
    if (unique.has(key)) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function loadProgressSync(): UserProgressState {
  const fallback = getDefaultProgressState();
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserProgressState>;
      return {
        ...fallback,
        ...parsed,
        passedProjectIds: Array.isArray(parsed.passedProjectIds) ? parsed.passedProjectIds : [],
        savedExamDraft: parsed.savedExamDraft ?? null,
        missedTasks: parsed.missedTasks ?? {},
        domainStats: parsed.domainStats ?? {},
      };
    }
  } catch {
    // Ignore storage corruption
  }
  return fallback;
}

export async function loadProgress(): Promise<UserProgressState> {
  const fallback = getDefaultProgressState();
  try {
    const nativeJson = await loadUserStateNative();
    if (nativeJson) {
      const parsed = JSON.parse(nativeJson) as Partial<UserProgressState>;
      const merged: UserProgressState = {
        ...fallback,
        ...parsed,
        passedProjectIds: Array.isArray(parsed.passedProjectIds) ? parsed.passedProjectIds : [],
        savedExamDraft: parsed.savedExamDraft ?? null,
        missedTasks: parsed.missedTasks ?? {},
        domainStats: parsed.domainStats ?? {},
      };
      try {
        localStorage.setItem(LOCAL_KEY, nativeJson);
      } catch {
        // Ignore quota errors
      }
      return merged;
    }
  } catch {
    // Fallback to localStorage
  }
  return loadProgressSync();
}

export async function persistProgress(state: UserProgressState): Promise<void> {
  const json = JSON.stringify(state);
  try {
    localStorage.setItem(LOCAL_KEY, json);
  } catch {
    // Ignore quota errors
  }
  try {
    await saveUserStateNative(json);
  } catch {
    // Ignore when running in browser preview
  }
}

export async function resetAllProgress(): Promise<UserProgressState> {
  const fresh = getDefaultProgressState();
  try {
    localStorage.removeItem(LOCAL_KEY);
  } catch {
    // Ignore storage errors
  }
  await persistProgress(fresh);
  return fresh;
}

export function applyTaskGradeOutcomes(
  prev: UserProgressState,
  subject: MosSubject,
  projectId: string,
  results: TaskGradeResult[],
  gradedAt: string = new Date().toISOString()
): {
  missedTasks: Record<string, MissedTaskRecord>;
  domainStats: Record<string, DomainStatRecord>;
} {
  const nextMissed: Record<string, MissedTaskRecord> = { ...(prev.missedTasks ?? {}) };
  const nextDomains: Record<string, DomainStatRecord> = { ...(prev.domainStats ?? {}) };

  for (const res of results) {
    if (res.domainId) {
      const cur = nextDomains[res.domainId] ?? { passed: 0, total: 0 };
      nextDomains[res.domainId] = {
        passed: cur.passed + (res.passed ? 1 : 0),
        total: cur.total + 1,
      };
    }

    if (res.passed) {
      delete nextMissed[res.taskId];
    } else {
      const existing = nextMissed[res.taskId];
      nextMissed[res.taskId] = {
        taskId: res.taskId,
        projectId,
        subject,
        domainId: res.domainId,
        missCount: (existing?.missCount ?? 0) + 1,
        lastMissedAt: gradedAt,
        lastDetailVi: res.detailVi,
        lastDetailEn: res.detailEn,
      };
    }
  }

  return { missedTasks: nextMissed, domainStats: nextDomains };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function serializeProgressBackup(state: UserProgressState): string {
  return JSON.stringify(
    {
      format: 'mos-desk-backup',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      data: state,
    },
    null,
    2
  );
}

export function parseProgressBackup(raw: string): UserProgressState {
  const parsed: unknown = JSON.parse(raw);
  if (!isPlainObject(parsed)) {
    throw new Error('INVALID_BACKUP');
  }

  let candidate: unknown = parsed;
  if (parsed.format === 'mos-desk-backup') {
    if (!isPlainObject(parsed.data)) {
      throw new Error('INVALID_BACKUP');
    }
    candidate = parsed.data;
  }

  if (!isPlainObject(candidate)) {
    throw new Error('INVALID_BACKUP');
  }

  const recognizedKeys = [
    'scoreHistory',
    'passedProjectIds',
    'fsrsCards',
    'completedLessons',
    'masteredFlashcards',
    'checkInDates',
    'domainStats',
    'missedTasks',
  ];
  const hasKnownKey = recognizedKeys.some((k) => k in candidate);
  if (!hasKnownKey) {
    throw new Error('INVALID_BACKUP');
  }

  const base = getDefaultProgressState();
  const c = candidate as Partial<UserProgressState>;
  return {
    partnerName: typeof c.partnerName === 'string' ? c.partnerName : base.partnerName,
    examDate: typeof c.examDate === 'string' && c.examDate ? c.examDate : base.examDate,
    encouragementNote:
      typeof c.encouragementNote === 'string' ? c.encouragementNote : base.encouragementNote,
    completedLessons: Array.isArray(c.completedLessons)
      ? c.completedLessons.filter((x): x is string => typeof x === 'string')
      : [],
    masteredFlashcards: Array.isArray(c.masteredFlashcards)
      ? c.masteredFlashcards.filter((x): x is string => typeof x === 'string')
      : [],
    fsrsCards: isPlainObject(c.fsrsCards) ? (c.fsrsCards as UserProgressState['fsrsCards']) : {},
    checkInDates: Array.isArray(c.checkInDates)
      ? c.checkInDates.filter((x): x is string => typeof x === 'string')
      : [],
    scoreHistory: Array.isArray(c.scoreHistory) ? (c.scoreHistory as ScoreHistoryEntry[]) : [],
    passedProjectIds: Array.isArray(c.passedProjectIds)
      ? c.passedProjectIds.filter((x): x is string => typeof x === 'string')
      : [],
    customVaultDir: typeof c.customVaultDir === 'string' ? c.customVaultDir : '',
    savedExamDraft: isPlainObject(c.savedExamDraft)
      ? (c.savedExamDraft as unknown as SavedExamDraft)
      : null,
    missedTasks: isPlainObject(c.missedTasks)
      ? (c.missedTasks as UserProgressState['missedTasks'])
      : {},
    domainStats: isPlainObject(c.domainStats)
      ? (c.domainStats as UserProgressState['domainStats'])
      : {},
  };
}
