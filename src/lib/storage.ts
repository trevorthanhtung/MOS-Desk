import {
  loadUserStateNative,
  saveUserStateNative,
  type FullExamGradeReport,
  type MosVersion,
  type ProjectGradeReport,
} from './tauri';
import type { StoredFsrsCard } from './fsrs';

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
  singleReport?: ProjectGradeReport;
  fullReport?: FullExamGradeReport;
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
  customVaultDir: string;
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
    customVaultDir: '',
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

export async function loadProgress(): Promise<UserProgressState> {
  const fallback = getDefaultProgressState();
  try {
    const nativeJson = await loadUserStateNative();
    if (nativeJson) {
      return { ...fallback, ...JSON.parse(nativeJson) };
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      return { ...fallback, ...JSON.parse(raw) };
    }
  } catch {
    // Ignore storage corruption
  }
  return fallback;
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
