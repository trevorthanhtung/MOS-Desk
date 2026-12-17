import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openNativeDialog, save as saveNativeDialog } from '@tauri-apps/plugin-dialog';

export type MosVersion = '2016' | '2019' | '365';
export type MosSubject = 'word' | 'excel' | 'powerpoint';

export interface EnvironmentInfo {
  hasWord: boolean;
  hasExcel: boolean;
  hasPowerpoint: boolean;
  hasUnrar: boolean;
  listSeparator: string;
  usesMetricUnits: boolean;
  officeUiLang: string;
  workspaceDir: string;
  detectedVaultDir: string | null;
}

export interface OfficeAppHealth {
  subject: MosSubject;
  installed: boolean;
  comVerified: boolean;
  running: boolean;
  version: string;
  detail: string;
}

export interface OfficeHealthReport {
  word: OfficeAppHealth;
  excel: OfficeAppHealth;
  powerpoint: OfficeAppHealth;
}

export interface SplitSnapResult {
  docked: boolean;
  officeSnapped: boolean;
  workWidth: number;
  workHeight: number;
  topHeight: number;
  dockHeight: number;
}

export interface ComSaveResult {
  saved: boolean;
  closed: boolean;
  detail: string;
}

export interface ComFocusResult {
  focused: boolean;
  sheetName: string;
  detail: string;
}

export interface TaskGradeResult {
  taskId: string;
  domainId: string;
  passed: boolean;
  points: number;
  maxPoints: number;
  detailVi: string;
  detailEn: string;
}

export interface DomainScoreBreakdown {
  domainId: string;
  nameVi: string;
  nameEn: string;
  passedTasks: number;
  totalTasks: number;
  percent: number;
}

export interface ProjectGradeReport {
  projectId: string;
  filePath: string;
  score: number;
  passingScore: number;
  passed: boolean;
  passedTasks: number;
  totalTasks: number;
  gradedAt: string;
  tasks: TaskGradeResult[];
  domains: DomainScoreBreakdown[];
}

export interface ExamGradeItemInput {
  projectId: string;
  filePath: string;
}

export interface FullExamGradeReport {
  subject: MosSubject;
  score: number;
  passingScore: number;
  passed: boolean;
  passedTasks: number;
  totalTasks: number;
  gradedAt: string;
  projects: ProjectGradeReport[];
  domains: DomainScoreBreakdown[];
}

export interface ExpectedCheckSpec {
  checkType: string;
  desc: string;
  sheet: string | null;
  cell: string | null;
  range: string | null;
  name: string | null;
  slide: number | null;
  rows: number | null;
  cols: number | null;
  formulaTokens: string[];
  expectedTokens: string[];
  colorFamily: string | null;
  legendPos: string | null;
  chartType: string | null;
  extraBadges: string[];
}

export interface TaskExpectedSpec {
  projectId: string;
  taskId: string;
  subject: string;
  domainId: string;
  checks: ExpectedCheckSpec[];
  solutionFilePath: string | null;
}

export interface VaultItem {
  id: string;
  subject: MosSubject;
  category: 'theory_vi' | 'theory_en' | 'practice_standard' | 'practice_clc' | 'practice_advanced';
  name: string;
  path: string;
  ext: string;
  sizeKb: number;
}

export interface VaultScanResult {
  rootDir: string | null;
  items: VaultItem[];
}

export interface ExtractedFile {
  name: string;
  path: string;
  ext: string;
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getEnvironmentInfo(): Promise<EnvironmentInfo> {
  if (!isTauriDesktop()) {
    return {
      hasWord: false,
      hasExcel: false,
      hasPowerpoint: false,
      hasUnrar: true,
      listSeparator: ',',
      usesMetricUnits: false,
      officeUiLang: '',
      workspaceDir: 'Browser Preview Mode',
      detectedVaultDir: null,
    };
  }
  return invoke<EnvironmentInfo>('get_environment_info');
}

export async function checkOfficeHealth(): Promise<OfficeHealthReport | null> {
  if (!isTauriDesktop()) return null;
  return invoke<OfficeHealthReport>('check_office_health');
}

export async function setExamDockMode(
  docked: boolean,
  subject?: MosSubject,
  titleHint?: string
): Promise<SplitSnapResult | null> {
  if (!isTauriDesktop()) return null;
  return invoke<SplitSnapResult>('set_exam_dock_mode', {
    docked,
    subject: subject ?? null,
    titleHint: titleHint ?? null,
  });
}

export async function snapOfficeSplit(
  subject: MosSubject,
  titleHint?: string
): Promise<SplitSnapResult | null> {
  if (!isTauriDesktop()) return null;
  return invoke<SplitSnapResult>('snap_office_split', {
    subject,
    titleHint: titleHint ?? null,
  });
}

export interface PrepareProjectOptions {
  sourceZip?: string;
  extraFiles?: string[];
  useProjectSubdir?: boolean;
}

export async function prepareAndOpenProject(
  projectId: string,
  subject: MosSubject,
  templateFilename: string,
  reset: boolean,
  autoSplit: boolean,
  options?: PrepareProjectOptions
): Promise<string> {
  if (!isTauriDesktop()) {
    throw new Error('Desktop app required to launch Microsoft Office directly.');
  }
  return invoke<string>('prepare_and_open_project', {
    projectId,
    subject,
    templateFilename,
    reset,
    autoSplit,
    sourceZip: options?.sourceZip ?? null,
    extraFiles: options?.extraFiles ?? null,
    useProjectSubdir: options?.useProjectSubdir ?? false,
  });
}

export async function saveOfficeViaCom(
  subject: MosSubject,
  filePath: string,
  closeAfter: boolean
): Promise<ComSaveResult> {
  if (!isTauriDesktop()) {
    return { saved: false, closed: false, detail: 'Browser preview' };
  }
  return invoke<ComSaveResult>('save_office_via_com', {
    subject,
    filePath,
    closeAfter,
  });
}

export async function focusExcelSheet(
  filePath: string,
  sheetName: string
): Promise<ComFocusResult> {
  if (!isTauriDesktop()) {
    return { focused: false, sheetName, detail: 'Browser preview' };
  }
  return invoke<ComFocusResult>('focus_excel_sheet', {
    filePath,
    sheetName,
  });
}

export async function getProjectWorkingPath(
  projectId: string,
  templateFilename: string,
  useProjectSubdir?: boolean
): Promise<string> {
  if (!isTauriDesktop()) return templateFilename;
  return invoke<string>('get_project_working_path', {
    projectId,
    templateFilename,
    useProjectSubdir: useProjectSubdir ?? false,
  });
}

export async function gradeSingleTaskFile(
  projectId: string,
  taskId: string,
  subject: MosSubject,
  filePath: string
): Promise<TaskGradeResult> {
  if (!isTauriDesktop()) {
    throw new Error('Desktop app required to grade local Office files.');
  }
  return invoke<TaskGradeResult>('grade_single_task_file', {
    projectId,
    taskId,
    subject,
    filePath,
  });
}

export async function gradeProjectFile(
  projectId: string,
  subject: MosSubject,
  filePath: string
): Promise<ProjectGradeReport> {
  if (!isTauriDesktop()) {
    throw new Error('Desktop app required to grade local Office files.');
  }
  return invoke<ProjectGradeReport>('grade_project_file', {
    projectId,
    subject,
    filePath,
  });
}

export async function gradeFullMockExam(
  subject: MosSubject,
  items: ExamGradeItemInput[],
  closeAfter: boolean
): Promise<FullExamGradeReport> {
  if (!isTauriDesktop()) {
    throw new Error('Desktop app required to grade Full Mock Exams.');
  }
  return invoke<FullExamGradeReport>('grade_full_mock_exam', {
    subject,
    items,
    closeAfter,
  });
}

export async function closeOfficeSession(
  subject: MosSubject,
  filenames: string[]
): Promise<ComSaveResult> {
  if (!isTauriDesktop()) {
    return { saved: false, closed: false, detail: 'Browser preview mode' };
  }
  return invoke<ComSaveResult>('close_office_session', { subject, filenames });
}

export async function openWorkspaceFolder(): Promise<void> {
  if (!isTauriDesktop()) return;
  await invoke('open_workspace_folder');
}

export async function openProjectFolder(projectId: string): Promise<void> {
  if (!isTauriDesktop()) return;
  await invoke('open_project_folder', { projectId });
}

export async function scanLocalVault(customRoot?: string): Promise<VaultScanResult> {
  if (!isTauriDesktop()) {
    return { rootDir: null, items: [] };
  }
  return invoke<VaultScanResult>('scan_local_vault', {
    customRoot: customRoot || null,
  });
}

export async function pickVaultDirectory(title?: string): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  const selected = await openNativeDialog({
    directory: true,
    multiple: false,
    title: title ?? 'Select MOS Study Folder',
  });
  return typeof selected === 'string' && selected.trim() ? selected : null;
}

export async function openLocalFile(filePath: string): Promise<void> {
  if (!isTauriDesktop()) return;
  await invoke('open_local_file', { filePath });
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriDesktop()) {
    await invoke('open_external_url', { url });
    return;
  }
  if (url.startsWith('mailto:')) {
    window.location.href = url;
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function extractAndListRar(rarPath: string): Promise<ExtractedFile[]> {
  if (!isTauriDesktop()) return [];
  return invoke<ExtractedFile[]>('extract_and_list_rar', { rarPath });
}

export async function getTaskExpectedSpec(
  projectId: string,
  taskId: string
): Promise<TaskExpectedSpec | null> {
  if (!isTauriDesktop()) return null;
  return invoke<TaskExpectedSpec | null>('get_task_expected_spec', {
    projectId,
    taskId,
  });
}

export async function loadUserStateNative(): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  return invoke<string | null>('load_user_state');
}

export async function saveUserStateNative(stateJson: string): Promise<void> {
  if (!isTauriDesktop()) return;
  await invoke('save_user_state', { stateJson });
}

export async function exportProgressJsonNative(
  stateJson: string,
  defaultFilename: string
): Promise<'saved' | 'cancelled'> {
  if (!isTauriDesktop()) {
    const blob = new Blob([stateJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = defaultFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'saved';
  }
  const selected = await saveNativeDialog({
    defaultPath: defaultFilename,
    filters: [{ name: 'MOS Desk Backup', extensions: ['json'] }],
  });
  if (!selected) return 'cancelled';
  await invoke('export_progress_file', { filePath: selected, stateJson });
  return 'saved';
}

export async function importProgressJsonNative(): Promise<string | null> {
  if (!isTauriDesktop()) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      let settled = false;
      const done = (val: string | null) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          done(null);
          return;
        }
        try {
          done(await file.text());
        } catch {
          done(null);
        }
      };
      input.oncancel = () => done(null);
      input.click();
    });
  }
  const selected = await openNativeDialog({
    multiple: false,
    directory: false,
    filters: [{ name: 'MOS Desk Backup', extensions: ['json'] }],
  });
  if (typeof selected !== 'string' || !selected) return null;
  return invoke<string>('import_progress_file', { filePath: selected });
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  downloadUrl: string;
  notesVi: string;
  notesEn: string;
  sha256?: string | null;
}

export async function checkForUpdate(manifestUrl?: string): Promise<UpdateCheckResult> {
  if (!isTauriDesktop()) {
    throw new Error('Desktop app required to check for updates.');
  }
  return invoke<UpdateCheckResult>('check_for_update', {
    manifestUrl: manifestUrl?.trim() ? manifestUrl.trim() : null,
  });
}

export async function downloadAndRunUpdate(
  downloadUrl: string,
  expectedSha256?: string | null
): Promise<void> {
  if (!isTauriDesktop()) {
    throw new Error('Desktop app required to install updates.');
  }
  await invoke('download_and_run_update', {
    downloadUrl,
    expectedSha256: expectedSha256 ?? null,
  });
}

export async function minimizeAppWindow(): Promise<void> {
  if (!isTauriDesktop()) return;
  await getCurrentWindow().minimize();
}

export async function toggleMaximizeAppWindow(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  const win = getCurrentWindow();
  await win.toggleMaximize();
  return win.isMaximized();
}

export async function closeAppWindow(): Promise<void> {
  if (!isTauriDesktop()) return;
  await getCurrentWindow().close();
}

export async function isAppWindowMaximized(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  return getCurrentWindow().isMaximized();
}

export async function subscribeWindowMaximized(
  onChange: (maximized: boolean) => void
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  const win = getCurrentWindow();
  onChange(await win.isMaximized().catch(() => false));
  return win.onResized(async () => {
    onChange(await win.isMaximized().catch(() => false));
  });
}

export async function subscribeWindowCloseRequested(
  onClose: () => Promise<void> | void
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  const win = getCurrentWindow();
  let handled = false;
  return win.onCloseRequested(async () => {
    if (handled) return;
    handled = true;
    try {
      await Promise.race([
        Promise.resolve(onClose()),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
      ]);
    } catch {
      // Never block window destruction on close cleanup errors
    }
  });
}
