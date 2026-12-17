import type { ExamTask } from '../data/exams';
import type { MosSubject, MosVersion } from './tauri';

export interface TaskVersionCompat {
  minVersion: '2019' | '365';
  features: string[];
  hasAutoEquivalent: boolean;
  noteVi: string;
  noteEn: string;
}

const EXCEL_365_EQUIV = ['XLOOKUP', 'XMATCH'] as const;
const EXCEL_365_ONLY = ['UNIQUE', 'SORT', 'SORTBY', 'FILTER', 'TEXTSPLIT', 'TEXTBEFORE', 'TEXTAFTER', 'LET', 'LAMBDA'] as const;
const EXCEL_2019_EQUIV = ['IFS', 'SWITCH', 'MAXIFS', 'MINIFS', 'CONCAT', 'TEXTJOIN'] as const;
const EXCEL_2019_FEATURES = ['Funnel', 'Map Chart', 'Filled Map', 'Threaded Comment'] as const;
const OFFICE_2019_FEATURES = ['Morph', 'Summary Zoom', 'Slide Zoom', 'Section Zoom', '3D Model', 'SVG', 'Icons', 'Ink Replay'] as const;
const OFFICE_365_FEATURES = ['Stock Images', 'Cameo', 'Reading Order'] as const;

function matchTokens(haystack: string, tokens: readonly string[]): string[] {
  const found: string[] = [];
  for (const tok of tokens) {
    const re = new RegExp(`\\b${tok.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (re.test(haystack)) {
      found.push(tok);
    }
  }
  return found;
}

export function getTaskVersionCompat(
  task: ExamTask,
  subject: MosSubject,
  version: MosVersion
): TaskVersionCompat | null {
  if (version === '365') return null;

  const text = `${task.titleEn} ${task.instructionEn} ${task.hintEn} ${task.titleVi} ${task.instructionVi} ${task.hintVi}`;

  if (subject === 'excel') {
    const f365Eq = matchTokens(text, EXCEL_365_EQUIV);
    const f365Only = matchTokens(text, EXCEL_365_ONLY);
    const all365 = [...f365Eq, ...f365Only];

    if (all365.length > 0) {
      const hasAutoEquivalent = f365Only.length === 0 && f365Eq.length > 0;
      const list = all365.join(', ');
      return {
        minVersion: '365',
        features: all365,
        hasAutoEquivalent,
        noteVi: hasAutoEquivalent
          ? `Trên MOS ${version} không có ${list}: máy chấm tự động chấp nhận hàm tương đương VLOOKUP / HLOOKUP / INDEX+MATCH.`
          : `Câu này dùng hàm mảng động chỉ có ở Excel 365 (${list}); trên Excel ${version} có thể bỏ qua nếu thi chuẩn MOS ${version}.`,
        noteEn: hasAutoEquivalent
          ? `MOS ${version} lacks ${list}: the auto-grader accepts VLOOKUP / HLOOKUP / INDEX+MATCH equivalents.`
          : `Uses Excel 365 dynamic array function(s) (${list}); skip if practicing strictly on Excel ${version}.`,
      };
    }

    if (version === '2016') {
      const f2019Eq = matchTokens(text, EXCEL_2019_EQUIV);
      const f2019Feat = matchTokens(text, EXCEL_2019_FEATURES);
      const all2019 = [...f2019Eq, ...f2019Feat];
      if (all2019.length > 0) {
        const hasAutoEquivalent = f2019Feat.length === 0 && f2019Eq.length > 0;
        const list = all2019.join(', ');
        return {
          minVersion: '2019',
          features: all2019,
          hasAutoEquivalent,
          noteVi: hasAutoEquivalent
            ? `Trên Excel 2016 chưa có ${list}: máy chấm tự động chấp nhận IF lồng, CONCATENATE hoặc MAX/MIN tương đương.`
            : `Tính năng ${list} có từ Office 2019/365; bản MOS 2016 không thi mục này.`,
          noteEn: hasAutoEquivalent
            ? `Excel 2016 lacks ${list}: the auto-grader accepts nested IF, CONCATENATE, or MAX/MIN equivalents.`
            : `${list} requires Office 2019+; not tested on MOS 2016.`,
        };
      }
    }
    return null;
  }

  if (version === '2016') {
    const f365 = matchTokens(text, OFFICE_365_FEATURES);
    if (f365.length > 0) {
      const list = f365.join(', ');
      return {
        minVersion: '365',
        features: f365,
        hasAutoEquivalent: false,
        noteVi: `Tính năng ${list} chỉ có trên Office 365; đề MOS 2016 không thi mục này.`,
        noteEn: `${list} requires Office 365; not tested on MOS 2016.`,
      };
    }
    const f2019 = matchTokens(text, OFFICE_2019_FEATURES);
    if (f2019.length > 0) {
      const list = f2019.join(', ');
      return {
        minVersion: '2019',
        features: f2019,
        hasAutoEquivalent: false,
        noteVi: `Tính năng ${list} có từ Office 2019/365; nếu dùng Office 2016 có thể bỏ qua câu này.`,
        noteEn: `${list} requires Office 2019/365; can be skipped on Office 2016.`,
      };
    }
  }

  return null;
}
