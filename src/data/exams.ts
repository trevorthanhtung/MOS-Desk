import type { MosSubject, MosVersion } from '../lib/tauri';
import sheetdrillData from './sheetdrillExams.json';
import gmetrixData from './gmetrixExams.json';

export interface RibbonTarget {
  tab: string;
  group: string;
  command: string;
}

export interface ExamTask {
  id: string;
  domainId: string;
  titleVi: string;
  titleEn: string;
  instructionVi: string;
  instructionEn: string;
  hintVi: string;
  hintEn: string;
  ribbonPath?: string;
  ribbonTarget?: RibbonTarget;
  /** Optional worksheet name for Excel "Go to Sheet" COM jump */
  targetSheet?: string;
  /** Optional numbered walkthrough steps (SheetDrill / GMetrix) */
  stepsVi?: string[];
  stepsEn?: string[];
  /** Optional self-check / expected result note */
  verifyVi?: string;
  verifyEn?: string;
  /** Optional exam trap note */
  noteVi?: string;
  noteEn?: string;
}

export interface ExamProject {
  id: string;
  packId?: string;
  projectNumber: number;
  subject: MosSubject;
  versions: MosVersion[];
  templateFilename: string;
  durationMinutes: number;
  titleVi: string;
  titleEn: string;
  title2016Vi?: string;
  title2016En?: string;
  scenarioVi: string;
  scenarioEn: string;
  scenario2016Vi?: string;
  scenario2016En?: string;
  sourcePack?: 'sheetdrill' | 'gmetrix';
  gradingMode?: 'auto' | 'guided';
  sourceZip?: string;
  extraFiles?: string[];
  useProjectSubdir?: boolean;
  tasks: ExamTask[];
}

export interface FullMockExamPack {
  id: string;
  subject: MosSubject;
  sourcePack?: 'sheetdrill' | 'gmetrix';
  gradingMode?: 'auto' | 'guided';
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
  desc2016Vi?: string;
  desc2016En?: string;
  examLabelVi?: string;
  examLabelEn?: string;
  durationMinutes: number;
  projectIds: string[];
}

const SHEETDRILL_PACKS = sheetdrillData.packs as FullMockExamPack[];
const GMETRIX_PACKS = gmetrixData.packs as FullMockExamPack[];
const FEATURED_AUTO_IDS = ['gm_word_e1', 'sd_practice_exam_1', 'gm_powerpoint_e1'];
const ALL_IMPORTED_PACKS: FullMockExamPack[] = [...SHEETDRILL_PACKS, ...GMETRIX_PACKS];

export const FULL_MOCK_EXAMS: FullMockExamPack[] = [
  ...FEATURED_AUTO_IDS.map((id) => ALL_IMPORTED_PACKS.find((p) => p.id === id)).filter(
    (p): p is FullMockExamPack => Boolean(p)
  ),
  ...ALL_IMPORTED_PACKS.filter((p) => !FEATURED_AUTO_IDS.includes(p.id)),
];

export const EXAM_PROJECTS: ExamProject[] = [
  ...(sheetdrillData.projects as ExamProject[]),
  ...(gmetrixData.projects as ExamProject[]),
];

const PROJECT_BY_ID = new Map(EXAM_PROJECTS.map((p) => [p.id, p]));

export function getPackProjectsForVersion(
  pack: FullMockExamPack,
  version: MosVersion
): ExamProject[] {
  return pack.projectIds
    .map((pid) => PROJECT_BY_ID.get(pid))
    .filter((p): p is ExamProject => Boolean(p))
    .filter((p) => p.versions.includes(version));
}

export function isPackAvailableForVersion(
  pack: FullMockExamPack,
  version: MosVersion
): boolean {
  const matched = getPackProjectsForVersion(pack, version);
  return matched.length > 0 && matched.length === pack.projectIds.length;
}
