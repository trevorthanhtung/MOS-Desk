import { useEffect, useRef, useState } from 'react';
import { dictionaries, LanguageContext, type Language } from './locales';
import {
  checkForUpdate,
  closeOfficeSession,
  focusExcelSheet,
  getEnvironmentInfo,
  getProjectWorkingPath,
  gradeFullMockExam,
  gradeProjectFile,
  gradeSingleTaskFile,
  isTauriDesktop,
  openProjectFolder,
  prepareAndOpenProject,
  saveOfficeViaCom,
  setExamDockMode,
  snapOfficeSplit,
  subscribeWindowCloseRequested,
  type EnvironmentInfo,
  type FullExamGradeReport,
  type MosSubject,
  type MosVersion,
  type ProjectGradeReport,
  type TaskGradeResult,
  type UpdateCheckResult,
} from './lib/tauri';
import type { StoredFsrsCard } from './lib/fsrs';
import {
  applyTaskGradeOutcomes,
  loadProgress,
  loadProgressSync,
  persistProgress,
  resetAllProgress,
  type SavedExamDraft,
  type ScoreHistoryEntry,
  type UserProgressState,
} from './lib/storage';
import {
  buildCustomMockProjects,
  OFFICIAL_DOMAINS,
  rebuildDomainStatsFromHistory,
} from './lib/examAnalytics';
import {
  EXAM_PROJECTS,
  FULL_MOCK_EXAMS,
  isPackAvailableForVersion,
  type ExamProject,
  type FullMockExamPack,
} from './data/exams';
import { Sidebar, type NavTab } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { CurriculumView } from './components/CurriculumView';
import { ExamCenterView } from './components/ExamCenterView';
import { ExamDockBar } from './components/ExamDockBar';
import { ExamLanguageModal } from './components/ExamLanguageModal';
import { QuickDrillView, type DrillSubTab } from './components/QuickDrillView';
import { TrustCenterView } from './components/TrustCenterView';
import { DashboardSkeleton } from './components/Skeletons';
import { AnalyticsView } from './components/AnalyticsView';

const THEME_KEY = 'mos_studio_theme';
const LANG_KEY = 'mos_studio_lang';
const EXAM_LANG_KEY = 'mos_studio_exam_lang';
const PROMPT_SIZE_KEY = 'mos_studio_prompt_size';
const PROMPT_FONT_SIZES = [13, 14.5, 16, 18] as const;

interface PendingSessionStart {
  projects: ExamProject[];
  isFullExam: boolean;
  durationMinutes: number;
  targetMode: 'training' | 'testing';
  targetSubject: MosSubject;
  switchToExamTab?: boolean;
  initialTaskIdx?: number;
  packMeta?: { id: string | null; titleVi: string; titleEn: string } | null;
}

export interface OfficeActivity {
  kind: 'launching' | 'switching' | 'resetting' | 'grading' | 'gradingFull';
  subject: MosSubject;
  projectLabel?: string;
  autoSplit?: boolean;
}

export default function App() {
  // Language state
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem(LANG_KEY);
    return saved === 'en' ? 'en' : 'vi';
  });
  const setLang = (next: Language) => {
    setLangState(next);
    localStorage.setItem(LANG_KEY, next);
  };

  // Exam session language (independent from app UI language, matching IIG/Certiport)
  const [examLang, setExamLangState] = useState<Language>(() => {
    const saved = localStorage.getItem(EXAM_LANG_KEY);
    if (saved === 'en' || saved === 'vi') return saved;
    const appSaved = localStorage.getItem(LANG_KEY);
    return appSaved === 'en' ? 'en' : 'vi';
  });
  const setExamLang = (next: Language) => {
    setExamLangState(next);
    localStorage.setItem(EXAM_LANG_KEY, next);
  };
  const [pendingSessionStart, setPendingSessionStart] = useState<PendingSessionStart | null>(null);

  // Theme state (Light mode by default unless explicitly saved)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(THEME_KEY, theme);
    const id = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
    return () => {
      window.cancelAnimationFrame(id);
      root.classList.remove('theme-switching');
    };
  }, [theme]);

  // Global navigation & filters
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [drillSubTab, setDrillSubTab] = useState<DrillSubTab>('sim');
  const [version, setVersion] = useState<MosVersion>('2016');
  const [subjectFilter, setSubjectFilter] = useState<MosSubject | 'all'>('all');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Environment & Progress
  const [envInfo, setEnvInfo] = useState<EnvironmentInfo>({
    appVersion: '1.0.1',
    hasWord: false,
    hasExcel: false,
    hasPowerpoint: false,
    hasUnrar: true,
    listSeparator: ',',
    usesMetricUnits: false,
    officeUiLang: '',
    workspaceDir: '',
    detectedVaultDir: null,
  });
  const [envReady, setEnvReady] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    'appearance' | 'data' | 'privacy' | 'terms' | null
  >(null);
  const [progress, setProgress] = useState<UserProgressState>(loadProgressSync);
  const progressRef = useRef(progress);
  progressRef.current = progress;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getEnvironmentInfo()
        .then((info) => {
          if (!cancelled) setEnvInfo(info);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setEnvReady(true);
        }),
      loadProgress()
        .then((p) => {
          if (!cancelled) {
            progressRef.current = p;
            setProgress(p);
          }
        })
        .catch(() => {}),
      new Promise<void>((resolve) => window.setTimeout(resolve, 320)),
    ]).finally(() => {
      if (!cancelled) setInitialLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkForUpdate()
        .then((res) => {
          if (!cancelled) setUpdateInfo(res);
        })
        .catch(() => {});
    }, 3500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const updateProgress = (next: UserProgressState) => {
    progressRef.current = next;
    setProgress(next);
    persistProgress(next);
  };

  // Active IIG Exam Session State (supports both Single Project & 5-Project Full Mock Exam!)
  const [sessionProjects, setSessionProjects] = useState<ExamProject[]>([]);
  const [currentProjectIdx, setCurrentProjectIdx] = useState(0);
  const [isFullExam, setIsFullExam] = useState(false);
  const [examMode, setExamMode] = useState<'training' | 'testing'>('training');
  const [isDocked, setIsDocked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(50 * 60);
  const [timerPaused, setTimerPaused] = useState(false);
  const [promptSizeIdx, setPromptSizeIdx] = useState<number>(() => {
    const saved = Number(localStorage.getItem(PROMPT_SIZE_KEY));
    if (Number.isInteger(saved) && saved >= 0 && saved < PROMPT_FONT_SIZES.length) {
      return saved;
    }
    return 1;
  });
  const autoSubmittedRef = useRef(false);
  const [examTaskTab, setExamTaskTab] = useState<'overview' | number>(0);
  const [completedTasks, setCompletedTasks] = useState<Record<string, boolean>>({});
  const [flaggedTasks, setFlaggedTasks] = useState<Record<string, boolean>>({});
  const [projectSeconds, setProjectSeconds] = useState<Record<string, number>>({});
  const projectSecondsRef = useRef<Record<string, number>>({});
  projectSecondsRef.current = projectSeconds;
  const [showHint, setShowHint] = useState(false);
  const [workingPaths, setWorkingPaths] = useState<Record<string, string>>({});
  const [grading, setGrading] = useState(false);
  const [checkingTask, setCheckingTask] = useState(false);
  const [projectReports, setProjectReports] = useState<Record<string, ProjectGradeReport>>({});
  const [taskResults, setTaskResults] = useState<Record<string, TaskGradeResult>>({});
  const [fullExamReport, setFullExamReport] = useState<FullExamGradeReport | null>(null);
  const [examStatusMsg, setExamStatusMsg] = useState<string | null>(null);
  const [activePackMeta, setActivePackMeta] = useState<{
    id: string | null;
    titleVi: string;
    titleEn: string;
  } | null>(null);
  const [examBankInitialTab, setExamBankInitialTab] = useState<
    'all' | 'gmetrix' | 'sheetdrill' | 'mistakes' | null
  >(null);
  const [officeActivity, setOfficeActivity] = useState<OfficeActivity | null>(null);

  const activeProject = sessionProjects[currentProjectIdx] ?? null;
  const activeProjectIdRef = useRef<string | null>(null);
  activeProjectIdRef.current = activeProject?.id ?? null;
  const promptFontSize = PROMPT_FONT_SIZES[promptSizeIdx];
  const canDecreaseFont = promptSizeIdx > 0;
  const canIncreaseFont = promptSizeIdx < PROMPT_FONT_SIZES.length - 1;

  const adjustPromptSize = (delta: -1 | 1) => {
    setPromptSizeIdx((prev) => {
      const next = Math.min(PROMPT_FONT_SIZES.length - 1, Math.max(0, prev + delta));
      localStorage.setItem(PROMPT_SIZE_KEY, String(next));
      return next;
    });
  };

  // Countdown timer + silent per-project elapsed tracker
  const singleProjectGraded =
    !isFullExam && Boolean(activeProject && projectReports[activeProject.id]);
  useEffect(() => {
    if (sessionProjects.length === 0 || fullExamReport || singleProjectGraded) return;
    if (examMode === 'training' && timerPaused) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
      const pid = activeProjectIdRef.current;
      if (pid) {
        setProjectSeconds((prev) => ({
          ...prev,
          [pid]: (prev[pid] ?? 0) + 1,
        }));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [sessionProjects.length, fullExamReport, singleProjectGraded, examMode, timerPaused]);

  const windowTitleHintForProject = (project: ExamProject): string => {
    const base =
      project.templateFilename.split('/').pop() ?? project.templateFilename;
    const raw = project.useProjectSubdir ? base : `${project.id}_${base}`;
    return raw.replace(/\.[^.]+$/, '');
  };

  const launchProjectInOffice = async (
    project: ExamProject,
    reset: boolean,
    autoSplit: boolean,
    kindOverride?: 'launching' | 'switching' | 'resetting',
    projectLabel?: string
  ) => {
    const wasDocked = isDocked;
    setExamStatusMsg(null);
    setOfficeActivity({
      kind: kindOverride ?? (reset ? 'resetting' : 'launching'),
      subject: project.subject,
      projectLabel,
      autoSplit,
    });
    if (autoSplit && isTauriDesktop()) {
      setIsDocked(true);
    }
    try {
      const path = await prepareAndOpenProject(
        project.id,
        project.subject,
        project.templateFilename,
        reset,
        autoSplit,
        {
          sourceZip: project.sourceZip,
          extraFiles: project.extraFiles,
          useProjectSubdir: project.useProjectSubdir,
        }
      );
      setWorkingPaths((prev) => ({ ...prev, [project.id]: path }));
      if (autoSplit) {
        setIsDocked(true);
      }
      if (reset) {
        setProjectReports((prev) => {
          const next = { ...prev };
          delete next[project.id];
          return next;
        });
        setTaskResults((prev) => {
          const next = { ...prev };
          for (const tk of project.tasks) {
            delete next[tk.id];
          }
          return next;
        });
      }
    } catch (err) {
      if (autoSplit && !wasDocked) {
        setIsDocked(false);
      }
      setExamStatusMsg(String(err));
    } finally {
      setOfficeActivity(null);
    }
  };

  const startSession = async (
    projects: ExamProject[],
    fullExam: boolean,
    durationMinutes: number,
    options?: {
      initialTaskIdx?: number;
      packMeta?: { id: string | null; titleVi: string; titleEn: string } | null;
    }
  ) => {
    setSessionProjects(projects);
    setCurrentProjectIdx(0);
    setIsFullExam(fullExam);
    setActivePackMeta(options?.packMeta ?? null);
    setSecondsLeft(durationMinutes * 60);
    setTimerPaused(false);
    autoSubmittedRef.current = false;
    setExamTaskTab(options?.initialTaskIdx ?? 0);
    setCompletedTasks({});
    setFlaggedTasks({});
    setProjectSeconds({});
    setShowHint(false);
    setProjectReports({});
    setTaskResults({});
    setFullExamReport(null);
    setExamStatusMsg(null);

    const pathMap: Record<string, string> = {};
    for (const p of projects) {
      pathMap[p.id] = await getProjectWorkingPath(
        p.id,
        p.templateFilename,
        p.useProjectSubdir
      );
    }
    setWorkingPaths(pathMap);

    // On Windows desktop, automatically launch Project 1 in Office & Win32 Auto-Split like GMetrix!
    if (isTauriDesktop() && projects[0]) {
      await launchProjectInOffice(projects[0], fullExam, true, 'launching');
    }
  };

  const buildCurrentDraft = (): SavedExamDraft | null => {
    if (sessionProjects.length === 0 || fullExamReport) return null;
    const first = sessionProjects[0];
    return {
      packId: activePackMeta?.id ?? first.packId ?? null,
      titleVi: activePackMeta?.titleVi ?? first.titleVi,
      titleEn: activePackMeta?.titleEn ?? first.titleEn,
      subject: first.subject,
      projectIds: sessionProjects.map((p) => p.id),
      isFullExam,
      examMode,
      examLang,
      currentProjectIdx,
      currentTaskIdx: typeof examTaskTab === 'number' ? examTaskTab : 0,
      secondsLeft,
      completedTasks,
      flaggedTasks,
      workingPaths,
      projectSeconds,
      savedAt: new Date().toISOString(),
    };
  };

  const buildCurrentDraftRef = useRef<() => SavedExamDraft | null>(() => null);
  buildCurrentDraftRef.current = buildCurrentDraft;

  const activeSessionCloseRef = useRef<{ subject: MosSubject; files: string[] } | null>(null);
  activeSessionCloseRef.current =
    sessionProjects.length > 0 && !fullExamReport
      ? {
          subject: sessionProjects[0].subject,
          files: sessionProjects.map((p) => workingPaths[p.id] || p.templateFilename),
        }
      : null;

  // Auto-save exam draft every 30s cleanly using refs (not reset every 1s tick)
  const hasActiveExamSession = sessionProjects.length > 0 && !fullExamReport;
  useEffect(() => {
    if (!hasActiveExamSession) return;
    const id = window.setInterval(() => {
      const draft = buildCurrentDraftRef.current();
      if (draft) {
        updateProgress({ ...progressRef.current, savedExamDraft: draft });
      }
    }, 30000);
    return () => window.clearInterval(id);
  }, [hasActiveExamSession]);

  // Auto-save draft & close Office session cleanly when closing via X / Alt+F4
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let active = true;

    subscribeWindowCloseRequested(async () => {
      const draft = buildCurrentDraftRef.current();
      if (draft) {
        const nextState = { ...progressRef.current, savedExamDraft: draft };
        progressRef.current = nextState;
        try {
          localStorage.setItem('mos_studio_progress_v1', JSON.stringify(nextState));
        } catch {
          // Ignore quota error
        }
        await persistProgress(nextState);
      }
      const closeTarget = activeSessionCloseRef.current;
      if (closeTarget) {
        await Promise.race([
          closeOfficeSession(closeTarget.subject, closeTarget.files).catch(() => {}),
          new Promise<void>((resolve) => window.setTimeout(resolve, 900)),
        ]);
      }
    })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch(() => {});

    const onBeforeUnload = () => {
      const draft = buildCurrentDraftRef.current();
      if (draft) {
        const nextState = { ...progressRef.current, savedExamDraft: draft };
        try {
          localStorage.setItem('mos_studio_progress_v1', JSON.stringify(nextState));
        } catch {
          // Ignore quota error
        }
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      active = false;
      if (unlisten) unlisten();
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  const handleConfirmStartSession = async (chosenLang: Language) => {
    const req = pendingSessionStart;
    if (!req) return;
    setPendingSessionStart(null);
    setExamLang(chosenLang);
    setExamMode(req.targetMode);
    setSubjectFilter(req.targetSubject);
    if (req.switchToExamTab) {
      setActiveTab('exam');
    }
    await startSession(req.projects, req.isFullExam, req.durationMinutes, {
      initialTaskIdx: req.initialTaskIdx,
      packMeta: req.packMeta,
    });
  };

  const handleStartFullExam = (pack: FullMockExamPack) => {
    const projects = pack.projectIds
      .map((id) => EXAM_PROJECTS.find((p) => p.id === id))
      .filter((p): p is ExamProject => Boolean(p));
    if (projects.length === 0) return;
    setPendingSessionStart({
      projects,
      isFullExam: true,
      durationMinutes: pack.durationMinutes,
      targetMode: examMode,
      targetSubject: pack.subject,
      packMeta: { id: pack.id, titleVi: pack.titleVi, titleEn: pack.titleEn },
    });
  };

  const handleStartCustomSession = (
    projects: ExamProject[],
    opts: {
      isFullExam: boolean;
      examMode?: 'training' | 'testing';
      initialTaskIdx?: number;
      titleVi?: string;
      titleEn?: string;
    }
  ) => {
    if (projects.length === 0) return;
    const totalMins = opts.isFullExam
      ? Math.min(60, Math.max(20, projects.length * 8))
      : projects[0].durationMinutes;
    setPendingSessionStart({
      projects,
      isFullExam: opts.isFullExam,
      durationMinutes: totalMins,
      targetMode: opts.examMode ?? examMode,
      targetSubject: projects[0].subject,
      switchToExamTab: true,
      initialTaskIdx: opts.initialTaskIdx ?? 0,
      packMeta: opts.titleVi
        ? { id: null, titleVi: opts.titleVi, titleEn: opts.titleEn ?? opts.titleVi }
        : null,
    });
  };

  const handleStartDomainDrill = (subject: MosSubject, domainId: string) => {
    const picks = buildCustomMockProjects(subject, 'domain', {
      count: 5,
      version,
      targetDomainId: domainId,
      missedTasks: progressRef.current.missedTasks,
      domainStats: progressRef.current.domainStats,
    });
    if (picks.length === 0) return;
    const domMeta = OFFICIAL_DOMAINS.find((d) => d.domainId === domainId);
    handleStartCustomSession(picks, {
      isFullExam: picks.length > 1,
      examMode: 'training',
      titleVi: `Luyện ${domMeta?.nameVi ?? domainId}`,
      titleEn: `Domain Drill - ${domMeta?.nameEn ?? domainId}`,
    });
  };

  const handleResumeSavedDraft = async () => {
    const draft = progressRef.current.savedExamDraft;
    if (!draft) return;
    const restoredProjects = draft.projectIds
      .map((id) => EXAM_PROJECTS.find((p) => p.id === id))
      .filter((p): p is ExamProject => Boolean(p));
    if (restoredProjects.length === 0) {
      updateProgress({ ...progressRef.current, savedExamDraft: null });
      return;
    }
    const safeProjIdx = Math.min(
      Math.max(0, draft.currentProjectIdx),
      restoredProjects.length - 1
    );
    setExamMode(draft.examMode);
    if (draft.examLang === 'vi' || draft.examLang === 'en') {
      setExamLang(draft.examLang);
    }
    setSubjectFilter(draft.subject);
    setActiveTab('exam');
    setSessionProjects(restoredProjects);
    setCurrentProjectIdx(safeProjIdx);
    setIsFullExam(draft.isFullExam);
    setActivePackMeta({ id: draft.packId, titleVi: draft.titleVi, titleEn: draft.titleEn });
    setSecondsLeft(Math.max(60, draft.secondsLeft));
    setTimerPaused(false);
    autoSubmittedRef.current = false;
    setExamTaskTab(draft.currentTaskIdx ?? 0);
    setCompletedTasks(draft.completedTasks ?? {});
    setFlaggedTasks(draft.flaggedTasks ?? {});
    setProjectSeconds(draft.projectSeconds ?? {});
    const resolvedPaths: Record<string, string> = {};
    for (const p of restoredProjects) {
      resolvedPaths[p.id] = await getProjectWorkingPath(
        p.id,
        p.templateFilename,
        p.useProjectSubdir
      );
    }
    setWorkingPaths(resolvedPaths);
    setShowHint(false);
    setProjectReports({});
    setTaskResults({});
    setFullExamReport(null);
    setExamStatusMsg(null);

    if (isTauriDesktop() && restoredProjects[safeProjIdx]) {
      await launchProjectInOffice(restoredProjects[safeProjIdx], false, true, 'launching');
    }
  };

  const handleDiscardSavedDraft = () => {
    updateProgress({ ...progressRef.current, savedExamDraft: null });
  };

  const handleDismissMistake = (taskId: string) => {
    const nextMissed = { ...(progressRef.current.missedTasks ?? {}) };
    delete nextMissed[taskId];
    updateProgress({ ...progressRef.current, missedTasks: nextMissed });
  };

  const handleQuickStartMock = (subject: MosSubject) => {
    const pack =
      FULL_MOCK_EXAMS.find(
        (p) =>
          p.subject === subject &&
          isPackAvailableForVersion(p, version) &&
          p.gradingMode !== 'guided'
      ) ??
      FULL_MOCK_EXAMS.find(
        (p) => p.subject === subject && isPackAvailableForVersion(p, version)
      );
    if (!pack) {
      setActiveTab('exam');
      return;
    }
    const projects = pack.projectIds
      .map((id) => EXAM_PROJECTS.find((p) => p.id === id))
      .filter((p): p is ExamProject => Boolean(p));
    if (projects.length === 0) return;
    setPendingSessionStart({
      projects,
      isFullExam: true,
      durationMinutes: pack.durationMinutes,
      targetMode: 'testing',
      targetSubject: subject,
      switchToExamTab: true,
      packMeta: { id: pack.id, titleVi: pack.titleVi, titleEn: pack.titleEn },
    });
  };

  const handleStartSingleProject = (project: ExamProject) => {
    setPendingSessionStart({
      projects: [project],
      isFullExam: false,
      durationMinutes: project.durationMinutes,
      targetMode: examMode,
      targetSubject: project.subject,
    });
  };

  const handleSwitchProject = async (nextIdx: number, targetTaskIdx: number = 0) => {
    if (nextIdx < 0 || nextIdx >= sessionProjects.length || officeActivity) return;
    const prevProject = sessionProjects[currentProjectIdx];
    const nextProject = sessionProjects[nextIdx];
    const nextLabel = `Project ${nextIdx + 1}`;

    // Silently auto-save & close previous Office file via COM before opening next Project!
    if (isTauriDesktop() && prevProject && prevProject.id !== nextProject.id) {
      setOfficeActivity({
        kind: 'switching',
        subject: nextProject.subject,
        projectLabel: nextLabel,
        autoSplit: isDocked,
      });
      const prevPath = workingPaths[prevProject.id];
      if (prevPath) {
        await saveOfficeViaCom(prevProject.subject, prevPath, true).catch(() => {});
      }
    }

    setCurrentProjectIdx(nextIdx);
    setExamTaskTab(targetTaskIdx);
    setShowHint(false);
    setExamStatusMsg(null);

    if (isTauriDesktop()) {
      await launchProjectInOffice(nextProject, false, isDocked, 'switching', nextLabel);
    } else {
      setOfficeActivity(null);
    }
  };

  const handleResnapOffice = async () => {
    if (!activeProject) return;
    const stem = windowTitleHintForProject(activeProject);
    await snapOfficeSplit(activeProject.subject, stem).catch(() => null);
  };

  const handleDockToggle = async (docked: boolean) => {
    setIsDocked(docked);
    try {
      const stem = activeProject ? windowTitleHintForProject(activeProject) : undefined;
      await setExamDockMode(docked, activeProject?.subject, stem);
    } catch {
      // Ignore outside desktop
    }
  };

  const handleOpenProjectFolder = async () => {
    if (!activeProject) return;
    await openProjectFolder(activeProject.id).catch(() => {});
  };

  const recordScoreInHistory = (
    projectId: string,
    title: string,
    subject: MosSubject,
    score: number,
    passed: boolean,
    passedTasks: number,
    totalTasks: number,
    gradedAt: string,
    details?: {
      singleReport?: ProjectGradeReport;
      fullReport?: FullExamGradeReport;
      projectDurationsSec?: Record<string, number>;
      clearDraft?: boolean;
    }
  ) => {
    let curState = progressRef.current;
    const reportsToApply = details?.fullReport
      ? details.fullReport.projects
      : details?.singleReport
        ? [details.singleReport]
        : [];
    const nextPassedSet = new Set<string>(curState.passedProjectIds ?? []);
    for (const rep of reportsToApply) {
      if (rep.passed || rep.score >= 700) {
        nextPassedSet.add(rep.projectId);
      }
      const outcomes = applyTaskGradeOutcomes(curState, subject, rep.projectId, rep.tasks, gradedAt);
      curState = {
        ...curState,
        missedTasks: outcomes.missedTasks,
        domainStats: outcomes.domainStats,
      };
    }
    if (reportsToApply.length === 0 && (passed || score >= 700)) {
      const matchedPack = FULL_MOCK_EXAMS.find((m) => m.id === projectId);
      if (matchedPack) {
        for (const pid of matchedPack.projectIds) {
          nextPassedSet.add(pid);
        }
      } else {
        nextPassedSet.add(projectId);
      }
    }

    updateProgress({
      ...curState,
      passedProjectIds: Array.from(nextPassedSet),
      savedExamDraft: details?.clearDraft ? null : curState.savedExamDraft,
      scoreHistory: [
        {
          id: `${projectId}_${Date.now()}`,
          projectId,
          projectTitle: title,
          subject,
          version,
          score,
          passed,
          passedTasks,
          totalTasks,
          gradedAt,
          projectDurationsSec: details?.projectDurationsSec,
          singleReport: details?.singleReport,
          fullReport: details?.fullReport,
        },
        ...curState.scoreHistory,
      ].slice(0, 40),
    });
  };

  const handleDeleteHistoryEntry = (entryId: string) => {
    const cur = progressRef.current;
    const nextHistory = cur.scoreHistory.filter((item) => item.id !== entryId);
    updateProgress({
      ...cur,
      scoreHistory: nextHistory,
      domainStats: rebuildDomainStatsFromHistory(nextHistory),
    });
  };

  const handleRetakeFromHistory = (entry: ScoreHistoryEntry) => {
    const pack = FULL_MOCK_EXAMS.find((p) => p.id === entry.projectId);
    if (pack) {
      const projects = pack.projectIds
        .map((id) => EXAM_PROJECTS.find((p) => p.id === id))
        .filter((p): p is ExamProject => Boolean(p));
      if (projects.length === 0) return;
      setPendingSessionStart({
        projects,
        isFullExam: true,
        durationMinutes: pack.durationMinutes,
        targetMode: 'testing',
        targetSubject: entry.subject,
        switchToExamTab: true,
        packMeta: { id: pack.id, titleVi: pack.titleVi, titleEn: pack.titleEn },
      });
      return;
    }
    const proj = EXAM_PROJECTS.find((p) => p.id === entry.projectId);
    if (proj) {
      setPendingSessionStart({
        projects: [proj],
        isFullExam: false,
        durationMinutes: proj.durationMinutes,
        targetMode: 'training',
        targetSubject: entry.subject,
        switchToExamTab: true,
      });
    }
  };

  const handleCheckSingleTask = async (taskId: string) => {
    if (!activeProject || activeProject.gradingMode === 'guided') return;
    setCheckingTask(true);
    setExamStatusMsg(null);
    try {
      const targetPath =
        workingPaths[activeProject.id] ||
        (await getProjectWorkingPath(
          activeProject.id,
          activeProject.templateFilename,
          activeProject.useProjectSubdir
        ));
      const res = await gradeSingleTaskFile(
        activeProject.id,
        taskId,
        activeProject.subject,
        targetPath
      );
      setTaskResults((prev) => ({ ...prev, [taskId]: res }));
      if (res.passed) {
        setCompletedTasks((prev) => ({ ...prev, [taskId]: true }));
      }
      const outcomes = applyTaskGradeOutcomes(
        progressRef.current,
        activeProject.subject,
        activeProject.id,
        [res]
      );
      updateProgress({
        ...progressRef.current,
        missedTasks: outcomes.missedTasks,
      });
    } catch (err) {
      setExamStatusMsg(String(err));
    } finally {
      setCheckingTask(false);
    }
  };

  const handleFocusExcelSheet = async (sheetName: string) => {
    if (!activeProject || activeProject.subject !== 'excel') return;
    try {
      const targetPath =
        workingPaths[activeProject.id] ||
        (await getProjectWorkingPath(
          activeProject.id,
          activeProject.templateFilename,
          activeProject.useProjectSubdir
        ));
      const res = await focusExcelSheet(targetPath, sheetName);
      setExamStatusMsg(
        res.focused
          ? `${dictionaries[examLang].exam.sheetFocusedNote} "${sheetName}".`
          : `${dictionaries[examLang].exam.sheetNotFoundNote} "${sheetName}".`
      );
    } catch (err) {
      setExamStatusMsg(String(err));
    }
  };

  const handleGradeCurrentProject = async (undockAfter = false) => {
    if (!activeProject) return;
    if (activeProject.gradingMode === 'guided') {
      const total = activeProject.tasks.length;
      const done = activeProject.tasks.filter((tk) => completedTasks[tk.id]).length;
      const score = total > 0 ? Math.round((done / total) * 1000) : 0;
      if (undockAfter && isDocked) {
        await handleDockToggle(false);
      }
      recordScoreInHistory(
        activeProject.id,
        lang === 'vi' ? activeProject.titleVi : activeProject.titleEn,
        activeProject.subject,
        score,
        score >= 700,
        done,
        total,
        new Date().toISOString()
      );
      setExamStatusMsg(`${dictionaries[examLang].exam.guidedSummaryTitle}: ${done}/${total}`);
      return;
    }
    setGrading(true);
    setOfficeActivity({ kind: 'grading', subject: activeProject.subject });
    setExamStatusMsg(null);
    try {
      const targetPath =
        workingPaths[activeProject.id] ||
        (await getProjectWorkingPath(
          activeProject.id,
          activeProject.templateFilename,
          activeProject.useProjectSubdir
        ));
      const report = await gradeProjectFile(activeProject.id, activeProject.subject, targetPath);
      setProjectReports((prev) => ({ ...prev, [activeProject.id]: report }));
      setTaskResults((prev) => {
        const next = { ...prev };
        for (const tk of report.tasks) {
          next[tk.taskId] = tk;
        }
        return next;
      });
      setExamStatusMsg(dictionaries[examLang].exam.comAutoSavedNote);
      if (undockAfter && isDocked) {
        await handleDockToggle(false);
      }

      recordScoreInHistory(
        activeProject.id,
        lang === 'vi' ? activeProject.titleVi : activeProject.titleEn,
        activeProject.subject,
        report.score,
        report.passed,
        report.passedTasks,
        report.totalTasks,
        report.gradedAt,
        {
          singleReport: report,
          projectDurationsSec: {
            [activeProject.id]: projectSecondsRef.current[activeProject.id] ?? 0,
          },
        }
      );
    } catch (err) {
      setExamStatusMsg(String(err));
    } finally {
      setGrading(false);
      setOfficeActivity(null);
    }
  };

  const handleFinishFullExam = async () => {
    if (sessionProjects.length === 0) return;
    const allGuided = sessionProjects.every((p) => p.gradingMode === 'guided');
    if (allGuided) {
      const allTasks = sessionProjects.flatMap((p) => p.tasks);
      const done = allTasks.filter((tk) => completedTasks[tk.id]).length;
      const score = allTasks.length > 0 ? Math.round((done / allTasks.length) * 1000) : 0;
      const pack = FULL_MOCK_EXAMS.find((pk) => pk.id === sessionProjects[0].packId);
      if (isDocked) {
        await handleDockToggle(false);
      }
      recordScoreInHistory(
        activePackMeta?.id ?? pack?.id ?? `guided_${sessionProjects[0].subject}`,
        activePackMeta
          ? lang === 'vi'
            ? activePackMeta.titleVi
            : activePackMeta.titleEn
          : pack
            ? lang === 'vi'
              ? pack.titleVi
              : pack.titleEn
            : `Guided Practice - ${sessionProjects[0].subject.toUpperCase()}`,
        sessionProjects[0].subject,
        score,
        score >= 700,
        done,
        allTasks.length,
        new Date().toISOString()
      );
      setExamStatusMsg(
        `${dictionaries[examLang].exam.guidedSummaryTitle}: ${done}/${allTasks.length}`
      );
      return;
    }

    setGrading(true);
    setOfficeActivity({ kind: 'gradingFull', subject: sessionProjects[0].subject });
    setExamStatusMsg(null);
    try {
      const items = await Promise.all(
        sessionProjects.map(async (p) => ({
          projectId: p.id,
          filePath:
            workingPaths[p.id] ||
            (await getProjectWorkingPath(p.id, p.templateFilename, p.useProjectSubdir)),
        }))
      );
      const subject = sessionProjects[0].subject;
      const pack = FULL_MOCK_EXAMS.find((pk) => pk.id === sessionProjects[0].packId);
      const report = await gradeFullMockExam(subject, items, true);

      // Undock back to Full Window to display Official Certiport Score Report!
      if (isDocked) {
        await handleDockToggle(false);
      }
      setFullExamReport(report);

      recordScoreInHistory(
        activePackMeta?.id ?? pack?.id ?? `full_${subject}`,
        activePackMeta
          ? lang === 'vi'
            ? activePackMeta.titleVi
            : activePackMeta.titleEn
          : pack
            ? lang === 'vi'
              ? pack.titleVi
              : pack.titleEn
            : `Full Mock Exam - ${subject.toUpperCase()}`,
        subject,
        report.score,
        report.passed,
        report.passedTasks,
        report.totalTasks,
        report.gradedAt,
        {
          fullReport: report,
          projectDurationsSec: { ...projectSecondsRef.current },
          clearDraft: true,
        }
      );
    } catch (err) {
      setExamStatusMsg(String(err));
    } finally {
      setGrading(false);
      setOfficeActivity(null);
    }
  };

  // Auto-submit when timer hits 00:00 in Testing mode
  useEffect(() => {
    if (
      examMode !== 'testing' ||
      sessionProjects.length === 0 ||
      fullExamReport ||
      grading ||
      secondsLeft > 0 ||
      autoSubmittedRef.current
    ) {
      return;
    }
    autoSubmittedRef.current = true;
    setExamStatusMsg(dictionaries[examLang].exam.timeUpNote);
    if (isFullExam) {
      void handleFinishFullExam();
    } else {
      void handleGradeCurrentProject(true);
    }
  }, [examMode, sessionProjects.length, fullExamReport, grading, secondsLeft, isFullExam, examLang]);

  const closeExamSession = () => {
    const activeSubject = sessionProjects[0]?.subject;
    const sessionFiles = sessionProjects.map((p) => workingPaths[p.id] || p.templateFilename);
    const wasDocked = isDocked;

    setSessionProjects([]);
    setCurrentProjectIdx(0);
    setActivePackMeta(null);
    setTimerPaused(false);
    autoSubmittedRef.current = false;
    setCompletedTasks({});
    setFlaggedTasks({});
    setProjectSeconds({});
    setShowHint(false);
    setProjectReports({});
    setTaskResults({});
    setFullExamReport(null);
    setExamStatusMsg(null);

    if (wasDocked) {
      void handleDockToggle(false);
    }
    if (activeSubject) {
      void closeOfficeSession(activeSubject, sessionFiles).catch(() => {});
    }
  };

  const handleSaveAndExitSession = () => {
    const draft = buildCurrentDraft();
    if (draft) {
      updateProgress({ ...progressRef.current, savedExamDraft: draft });
    }
    closeExamSession();
  };

  const handleExitSession = () => {
    if (progressRef.current.savedExamDraft) {
      updateProgress({ ...progressRef.current, savedExamDraft: null });
    }
    closeExamSession();
  };

  const handleToggleMastered = (cardId: string) => {
    const cur = progressRef.current;
    const exists = cur.masteredFlashcards.includes(cardId);
    updateProgress({
      ...cur,
      masteredFlashcards: exists
        ? cur.masteredFlashcards.filter((id) => id !== cardId)
        : [...cur.masteredFlashcards, cardId],
    });
  };

  const handleRateFsrsCard = (cardId: string, updated: StoredFsrsCard, markMastered: boolean) => {
    const cur = progressRef.current;
    const has = cur.masteredFlashcards.includes(cardId);
    const nextMastered = markMastered
      ? has
        ? cur.masteredFlashcards
        : [...cur.masteredFlashcards, cardId]
      : cur.masteredFlashcards.filter((id) => id !== cardId);
    updateProgress({
      ...cur,
      masteredFlashcards: nextMastered,
      fsrsCards: {
        ...cur.fsrsCards,
        [cardId]: updated,
      },
    });
  };

  const ctxValue = { lang, setLang, t: dictionaries[lang] };
  const examCtxValue = { lang: examLang, setLang: setExamLang, t: dictionaries[examLang] };

  // Compact Always-On-Top Certiport Compass Exam Bar (Win32 Split Screen Mode!)
  if (isDocked && activeProject && !fullExamReport) {
    return (
      <LanguageContext.Provider value={examCtxValue}>
        <ExamDockBar
          version={version}
          projects={sessionProjects}
          currentProjectIdx={currentProjectIdx}
          isFullExam={isFullExam}
          examMode={examMode}
          secondsLeft={secondsLeft}
          timerPaused={timerPaused}
          promptFontSize={promptFontSize}
          canDecreaseFont={canDecreaseFont}
          canIncreaseFont={canIncreaseFont}
          activeTab={examTaskTab}
          completedTasks={completedTasks}
          flaggedTasks={flaggedTasks}
          showHint={showHint}
          grading={grading}
          checkingTask={checkingTask}
          officeActivity={officeActivity}
          listSeparator={envInfo.listSeparator || ','}
          projectReports={projectReports}
          taskResults={taskResults}
          statusMsg={examStatusMsg}
          onTogglePause={() => setTimerPaused((p) => !p)}
          onDecreaseFont={() => adjustPromptSize(-1)}
          onIncreaseFont={() => adjustPromptSize(1)}
          onSelectTab={(tb) => {
            setExamTaskTab(tb);
            setShowHint(false);
          }}
          onSwitchProject={handleSwitchProject}
          onToggleComplete={(id) =>
            setCompletedTasks((prev) => ({ ...prev, [id]: !prev[id] }))
          }
          onToggleFlag={(id) =>
            setFlaggedTasks((prev) => ({ ...prev, [id]: !prev[id] }))
          }
          onToggleHint={() => setShowHint((h) => !h)}
          onCheckTask={handleCheckSingleTask}
          onFocusSheet={handleFocusExcelSheet}
          onOpenOffice={(reset) => launchProjectInOffice(activeProject, reset, true)}
          onOpenProjectFolder={handleOpenProjectFolder}
          onResnapOffice={handleResnapOffice}
          onGradeProject={() => handleGradeCurrentProject(examMode === 'testing' && !isFullExam)}
          onFinishExam={handleFinishFullExam}
          onExpandFull={() => handleDockToggle(false)}
          onExit={handleExitSession}
          onSaveAndExit={handleSaveAndExitSession}
        />
      </LanguageContext.Provider>
    );
  }

  // Full Desktop Application Layout (auto Focus Exam Mode when inside an exam or viewing its score report)
  const isExamFocusMode =
    activeTab === 'exam' && (sessionProjects.length > 0 || Boolean(fullExamReport));

  return (
    <LanguageContext.Provider value={ctxValue}>
      <div className="flex h-[100dvh] w-full overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
        {!isExamFocusMode && (
          <div className="h-full">
            <Sidebar
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              version={version}
              envInfo={envInfo}
              hasAvailableUpdate={Boolean(updateInfo?.hasUpdate)}
              mobileOpen={mobileNavOpen}
              onCloseMobile={() => setMobileNavOpen(false)}
            />
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div>
            <TopBar
              version={version}
              onChangeVersion={setVersion}
              subjectFilter={subjectFilter}
              onChangeSubject={setSubjectFilter}
              focusMode={isExamFocusMode}
              hideContextFilters={
                activeTab === 'analytics' ||
                activeTab === 'donate' ||
                activeTab === 'feedback' ||
                activeTab === 'privacy'
              }
              onOpenMobileMenu={isExamFocusMode ? undefined : () => setMobileNavOpen(true)}
            />
          </div>

          <main className="flex-1 overflow-y-auto">
            {activeTab === 'dashboard' &&
              (initialLoading ? (
                <DashboardSkeleton />
              ) : (
                <div className="mos-fade-in">
                  <DashboardView
                    version={version}
                    subjectFilter={subjectFilter}
                    progress={progress}
                    updateInfo={!updateBannerDismissed ? updateInfo : null}
                    onOpenUpdates={() => {
                      setSettingsInitialTab('data');
                      setActiveTab('privacy');
                    }}
                    onDismissUpdateBanner={() => setUpdateBannerDismissed(true)}
                    onNavigate={setActiveTab}
                    onOpenFlashcards={() => {
                      setDrillSubTab('flashcard');
                      setActiveTab('drill');
                    }}
                    onSelectSubject={setSubjectFilter}
                    onQuickStartMock={handleQuickStartMock}
                    onRetakeHistory={handleRetakeFromHistory}
                    onDeleteHistory={handleDeleteHistoryEntry}
                    onResumeDraft={handleResumeSavedDraft}
                    onDiscardDraft={handleDiscardSavedDraft}
                  />
                </div>
              ))}

            {activeTab === 'curriculum' && (
              <CurriculumView
                version={version}
                subjectFilter={subjectFilter}
                customVaultDir={progress.customVaultDir}
              />
            )}

            {activeTab === 'exam' && (
              <LanguageContext.Provider
                value={sessionProjects.length > 0 && !fullExamReport ? examCtxValue : ctxValue}
              >
                <ExamCenterView
                version={version}
                subjectFilter={subjectFilter}
                candidateName={progress.partnerName}
                sessionProjects={sessionProjects}
                currentProjectIdx={currentProjectIdx}
                isFullExam={isFullExam}
                examMode={examMode}
                secondsLeft={secondsLeft}
                timerPaused={timerPaused}
                promptFontSize={promptFontSize}
                canDecreaseFont={canDecreaseFont}
                canIncreaseFont={canIncreaseFont}
                activeTab={examTaskTab}
                completedTasks={completedTasks}
                flaggedTasks={flaggedTasks}
                showHint={showHint}
                workingPath={activeProject ? workingPaths[activeProject.id] ?? '' : ''}
                grading={grading}
                checkingTask={checkingTask}
                officeActivity={officeActivity}
                listSeparator={envInfo.listSeparator || ','}
                usesMetricUnits={envInfo.usesMetricUnits}
                officeUiLang={envInfo.officeUiLang}
                scoreHistory={progress.scoreHistory}
                savedDraft={progress.savedExamDraft}
                missedTasks={progress.missedTasks}
                domainStats={progress.domainStats}
                initialBankTab={examBankInitialTab}
                onConsumeInitialBankTab={() => setExamBankInitialTab(null)}
                officeReady={
                  envReady
                    ? {
                        hasWord: envInfo.hasWord,
                        hasExcel: envInfo.hasExcel,
                        hasPowerpoint: envInfo.hasPowerpoint,
                      }
                    : undefined
                }
                projectReports={projectReports}
                taskResults={taskResults}
                fullExamReport={fullExamReport}
                projectDurationsSec={projectSeconds}
                statusMsg={examStatusMsg}
                onChangeMode={setExamMode}
                onTogglePause={() => setTimerPaused((p) => !p)}
                onDecreaseFont={() => adjustPromptSize(-1)}
                onIncreaseFont={() => adjustPromptSize(1)}
                onStartFullExam={handleStartFullExam}
                onStartSingleProject={handleStartSingleProject}
                onSwitchProject={handleSwitchProject}
                onExitSession={handleExitSession}
                onSaveAndExitSession={handleSaveAndExitSession}
                onResumeDraft={handleResumeSavedDraft}
                onDiscardDraft={handleDiscardSavedDraft}
                onStartCustomSession={handleStartCustomSession}
                onDismissMistake={handleDismissMistake}
                onSelectTab={(tb) => {
                  setExamTaskTab(tb);
                  setShowHint(false);
                }}
                onToggleComplete={(id) =>
                  setCompletedTasks((prev) => ({ ...prev, [id]: !prev[id] }))
                }
                onToggleFlag={(id) =>
                  setFlaggedTasks((prev) => ({ ...prev, [id]: !prev[id] }))
                }
                onToggleHint={() => setShowHint((h) => !h)}
                onCheckTask={handleCheckSingleTask}
                onFocusSheet={handleFocusExcelSheet}
                onOpenOffice={(reset) =>
                  activeProject && launchProjectInOffice(activeProject, reset, true)
                }
                onOpenProjectFolder={handleOpenProjectFolder}
                onDockSplit={() => handleDockToggle(true)}
                onGradeProject={() => handleGradeCurrentProject(false)}
                onFinishExam={handleFinishFullExam}
                onDismissFullReport={() => {
                  setFullExamReport(null);
                  setSessionProjects([]);
                  setCurrentProjectIdx(0);
                  setActivePackMeta(null);
                  setCompletedTasks({});
                  setFlaggedTasks({});
                  setProjectSeconds({});
                  setProjectReports({});
                  setTaskResults({});
                  setExamStatusMsg(null);
                }}
              />
              </LanguageContext.Provider>
            )}

            {activeTab === 'analytics' && (
              <AnalyticsView
                version={version}
                subjectFilter={subjectFilter}
                progress={progress}
                onSelectSubject={setSubjectFilter}
                onPracticeDomain={handleStartDomainDrill}
                onOpenMistakes={() => {
                  setExamBankInitialTab('mistakes');
                  setActiveTab('exam');
                }}
              />
            )}

            {activeTab === 'drill' && (
              <QuickDrillView
                version={version}
                subjectFilter={subjectFilter}
                listSeparator={envInfo.listSeparator || ','}
                masteredFlashcards={progress.masteredFlashcards}
                fsrsCards={progress.fsrsCards}
                activeSubTab={drillSubTab}
                onChangeSubTab={setDrillSubTab}
                onToggleMastered={handleToggleMastered}
                onRateFsrsCard={handleRateFsrsCard}
              />
            )}

            {(activeTab === 'donate' || activeTab === 'feedback' || activeTab === 'privacy') && (
              <TrustCenterView
                mode={activeTab}
                version={version}
                envInfo={envInfo}
                envReady={envReady}
                progress={progress}
                theme={theme}
                onChangeTheme={setTheme}
                updateInfo={updateInfo}
                onUpdateInfoChange={setUpdateInfo}
                initialLegalTab={settingsInitialTab}
                onConsumeInitialLegalTab={() => setSettingsInitialTab(null)}
                onImportProgress={updateProgress}
                onOpenPrivacyPage={() => {
                  setSettingsInitialTab('privacy');
                  setActiveTab('privacy');
                }}
                onResetProgress={async () => {
                  const fresh = await resetAllProgress();
                  progressRef.current = fresh;
                  setProgress(fresh);
                }}
              />
            )}
          </main>
        </div>
      </div>

      {pendingSessionStart && (
        <ExamLanguageModal
          title={
            pendingSessionStart.packMeta
              ? lang === 'vi'
                ? pendingSessionStart.packMeta.titleVi
                : pendingSessionStart.packMeta.titleEn
              : lang === 'vi'
                ? pendingSessionStart.projects[0].titleVi
                : pendingSessionStart.projects[0].titleEn
          }
          subject={pendingSessionStart.targetSubject}
          examMode={pendingSessionStart.targetMode}
          projectCount={pendingSessionStart.projects.length}
          taskCount={pendingSessionStart.projects.reduce((acc, p) => acc + p.tasks.length, 0)}
          durationMinutes={pendingSessionStart.durationMinutes}
          defaultLang={examLang}
          onConfirm={handleConfirmStartSession}
          onCancel={() => setPendingSessionStart(null)}
        />
      )}
    </LanguageContext.Provider>
  );
}
