import { EXAM_PROJECTS, FULL_MOCK_EXAMS, type ExamProject } from '../data/exams';
import {
  isFullExamScoreEntry,
  type DomainStatRecord,
  type MissedTaskRecord,
  type UserProgressState,
} from './storage';
import type { MosSubject, MosVersion } from './tauri';
import { getTaskVersionCompat } from './versionCompat';

export interface OfficialDomainMeta {
  domainId: string;
  subject: MosSubject;
  nameVi: string;
  nameEn: string;
}

export const OFFICIAL_DOMAINS: OfficialDomainMeta[] = [
  { domainId: 'W_D1', subject: 'word', nameVi: 'Quản lý Tài liệu & Thiết lập trang', nameEn: 'Manage Documents & Page Setup' },
  { domainId: 'W_D2', subject: 'word', nameVi: 'Định dạng Văn bản, Đoạn & Mục', nameEn: 'Insert & Format Text, Paragraphs, Sections' },
  { domainId: 'W_D3', subject: 'word', nameVi: 'Quản lý Bảng biểu & Danh sách', nameEn: 'Manage Tables & Lists' },
  { domainId: 'W_D4', subject: 'word', nameVi: 'Tạo & Quản lý Tham chiếu', nameEn: 'Create & Manage References' },
  { domainId: 'W_D5', subject: 'word', nameVi: 'Đối tượng Đồ họa & Cộng tác', nameEn: 'Graphic Elements & Collaboration' },
  { domainId: 'E_D1', subject: 'excel', nameVi: 'Quản lý Trang tính & Sổ tính', nameEn: 'Manage Worksheets & Workbooks' },
  { domainId: 'E_D2', subject: 'excel', nameVi: 'Quản lý Ô & Vùng dữ liệu', nameEn: 'Manage Data Cells & Ranges' },
  { domainId: 'E_D3', subject: 'excel', nameVi: 'Quản lý Bảng Excel Table', nameEn: 'Manage Tables & Table Data' },
  { domainId: 'E_D4', subject: 'excel', nameVi: 'Công thức & Hàm tính toán', nameEn: 'Perform Operations with Formulas & Functions' },
  { domainId: 'E_D5', subject: 'excel', nameVi: 'Biểu đồ & Trực quan hóa', nameEn: 'Manage Charts & Visuals' },
  { domainId: 'P_D1', subject: 'powerpoint', nameVi: 'Quản lý Bài thuyết trình', nameEn: 'Manage Presentations' },
  { domainId: 'P_D2', subject: 'powerpoint', nameVi: 'Quản lý Trang chiếu & Ghi chú', nameEn: 'Manage Slides & Notes' },
  { domainId: 'P_D3', subject: 'powerpoint', nameVi: 'Văn bản, Hình khối & Liên kết', nameEn: 'Format Text, Shapes & Links' },
  { domainId: 'P_D4', subject: 'powerpoint', nameVi: 'Bảng biểu, Biểu đồ & SmartArt', nameEn: 'Insert Tables, Charts & SmartArt' },
  { domainId: 'P_D5', subject: 'powerpoint', nameVi: 'Chuyển trang (Morph) & Hoạt ảnh', nameEn: 'Apply Transitions & Animations' },
];

export interface DomainMasteryItem extends OfficialDomainMeta {
  passed: number;
  total: number;
  percent: number;
}

export interface SubjectDomainStatItem extends DomainMasteryItem {
  hasAttempts: boolean;
}

export interface SubjectScorePrediction {
  subject: MosSubject;
  hasData: boolean;
  projectedScore: number;
  rangeLow: number;
  rangeHigh: number;
  passProbability: number;
  avgFullScore: number;
  fullExamCount: number;
  singleRunCount: number;
  domainsCovered: number;
  domainsTotal: number;
  domainAccuracyPct: number;
  unresolvedMisses: number;
  confidence: 'none' | 'low' | 'medium' | 'high';
}

export function rebuildDomainStatsFromHistory(
  scoreHistory: UserProgressState['scoreHistory']
): Record<string, DomainStatRecord> {
  const counts: Record<string, DomainStatRecord> = {};
  for (const entry of scoreHistory) {
    const domainList = entry.fullReport?.domains ?? entry.singleReport?.domains ?? [];
    if (domainList.length > 0) {
      for (const dom of domainList) {
        const cur = counts[dom.domainId] ?? { passed: 0, total: 0 };
        counts[dom.domainId] = {
          passed: cur.passed + dom.passedTasks,
          total: cur.total + dom.totalTasks,
        };
      }
      continue;
    }

    const matchedPack =
      FULL_MOCK_EXAMS.find((m) => m.id === entry.projectId) ??
      (entry.projectId.startsWith('full_')
        ? FULL_MOCK_EXAMS.find((m) => m.subject === entry.subject)
        : undefined);
    const matchedProjects = matchedPack
      ? matchedPack.projectIds
          .map((id) => EXAM_PROJECTS.find((ep) => ep.id === id))
          .filter((ep): ep is ExamProject => Boolean(ep))
      : EXAM_PROJECTS.filter((ep) => ep.id === entry.projectId);

    const allTasks = matchedProjects.flatMap((p) => p.tasks);
    if (allTasks.length === 0) continue;

    const allPassed = entry.passedTasks >= entry.totalTasks && entry.totalTasks > 0;
    const nonePassed = entry.passedTasks === 0;
    const ratio = allPassed ? 1 : nonePassed ? 0 : entry.passedTasks / Math.max(1, entry.totalTasks);

    for (const tk of allTasks) {
      const cur = counts[tk.domainId] ?? { passed: 0, total: 0 };
      counts[tk.domainId] = {
        passed: cur.passed + (ratio === 1 ? 1 : 0),
        total: cur.total + 1,
      };
    }
    if (!allPassed && !nonePassed && entry.passedTasks > 0) {
      const touchedDomains = new Set(allTasks.map((t) => t.domainId));
      for (const domId of touchedDomains) {
        const domTaskCount = allTasks.filter((t) => t.domainId === domId).length;
        counts[domId].passed += Math.round(domTaskCount * ratio);
      }
    }
  }
  return counts;
}

function buildCumulativeDomainCounts(progress: UserProgressState): Record<string, DomainStatRecord> {
  if (progress.scoreHistory.length === 0) return {};
  const counts: Record<string, DomainStatRecord> = {};
  const stored = progress.domainStats ?? {};
  for (const [k, v] of Object.entries(stored)) {
    counts[k] = { passed: v.passed, total: v.total };
  }

  // Graceful backfill for users who already took mock exams before domainStats existed
  if (Object.keys(counts).length === 0 && progress.scoreHistory.length > 0) {
    return rebuildDomainStatsFromHistory(progress.scoreHistory);
  }

  return counts;
}

export function computeCumulativeDomainStats(
  progress: UserProgressState,
  subjectFilter: MosSubject | 'all'
): DomainMasteryItem[] {
  const counts = buildCumulativeDomainCounts(progress);

  return OFFICIAL_DOMAINS.filter((d) => subjectFilter === 'all' || d.subject === subjectFilter)
    .map((meta) => {
      const rec = counts[meta.domainId] ?? { passed: 0, total: 0 };
      const percent = rec.total > 0 ? Math.round((rec.passed / rec.total) * 100) : 0;
      return {
        ...meta,
        passed: rec.passed,
        total: rec.total,
        percent,
      };
    })
    .filter((d) => d.total > 0)
    .sort((a, b) => a.percent - b.percent || b.total - a.total);
}

/**
 * Returns all 5 official domains for a given subject, keeping untested domains
 * visible at the end so the user sees domain coverage directly.
 */
export function computeSubjectDomainBreakdown(
  progress: UserProgressState,
  subject: MosSubject
): SubjectDomainStatItem[] {
  const counts = buildCumulativeDomainCounts(progress);
  return OFFICIAL_DOMAINS.filter((d) => d.subject === subject)
    .map((meta) => {
      const rec = counts[meta.domainId] ?? { passed: 0, total: 0 };
      const hasAttempts = rec.total > 0;
      const percent = hasAttempts ? Math.round((rec.passed / rec.total) * 100) : 0;
      return {
        ...meta,
        passed: rec.passed,
        total: rec.total,
        percent,
        hasAttempts,
      };
    })
    .sort((a, b) => {
      if (a.hasAttempts !== b.hasAttempts) return a.hasAttempts ? -1 : 1;
      return a.percent - b.percent || b.total - a.total;
    });
}

function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

/**
 * Projects a candidate's likely Certiport MOS score (0-1000) and pass probability (>= 700)
 * for a single Office subject using recency-weighted exam history, domain accuracy/coverage,
 * and cross-run stability.
 */
export function computeSubjectScorePrediction(
  progress: UserProgressState,
  subject: MosSubject
): SubjectScorePrediction {
  const subjectEntries = [...progress.scoreHistory]
    .filter((s) => s.subject === subject)
    .sort((a, b) => new Date(b.gradedAt).getTime() - new Date(a.gradedAt).getTime());

  const fullExams = subjectEntries.filter(isFullExamScoreEntry);
  const singleRuns = subjectEntries.filter((s) => !isFullExamScoreEntry(s));

  const domains = computeSubjectDomainBreakdown(progress, subject);
  const testedDomains = domains.filter((d) => d.hasAttempts);
  const domainsTotal = domains.length || 5;
  const domainsCovered = testedDomains.length;
  const coverageRatio = domainsCovered / domainsTotal;

  const domainTotalTasks = testedDomains.reduce((acc, d) => acc + d.total, 0);
  const domainPassedTasks = testedDomains.reduce((acc, d) => acc + d.passed, 0);
  const domainAccuracyPct =
    domainTotalTasks > 0 ? Math.round((domainPassedTasks / domainTotalTasks) * 100) : 0;

  const meanDomainAcc =
    domainsCovered > 0
      ? testedDomains.reduce((acc, d) => acc + d.passed / Math.max(1, d.total), 0) / domainsCovered
      : 0;

  const unresolvedMisses = Object.values(progress.missedTasks ?? {}).filter(
    (m) => m.subject === subject
  ).length;

  const avgFullScore =
    fullExams.length > 0
      ? Math.round(fullExams.reduce((acc, s) => acc + s.score, 0) / fullExams.length)
      : 0;

  if (subjectEntries.length === 0) {
    return {
      subject,
      hasData: false,
      projectedScore: 0,
      rangeLow: 0,
      rangeHigh: 0,
      passProbability: 0,
      avgFullScore: 0,
      fullExamCount: 0,
      singleRunCount: 0,
      domainsCovered: 0,
      domainsTotal,
      domainAccuracyPct: 0,
      unresolvedMisses,
      confidence: 'none',
    };
  }

  const coverageFactor = domainsCovered === domainsTotal ? 1 : 0.35 + 0.65 * coverageRatio;
  const domainScaledScore = meanDomainAcc * coverageFactor * 1000;

  let projectedRaw = 0;
  let empiricalSd = 55;
  let sampleMargin = 115;

  if (fullExams.length > 0) {
    const recent = fullExams.slice(0, 8);
    let weightedSum = 0;
    let weightTotal = 0;
    for (let i = 0; i < recent.length; i++) {
      const w = Math.pow(0.68, i);
      weightedSum += recent[i].score * w;
      weightTotal += w;
    }
    const weightedExamMean = weightedSum / Math.max(1e-6, weightTotal);

    if (recent.length >= 2) {
      let varSum = 0;
      for (let i = 0; i < recent.length; i++) {
        const w = Math.pow(0.68, i);
        const diff = recent[i].score - weightedExamMean;
        varSum += diff * diff * w;
      }
      empiricalSd = Math.sqrt(varSum / Math.max(1e-6, weightTotal));
    } else {
      empiricalSd = 70;
    }

    let momentum = 0;
    if (recent.length >= 3) {
      const prevAvg = recent.slice(1).reduce((acc, s) => acc + s.score, 0) / (recent.length - 1);
      momentum = Math.max(-25, Math.min(25, (recent[0].score - prevAvg) * 0.25));
    }

    projectedRaw =
      (domainsCovered > 0
        ? weightedExamMean * 0.75 + domainScaledScore * 0.25
        : weightedExamMean) + momentum;
    sampleMargin = 115 / Math.sqrt(fullExams.length + 0.25 * singleRuns.length);
  } else if (singleRuns.length > 0) {
    const recent = singleRuns.slice(0, 10);
    let weightedSum = 0;
    let weightTotal = 0;
    for (let i = 0; i < recent.length; i++) {
      const w = Math.pow(0.75, i);
      const pctScore = recent[i].totalTasks > 0 ? (recent[i].passedTasks / recent[i].totalTasks) * 1000 : recent[i].score;
      weightedSum += pctScore * w;
      weightTotal += w;
    }
    const weightedSingleMean = weightedSum / Math.max(1e-6, weightTotal);
    projectedRaw = (weightedSingleMean * 0.6 + (meanDomainAcc * 1000) * 0.4) * coverageFactor;
    empiricalSd = 85;
    sampleMargin = 130 / Math.sqrt(0.5 * singleRuns.length);
  } else {
    projectedRaw = domainScaledScore;
    empiricalSd = 95;
    sampleMargin = 135;
  }

  const projectedScore = Math.max(0, Math.min(1000, Math.round(projectedRaw)));
  const uncoveredPenalty = (domainsTotal - domainsCovered) * 28;
  const sigma = Math.max(
    45,
    Math.min(195, Math.hypot(empiricalSd, sampleMargin) + uncoveredPenalty * 0.45)
  );

  const rangeLow = Math.max(0, Math.round((projectedScore - 0.85 * sigma) / 10) * 10);
  const rangeHigh = Math.min(1000, Math.round((projectedScore + 0.85 * sigma) / 10) * 10);

  const probRaw = normalCdf((projectedScore - 700) / sigma);
  const passProbability =
    projectedScore === 0
      ? 0
      : Math.max(0, Math.min(99, Math.round(probRaw * 100)));

  const confidence: SubjectScorePrediction['confidence'] =
    fullExams.length >= 3 && domainsCovered >= 4
      ? 'high'
      : fullExams.length >= 1 && domainsCovered >= 3
        ? 'medium'
        : 'low';

  return {
    subject,
    hasData: true,
    projectedScore,
    rangeLow,
    rangeHigh,
    passProbability,
    avgFullScore,
    fullExamCount: fullExams.length,
    singleRunCount: singleRuns.length,
    domainsCovered,
    domainsTotal,
    domainAccuracyPct,
    unresolvedMisses,
    confidence,
  };
}

export function buildMistakeProjects(
  missedTasks: Record<string, MissedTaskRecord>,
  subjectFilter: MosSubject | 'all',
  version?: MosVersion
): { project: ExamProject; missedCount: number; missedTaskIds: string[] }[] {
  const byProject = new Map<string, string[]>();
  for (const m of Object.values(missedTasks)) {
    if (subjectFilter !== 'all' && m.subject !== subjectFilter) continue;
    const list = byProject.get(m.projectId) ?? [];
    list.push(m.taskId);
    byProject.set(m.projectId, list);
  }

  const out: { project: ExamProject; missedCount: number; missedTaskIds: string[] }[] = [];
  for (const [pid, taskIds] of byProject.entries()) {
    const project = EXAM_PROJECTS.find((p) => p.id === pid);
    if (!project) continue;
    if (version && !project.versions.includes(version)) continue;
    out.push({ project, missedCount: taskIds.length, missedTaskIds: taskIds });
  }
  return out.sort((a, b) => b.missedCount - a.missedCount);
}

export function isProjectCompatibleWithVersion(
  project: ExamProject,
  version: MosVersion
): boolean {
  if (!project.versions.includes(version)) return false;
  return !project.tasks.some((tk) => {
    const compat = getTaskVersionCompat(tk, project.subject, version);
    return compat !== null && !compat.hasAutoEquivalent;
  });
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function buildCustomMockProjects(
  subject: MosSubject,
  mode: 'weakest' | 'random' | 'domain',
  opts: {
    count: number;
    version?: MosVersion;
    targetDomainId?: string;
    missedTasks?: Record<string, MissedTaskRecord>;
    domainStats?: Record<string, DomainStatRecord>;
  }
): ExamProject[] {
  const allSubject = EXAM_PROJECTS.filter((p) => p.subject === subject);
  if (allSubject.length === 0) return [];
  const count = Math.max(1, Math.min(opts.count, allSubject.length));

  const strictPool = opts.version
    ? allSubject.filter((p) => isProjectCompatibleWithVersion(p, opts.version!))
    : allSubject;
  const versionTagPool = opts.version
    ? allSubject.filter((p) => p.versions.includes(opts.version!))
    : allSubject;
  const pool =
    strictPool.length >= count
      ? strictPool
      : versionTagPool.length >= count
        ? versionTagPool
        : allSubject;

  if (mode === 'random') {
    const remaining = shuffleArray(pool);
    const chosen: ExamProject[] = [];
    const domainCounts: Record<string, number> = {};

    while (chosen.length < count && remaining.length > 0) {
      let bestIdx = 0;
      let bestGain = -1;
      for (let i = 0; i < remaining.length; i++) {
        const distinctDomains = new Set(remaining[i].tasks.map((tk) => tk.domainId));
        let gain = 0;
        for (const domId of distinctDomains) {
          gain += 1 / (1 + (domainCounts[domId] ?? 0));
        }
        if (gain > bestGain) {
          bestGain = gain;
          bestIdx = i;
        }
      }
      const [picked] = remaining.splice(bestIdx, 1);
      chosen.push(picked);
      for (const tk of picked.tasks) {
        domainCounts[tk.domainId] = (domainCounts[tk.domainId] ?? 0) + 1;
      }
    }
    return chosen;
  }

  if (mode === 'domain' && opts.targetDomainId) {
    const domainId = opts.targetDomainId;
    const domainPool =
      strictPool.some((p) => p.tasks.some((t) => t.domainId === domainId))
        ? strictPool
        : allSubject;
    const scored = shuffleArray(domainPool)
      .map((p) => ({
        project: p,
        hits: p.tasks.filter((t) => t.domainId === domainId).length,
      }))
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits);
    return scored.slice(0, count).map((x) => x.project);
  }

  // 'weakest': prioritize unresolved mistakes + low-accuracy domains
  const missedSet = new Set(Object.keys(opts.missedTasks ?? {}));
  const weakDomains = new Set<string>();
  for (const [domId, st] of Object.entries(opts.domainStats ?? {})) {
    if (st.total > 0 && st.passed / st.total < 0.75) {
      weakDomains.add(domId);
    }
  }

  const ranked = shuffleArray(pool)
    .map((p) => {
      let score = 0;
      for (const t of p.tasks) {
        if (missedSet.has(t.id)) score += 5;
        if (weakDomains.has(t.domainId)) score += 2;
      }
      return { project: p, score };
    })
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, count).map((x) => x.project);
}
