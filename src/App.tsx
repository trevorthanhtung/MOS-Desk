import { useEffect, useRef, useState } from 'react';
import { dictionaries, LanguageContext, type Language } from './locales';
import {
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
  type EnvironmentInfo,
  type FullExamGradeReport,
  type MosSubject,
  type MosVersion,
  type ProjectGradeReport,
  type TaskGradeResult,
} from './lib/tauri';
import type { StoredFsrsCard } from './lib/fsrs';
import {
  getDefaultProgressState,
  loadProgress,
  persistProgress,
  resetAllProgress,
  type ScoreHistoryEntry,
  type UserProgressState,
} from './lib/storage';
import { EXAM_PROJECTS, FULL_MOCK_EXAMS, type ExamProject, type FullMockExamPack } from './data/exams';
import { Sidebar, type NavTab } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { CurriculumView } from './components/CurriculumView';
import { ExamCenterView } from './components/ExamCenterView';
import { ExamDockBar } from './components/ExamDockBar';
import { QuickDrillView, type DrillSubTab } from './components/QuickDrillView';
import { TrustCenterView } from './components/TrustCenterView';

const THEME_KEY = 'mos_studio_theme';
const LANG_KEY = 'mos_studio_lang';
const PROMPT_SIZE_KEY = 'mos_studio_prompt_size';
const PROMPT_FONT_SIZES = [13, 14.5, 16, 18] as const;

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

  // Theme state (Dark / Light built-in)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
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
    hasWord: false,
    hasExcel: false,
    hasPowerpoint: false,
    hasUnrar: true,
    listSeparator: ',',
    workspaceDir: '',
    detectedVaultDir: null,
  });
  const [progress, setProgress] = useState<UserProgressState>(getDefaultProgressState);

  useEffect(() => {
    getEnvironmentInfo().then(setEnvInfo).catch(() => {});
    loadProgress().then(setProgress).catch(() => {});
  }, []);

  const updateProgress = (next: UserProgressState) => {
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
  const [showHint, setShowHint] = useState(false);
  const [workingPaths, setWorkingPaths] = useState<Record<string, string>>({});
  const [grading, setGrading] = useState(false);
  const [checkingTask, setCheckingTask] = useState(false);
  const [projectReports, setProjectReports] = useState<Record<string, ProjectGradeReport>>({});
  const [taskResults, setTaskResults] = useState<Record<string, TaskGradeResult>>({});
  const [fullExamReport, setFullExamReport] = useState<FullExamGradeReport | null>(null);
  const [examStatusMsg, setExamStatusMsg] = useState<string | null>(null);

  const activeProject = sessionProjects[currentProjectIdx] ?? null;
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

  // Countdown timer when in active exam (pausable only in Training mode)
  useEffect(() => {
    if (sessionProjects.length === 0 || fullExamReport) return;
    if (examMode === 'training' && timerPaused) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sessionProjects.length, fullExamReport, examMode, timerPaused]);

  const windowTitleHintForProject = (project: ExamProject): string => {
    const base =
      project.templateFilename.split('/').pop() ?? project.templateFilename;
    const raw = project.useProjectSubdir ? base : `${project.id}_${base}`;
    return raw.replace(/\.[^.]+$/, '');
  };

  const launchProjectInOffice = async (
    project: ExamProject,
    reset: boolean,
    autoSplit: boolean
  ) => {
    setExamStatusMsg(null);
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
        setExamStatusMsg(dictionaries[lang].exam.splitSuccessNote);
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
      setExamStatusMsg(String(err));
    }
  };

  const startSession = async (
    projects: ExamProject[],
    fullExam: boolean,
    durationMinutes: number
  ) => {
    setSessionProjects(projects);
    setCurrentProjectIdx(0);
    setIsFullExam(fullExam);
    setSecondsLeft(durationMinutes * 60);
    setTimerPaused(false);
    autoSubmittedRef.current = false;
    setExamTaskTab(0);
    setCompletedTasks({});
    setFlaggedTasks({});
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
      await launchProjectInOffice(projects[0], fullExam, true);
    }
  };

  const handleStartFullExam = async (pack: FullMockExamPack) => {
    const projects = pack.projectIds
      .map((id) => EXAM_PROJECTS.find((p) => p.id === id))
      .filter((p): p is ExamProject => Boolean(p));
    await startSession(projects, true, pack.durationMinutes);
  };

  const handleQuickStartMock = async (subject: MosSubject) => {
    const pack =
      FULL_MOCK_EXAMS.find((p) => p.subject === subject && p.gradingMode !== 'guided') ??
      FULL_MOCK_EXAMS.find((p) => p.subject === subject);
    if (!pack) {
      setActiveTab('exam');
      return;
    }
    setExamMode('testing');
    setSubjectFilter(subject);
    setActiveTab('exam');
    await handleStartFullExam(pack);
  };

  const handleStartSingleProject = async (project: ExamProject) => {
    await startSession([project], false, project.durationMinutes);
  };

  const handleSwitchProject = async (nextIdx: number, targetTaskIdx: number = 0) => {
    if (nextIdx < 0 || nextIdx >= sessionProjects.length) return;
    const prevProject = sessionProjects[currentProjectIdx];
    const nextProject = sessionProjects[nextIdx];

    // Silently auto-save & close previous Office file via COM before opening next Project!
    if (isTauriDesktop() && prevProject && prevProject.id !== nextProject.id) {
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
      await launchProjectInOffice(nextProject, false, isDocked);
    }
  };

  const handleResnapOffice = async () => {
    if (!activeProject) return;
    const stem = windowTitleHintForProject(activeProject);
    const res = await snapOfficeSplit(activeProject.subject, stem).catch(() => null);
    if (res?.officeSnapped) {
      setExamStatusMsg(dictionaries[lang].exam.splitSuccessNote);
    }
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
    }
  ) => {
    updateProgress({
      ...progress,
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
          singleReport: details?.singleReport,
          fullReport: details?.fullReport,
        },
        ...progress.scoreHistory,
      ].slice(0, 40),
    });
  };

  const handleDeleteHistoryEntry = (entryId: string) => {
    updateProgress({
      ...progress,
      scoreHistory: progress.scoreHistory.filter((item) => item.id !== entryId),
    });
  };

  const handleRetakeFromHistory = async (entry: ScoreHistoryEntry) => {
    setSubjectFilter(entry.subject);
    setActiveTab('exam');
    const pack = FULL_MOCK_EXAMS.find((p) => p.id === entry.projectId);
    if (pack) {
      setExamMode('testing');
      await handleStartFullExam(pack);
      return;
    }
    const proj = EXAM_PROJECTS.find((p) => p.id === entry.projectId);
    if (proj) {
      setExamMode('training');
      await handleStartSingleProject(proj);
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
          ? `${dictionaries[lang].exam.sheetFocusedNote} "${sheetName}".`
          : `${dictionaries[lang].exam.sheetNotFoundNote} "${sheetName}".`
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
      setExamStatusMsg(`${dictionaries[lang].exam.guidedSummaryTitle}: ${done}/${total}`);
      return;
    }
    setGrading(true);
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
      setExamStatusMsg(dictionaries[lang].exam.comAutoSavedNote);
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
        { singleReport: report }
      );
    } catch (err) {
      setExamStatusMsg(String(err));
    } finally {
      setGrading(false);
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
        pack?.id ?? `guided_${sessionProjects[0].subject}`,
        pack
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
        `${dictionaries[lang].exam.guidedSummaryTitle}: ${done}/${allTasks.length}`
      );
      return;
    }

    setGrading(true);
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
        pack?.id ?? `full_${subject}`,
        pack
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
        { fullReport: report }
      );
    } catch (err) {
      setExamStatusMsg(String(err));
    } finally {
      setGrading(false);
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
    setExamStatusMsg(dictionaries[lang].exam.timeUpNote);
    if (isFullExam) {
      void handleFinishFullExam();
    } else {
      void handleGradeCurrentProject(true);
    }
  }, [examMode, sessionProjects.length, fullExamReport, grading, secondsLeft, isFullExam, lang]);

  const handleExitSession = async () => {
    const activeSubject = sessionProjects[0]?.subject;
    const sessionFiles = sessionProjects.map((p) => p.templateFilename);
    await Promise.all([
      isDocked ? handleDockToggle(false) : Promise.resolve(),
      activeSubject
        ? closeOfficeSession(activeSubject, sessionFiles).catch(() => {})
        : Promise.resolve(),
    ]);
    setSessionProjects([]);
    setCurrentProjectIdx(0);
    setTimerPaused(false);
    autoSubmittedRef.current = false;
    setProjectReports({});
    setTaskResults({});
    setFullExamReport(null);
    setExamStatusMsg(null);
  };

  const handleToggleMastered = (cardId: string) => {
    const exists = progress.masteredFlashcards.includes(cardId);
    updateProgress({
      ...progress,
      masteredFlashcards: exists
        ? progress.masteredFlashcards.filter((id) => id !== cardId)
        : [...progress.masteredFlashcards, cardId],
    });
  };

  const handleRateFsrsCard = (cardId: string, updated: StoredFsrsCard, markMastered: boolean) => {
    const has = progress.masteredFlashcards.includes(cardId);
    const nextMastered = markMastered
      ? has
        ? progress.masteredFlashcards
        : [...progress.masteredFlashcards, cardId]
      : progress.masteredFlashcards.filter((id) => id !== cardId);
    updateProgress({
      ...progress,
      masteredFlashcards: nextMastered,
      fsrsCards: {
        ...progress.fsrsCards,
        [cardId]: updated,
      },
    });
  };

  const ctxValue = { lang, setLang, t: dictionaries[lang] };

  // Compact Always-On-Top Certiport Compass Exam Bar (Win32 Split Screen Mode!)
  if (isDocked && activeProject && !fullExamReport) {
    return (
      <LanguageContext.Provider value={ctxValue}>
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
        />
      </LanguageContext.Provider>
    );
  }

  // Full Desktop Application Layout
  return (
    <LanguageContext.Provider value={ctxValue}>
      <div className="flex h-[100dvh] w-full overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          version={version}
          envInfo={envInfo}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar
            version={version}
            onChangeVersion={setVersion}
            subjectFilter={subjectFilter}
            onChangeSubject={setSubjectFilter}
            theme={theme}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            onOpenMobileMenu={() => setMobileNavOpen(true)}
          />

          <main className="flex-1 overflow-y-auto">
            {activeTab === 'dashboard' && (
              <DashboardView
                version={version}
                subjectFilter={subjectFilter}
                progress={progress}
                onNavigate={setActiveTab}
                onOpenFlashcards={() => {
                  setDrillSubTab('flashcard');
                  setActiveTab('drill');
                }}
                onSelectSubject={setSubjectFilter}
                onQuickStartMock={handleQuickStartMock}
                onRetakeHistory={handleRetakeFromHistory}
                onDeleteHistory={handleDeleteHistoryEntry}
              />
            )}

            {activeTab === 'curriculum' && (
              <CurriculumView
                version={version}
                subjectFilter={subjectFilter}
                customVaultDir={progress.customVaultDir}
              />
            )}

            {activeTab === 'exam' && (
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
                listSeparator={envInfo.listSeparator || ','}
                scoreHistory={progress.scoreHistory}
                officeReady={{
                  hasWord: envInfo.hasWord,
                  hasExcel: envInfo.hasExcel,
                  hasPowerpoint: envInfo.hasPowerpoint,
                }}
                projectReports={projectReports}
                taskResults={taskResults}
                fullExamReport={fullExamReport}
                statusMsg={examStatusMsg}
                onChangeMode={setExamMode}
                onTogglePause={() => setTimerPaused((p) => !p)}
                onDecreaseFont={() => adjustPromptSize(-1)}
                onIncreaseFont={() => adjustPromptSize(1)}
                onStartFullExam={handleStartFullExam}
                onStartSingleProject={handleStartSingleProject}
                onSwitchProject={handleSwitchProject}
                onExitSession={handleExitSession}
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
                onOpenPrivacyPage={() => setActiveTab('privacy')}
                onResetProgress={async () => {
                  const fresh = await resetAllProgress();
                  setProgress(fresh);
                }}
              />
            )}
          </main>
        </div>
      </div>
    </LanguageContext.Provider>
  );
}
