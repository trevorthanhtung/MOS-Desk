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
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        return sanitizeProgressObject(parsed);
      }
    }
  } catch {
    // Ignore storage corruption
  }
  return fallback;
}

export async function loadProgress(): Promise<UserProgressState> {
  try {
    const nativeJson = await loadUserStateNative();
    if (nativeJson) {
      const parsed: unknown = JSON.parse(nativeJson);
      if (isPlainObject(parsed)) {
        const merged = sanitizeProgressObject(parsed);
        try {
          localStorage.setItem(LOCAL_KEY, JSON.stringify(merged));
        } catch {
          // Ignore quota errors
        }
        return merged;
      }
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

function isValidSubject(val: unknown): val is MosSubject {
  return val === 'word' || val === 'excel' || val === 'powerpoint';
}

function isValidVersion(val: unknown): val is MosVersion {
  return val === '2016' || val === '2019' || val === '365';
}

function sanitizeScoreHistory(raw: unknown): ScoreHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ScoreHistoryEntry[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.id !== 'string' ||
      typeof item.projectId !== 'string' ||
      !isValidSubject(item.subject) ||
      typeof item.score !== 'number' ||
      !Number.isFinite(item.score)
    ) {
      continue;
    }
    out.push({
      id: item.id,
      projectId: item.projectId,
      projectTitle: typeof item.projectTitle === 'string' ? item.projectTitle : item.projectId,
      subject: item.subject,
      version: isValidVersion(item.version) ? item.version : '2016',
      score: Math.max(0, Math.min(1000, Math.round(item.score))),
      passed: typeof item.passed === 'boolean' ? item.passed : item.score >= 700,
      passedTasks: typeof item.passedTasks === 'number' && Number.isFinite(item.passedTasks) ? Math.max(0, Math.round(item.passedTasks)) : 0,
      totalTasks: typeof item.totalTasks === 'number' && Number.isFinite(item.totalTasks) ? Math.max(0, Math.round(item.totalTasks)) : 0,
      gradedAt: typeof item.gradedAt === 'string' ? item.gradedAt : new Date().toISOString(),
      projectDurationsSec: isPlainObject(item.projectDurationsSec)
        ? (item.projectDurationsSec as Record<string, number>)
        : undefined,
      singleReport: isPlainObject(item.singleReport)
        ? (item.singleReport as unknown as ProjectGradeReport)
        : undefined,
      fullReport: isPlainObject(item.fullReport)
        ? (item.fullReport as unknown as FullExamGradeReport)
        : undefined,
    });
  }
  return out.slice(0, 40);
}

function sanitizeFsrsCards(raw: unknown): Record<string, StoredFsrsCard> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, StoredFsrsCard> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!isPlainObject(v) || typeof v.dueAt !== 'string' || typeof v.stability !== 'number') continue;
    out[k] = {
      cardId: typeof v.cardId === 'string' ? v.cardId : k,
      dueAt: v.dueAt,
      lastReviewAt: typeof v.lastReviewAt === 'string' ? v.lastReviewAt : null,
      stability: Number.isFinite(v.stability) ? v.stability : 0,
      stabilityFast: typeof v.stabilityFast === 'number' && Number.isFinite(v.stabilityFast) ? v.stabilityFast : 0,
      difficulty: typeof v.difficulty === 'number' && Number.isFinite(v.difficulty) ? v.difficulty : 0,
      reps: typeof v.reps === 'number' && Number.isFinite(v.reps) ? v.reps : 0,
      lapses: typeof v.lapses === 'number' && Number.isFinite(v.lapses) ? v.lapses : 0,
      scheduledDays: typeof v.scheduledDays === 'number' && Number.isFinite(v.scheduledDays) ? v.scheduledDays : 0,
      learningStep: typeof v.learningStep === 'number' && Number.isFinite(v.learningStep) ? v.learningStep : 0,
      state: typeof v.state === 'number' && Number.isFinite(v.state) ? v.state : 0,
      scheduleStatus: typeof v.scheduleStatus === 'string' ? v.scheduleStatus : undefined,
    };
  }
  return out;
}

function sanitizeMissedTasks(raw: unknown): Record<string, MissedTaskRecord> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, MissedTaskRecord> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      !isPlainObject(v) ||
      typeof v.taskId !== 'string' ||
      typeof v.projectId !== 'string' ||
      !isValidSubject(v.subject)
    ) {
      continue;
    }
    out[k] = {
      taskId: v.taskId,
      projectId: v.projectId,
      subject: v.subject,
      domainId: typeof v.domainId === 'string' ? v.domainId : '',
      missCount: typeof v.missCount === 'number' && Number.isFinite(v.missCount) ? Math.max(1, Math.round(v.missCount)) : 1,
      lastMissedAt: typeof v.lastMissedAt === 'string' ? v.lastMissedAt : new Date().toISOString(),
      lastDetailVi: typeof v.lastDetailVi === 'string' ? v.lastDetailVi : '',
      lastDetailEn: typeof v.lastDetailEn === 'string' ? v.lastDetailEn : '',
    };
  }
  return out;
}

function sanitizeDomainStats(raw: unknown): Record<string, DomainStatRecord> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, DomainStatRecord> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!isPlainObject(v) || typeof v.passed !== 'number' || typeof v.total !== 'number') continue;
    if (!Number.isFinite(v.passed) || !Number.isFinite(v.total)) continue;
    out[k] = {
      passed: Math.max(0, Math.round(v.passed)),
      total: Math.max(0, Math.round(v.total)),
    };
  }
  return out;
}

function sanitizeSavedDraft(raw: unknown): SavedExamDraft | null {
  if (!isPlainObject(raw)) return null;
  if (!isValidSubject(raw.subject) || !Array.isArray(raw.projectIds)) return null;
  const projectIds = raw.projectIds.filter((x): x is string => typeof x === 'string' && x.length > 0);
  if (projectIds.length === 0) return null;
  return {
    packId: typeof raw.packId === 'string' ? raw.packId : null,
    titleVi: typeof raw.titleVi === 'string' ? raw.titleVi : projectIds[0],
    titleEn: typeof raw.titleEn === 'string' ? raw.titleEn : projectIds[0],
    subject: raw.subject,
    projectIds,
    isFullExam: Boolean(raw.isFullExam),
    examMode: raw.examMode === 'testing' ? 'testing' : 'training',
    examLang: raw.examLang === 'en' ? 'en' : raw.examLang === 'vi' ? 'vi' : undefined,
    currentProjectIdx:
      typeof raw.currentProjectIdx === 'number' && Number.isFinite(raw.currentProjectIdx)
        ? Math.max(0, Math.min(projectIds.length - 1, Math.floor(raw.currentProjectIdx)))
        : 0,
    currentTaskIdx:
      typeof raw.currentTaskIdx === 'number' && Number.isFinite(raw.currentTaskIdx)
        ? Math.max(0, Math.floor(raw.currentTaskIdx))
        : 0,
    secondsLeft:
      typeof raw.secondsLeft === 'number' && Number.isFinite(raw.secondsLeft)
        ? Math.max(0, Math.floor(raw.secondsLeft))
        : 50 * 60,
    completedTasks: isPlainObject(raw.completedTasks)
      ? (raw.completedTasks as Record<string, boolean>)
      : {},
    flaggedTasks: isPlainObject(raw.flaggedTasks)
      ? (raw.flaggedTasks as Record<string, boolean>)
      : {},
    workingPaths: isPlainObject(raw.workingPaths)
      ? (raw.workingPaths as Record<string, string>)
      : {},
    projectSeconds: isPlainObject(raw.projectSeconds)
      ? (raw.projectSeconds as Record<string, number>)
      : undefined,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date().toISOString(),
  };
}

function sanitizeProgressObject(candidate: Record<string, unknown>): UserProgressState {
  const base = getDefaultProgressState();
  return {
    partnerName: typeof candidate.partnerName === 'string' ? candidate.partnerName : base.partnerName,
    examDate: typeof candidate.examDate === 'string' && candidate.examDate ? candidate.examDate : base.examDate,
    encouragementNote:
      typeof candidate.encouragementNote === 'string'
        ? candidate.encouragementNote
        : base.encouragementNote,
    completedLessons: Array.isArray(candidate.completedLessons)
      ? candidate.completedLessons.filter((x): x is string => typeof x === 'string')
      : [],
    masteredFlashcards: Array.isArray(candidate.masteredFlashcards)
      ? candidate.masteredFlashcards.filter((x): x is string => typeof x === 'string')
      : [],
    fsrsCards: sanitizeFsrsCards(candidate.fsrsCards),
    checkInDates: Array.isArray(candidate.checkInDates)
      ? candidate.checkInDates.filter((x): x is string => typeof x === 'string')
      : [],
    scoreHistory: sanitizeScoreHistory(candidate.scoreHistory),
    passedProjectIds: Array.isArray(candidate.passedProjectIds)
      ? candidate.passedProjectIds.filter((x): x is string => typeof x === 'string')
      : [],
    customVaultDir: typeof candidate.customVaultDir === 'string' ? candidate.customVaultDir : '',
    savedExamDraft: sanitizeSavedDraft(candidate.savedExamDraft),
    missedTasks: sanitizeMissedTasks(candidate.missedTasks),
    domainStats: sanitizeDomainStats(candidate.domainStats),
  };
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

  return sanitizeProgressObject(candidate);
}
