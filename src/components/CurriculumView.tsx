import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Search,
  X,
} from './AppIcons';
import { useTranslation } from '../locales';
import { CURRICULUM_MODULES, VERSION_DIFF_MATRIX, type CurriculumModule } from '../data/curriculum';
import { OFFICE_RIBBONS } from '../data/ribbon';
import {
  isTauriDesktop,
  openLocalFile,
  scanLocalVault,
  type MosSubject,
  type MosVersion,
  type VaultItem,
} from '../lib/tauri';
import { formatVaultDisplayName } from '../lib/vaultFormat';
import { OfficeAppLogo } from './SubjectBadge';
import { RibbonSimulator } from './RibbonSimulator';

interface CurriculumViewProps {
  version: MosVersion;
  subjectFilter: MosSubject | 'all';
  customVaultDir?: string;
}

const SUBJECT_LABEL: Record<MosSubject, string> = {
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
};

function normalizeFileKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

function extractLeadingCode(key: string): string | null {
  const m = key.match(/^(tuan\d+chuong\d+|w\d+ch\d+|lesson\d+)/);
  return m ? m[1] : null;
}

function resolveModulePdfs(
  mod: CurriculumModule,
  vaultPdfs: VaultItem[]
): VaultItem[] {
  const hints = [mod.sourcePdfHint, ...(mod.extraPdfHints ?? [])].filter(
    (h): h is string => Boolean(h)
  );
  if (hints.length === 0 || vaultPdfs.length === 0) return [];

  const subjectPdfs = vaultPdfs.filter((item) => item.subject === mod.subject);
  const matched = new Map<string, VaultItem>();

  for (const hint of hints) {
    const hKey = normalizeFileKey(hint);
    const hCode = extractLeadingCode(hKey);
    for (const item of subjectPdfs) {
      if (matched.has(item.path)) continue;
      const iKey = normalizeFileKey(item.name);
      if (
        iKey === hKey ||
        iKey.startsWith(hKey) ||
        hKey.startsWith(iKey) ||
        (hCode !== null && iKey.startsWith(hCode))
      ) {
        matched.set(item.path, item);
      }
    }
  }

  const list = Array.from(matched.values());
  list.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );
  return list;
}

interface RibbonSpotlight {
  tab: string;
  group: string;
  command: string;
}

/** Resolves a "Tab -> Group -> Command" string to an exact RibbonSimulator spotlight if available. */
function resolveRibbonSpotlight(subject: MosSubject, path: string): RibbonSpotlight | null {
  const parts = path.split('->').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const tabs = OFFICE_RIBBONS[subject];
  const tab = tabs.find((t) => t.name.toLowerCase() === parts[0].toLowerCase());
  if (!tab) return null;

  const cmdNeedle = parts[parts.length - 1].toLowerCase();
  const grpNeedle = parts.length >= 3 ? parts[1].toLowerCase() : '';

  for (const grp of tab.groups) {
    if (grpNeedle && !grp.name.toLowerCase().includes(grpNeedle) && !grpNeedle.includes(grp.name.toLowerCase())) {
      continue;
    }
    const exactCmd = grp.commands.find(
      (c) => c.toLowerCase() === cmdNeedle || c.toLowerCase().includes(cmdNeedle) || cmdNeedle.includes(c.toLowerCase())
    );
    if (exactCmd) {
      return { tab: tab.name, group: grp.name, command: exactCmd };
    }
  }

  for (const grp of tab.groups) {
    const cmd = grp.commands.find(
      (c) => c.toLowerCase().includes(cmdNeedle) || cmdNeedle.includes(c.toLowerCase())
    );
    if (cmd) {
      return { tab: tab.name, group: grp.name, command: cmd };
    }
  }

  const firstGrp = tab.groups[0];
  return firstGrp ? { tab: tab.name, group: firstGrp.name, command: firstGrp.commands[0] ?? '' } : null;
}

function renderRibbonSteps(path: string, active: boolean) {
  const parts = path.split('->').map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) {
    return <span className="font-mono text-xs text-[var(--text-primary)]">{path}</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
      {parts.map((part, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 && (
            <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
          )}
          <span
            className={
              i === parts.length - 1
                ? active
                  ? 'font-semibold text-[#2563eb] underline underline-offset-2 dark:text-[#60a5fa]'
                  : 'font-medium text-[#2563eb] dark:text-[#60a5fa]'
                : 'text-[var(--text-primary)]'
            }
          >
            {part}
          </span>
        </span>
      ))}
    </div>
  );
}

export function CurriculumView({
  version,
  subjectFilter,
  customVaultDir,
}: CurriculumViewProps) {
  const { lang, t } = useTranslation();
  const isDesktop = isTauriDesktop();
  const [subTab, setSubTab] = useState<'syllabus' | 'diff'>('syllabus');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(CURRICULUM_MODULES[0].id);
  const [vaultPdfs, setVaultPdfs] = useState<VaultItem[]>([]);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [activeRibbonPath, setActiveRibbonPath] = useState<{
    modId: string;
    path: string;
    spotlight: RibbonSpotlight;
  } | null>(null);

  useEffect(() => {
    let active = true;
    scanLocalVault(customVaultDir || undefined)
      .then((res) => {
        if (!active) return;
        setVaultPdfs(res.items.filter((it) => it.ext.toLowerCase() === 'pdf'));
      })
      .catch(() => {
        if (active) setVaultPdfs([]);
      });
    return () => {
      active = false;
    };
  }, [customVaultDir]);

  const modulePdfsMap = useMemo(() => {
    const map = new Map<string, VaultItem[]>();
    for (const mod of CURRICULUM_MODULES) {
      map.set(mod.id, resolveModulePdfs(mod, vaultPdfs));
    }
    return map;
  }, [vaultPdfs]);

  const handleOpenPdfFile = async (mod: CurriculumModule, file?: VaultItem) => {
    setPdfNotice(null);
    const target = file ?? modulePdfsMap.get(mod.id)?.[0];
    if (!isDesktop) {
      setPdfNotice(
        lang === 'vi'
          ? 'Tính năng mở file PDF giáo trình cục bộ chỉ hoạt động trên ứng dụng desktop MOS Desk.'
          : 'Opening local slide PDFs requires the MOS Desk desktop app.'
      );
      return;
    }
    if (!target) {
      setPdfNotice(
        lang === 'vi'
          ? `Không tìm thấy file PDF cho ${mod.chapterCode} trong thư mục Kho tài liệu.`
          : `Could not find a slide PDF for ${mod.chapterCode} in the Study Materials folder.`
      );
      return;
    }
    try {
      await openLocalFile(target.path);
    } catch (err) {
      setPdfNotice(String(err));
    }
  };

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CURRICULUM_MODULES.filter((m) => {
      if (subjectFilter !== 'all' && m.subject !== subjectFilter) return false;
      if (!q) return true;
      const hay = [
        m.titleVi,
        m.titleEn,
        m.weekLabel,
        m.weekLabelEn,
        m.chapterCode,
        ...m.skillsVi,
        ...m.skillsEn,
        ...m.ribbonPaths,
        m.examTipVi,
        m.examTipEn,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [subjectFilter, search]);

  const filteredDiff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return VERSION_DIFF_MATRIX.filter((row) => {
      if (subjectFilter !== 'all' && row.subject !== subjectFilter) return false;
      if (!q) return true;
      const hay = [
        row.topicVi,
        row.topicEn,
        row.v2016Vi,
        row.v2019Vi,
        row.v365Vi,
        row.v2016En,
        row.v2019En,
        row.v365En,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [subjectFilter, search]);

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-4 px-4 pt-3 pb-8 sm:px-7">
      {/* Compact Header: Clean Title (left) | Compact Search (right) */}
      <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-[3px] shrink-0 rounded-full bg-[#3b82f6]" />
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
            {t.curriculum.title}
          </h1>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            strokeWidth={1.6}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.curriculum.searchPlaceholder}
            className="h-9 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] pr-8 pl-9 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent-bright)] focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label={t.common.close}
              className="absolute top-1/2 right-2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </header>

      {pdfNotice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          <span>{pdfNotice}</span>
          <button
            type="button"
            onClick={() => setPdfNotice(null)}
            aria-label={t.common.close}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Single Unified Surface Card with Integrated Underline Tabs */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 sm:px-5">
          <div role="tablist" className="flex items-center gap-5">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'syllabus'}
              onClick={() => setSubTab('syllabus')}
              className={`relative py-3 text-[13px] font-medium transition-colors duration-150 ${
                subTab === 'syllabus'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.curriculum.tabSyllabus}
              {subTab === 'syllabus' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#3b82f6]"
                />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'diff'}
              onClick={() => setSubTab('diff')}
              className={`relative py-3 text-[13px] font-medium transition-colors duration-150 ${
                subTab === 'diff'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.curriculum.tabDiff}
              {subTab === 'diff' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#3b82f6]"
                />
              )}
            </button>
          </div>

          {subTab === 'diff' && (
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              MOS {version}
            </span>
          )}
        </div>

        {subTab === 'syllabus' ? (
          filteredModules.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-[var(--text-muted)]">
              {t.vault.emptyFilter}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {filteredModules.map((mod) => {
                const isOpen = expandedId === mod.id;
                const title = lang === 'vi' ? mod.titleVi : mod.titleEn;
                const skills = lang === 'vi' ? mod.skillsVi : mod.skillsEn;
                const tip = lang === 'vi' ? mod.examTipVi : mod.examTipEn;
                const upgrade =
                  lang === 'vi' ? mod.versionUpgradeVi[version] : mod.versionUpgradeEn[version];
                const pdfs = modulePdfsMap.get(mod.id) ?? [];
                const primaryPdf = pdfs[0];

                return (
                  <div
                    key={mod.id}
                    className={isOpen ? 'bg-black/[0.015] dark:bg-white/[0.018]' : ''}
                  >
                    {/* Accordion Header Row */}
                    <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedId(isOpen ? null : mod.id);
                          setActiveRibbonPath(null);
                        }}
                        aria-expanded={isOpen}
                        className="group flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        {isOpen ? (
                          <ChevronDown
                            className="h-4 w-4 shrink-0 text-[var(--text-primary)]"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <ChevronRight
                            className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-colors group-hover:text-[var(--text-primary)]"
                            strokeWidth={1.75}
                          />
                        )}

                        <span className="inline-flex w-[108px] shrink-0 items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                          <OfficeAppLogo subject={mod.subject} className="h-4 w-4" />
                          <span className="truncate">{SUBJECT_LABEL[mod.subject]}</span>
                        </span>

                        <span className="hidden w-11 shrink-0 font-mono text-xs tabular-nums text-[var(--text-muted)] sm:inline">
                          {mod.chapterCode}
                        </span>

                        <span className="truncate text-[13.5px] font-medium text-[var(--text-primary)] transition-colors group-hover:text-[#2563eb] dark:group-hover:text-[#60a5fa]">
                          {title}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-3">
                        <span className="hidden font-mono text-[11px] tabular-nums text-[var(--text-muted)] md:inline">
                          {lang === 'vi' ? mod.weekLabel : mod.weekLabelEn}
                        </span>

                        {/* Direct Open Slide PDF Action */}
                        <button
                          type="button"
                          onClick={() => void handleOpenPdfFile(mod)}
                          title={
                            primaryPdf
                              ? `${t.vault.openPdf} - ${formatVaultDisplayName(primaryPdf, lang)}`
                              : mod.sourcePdfHint ?? t.vault.openPdf
                          }
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[#3b82f6]/45 hover:bg-blue-500/[0.08] hover:text-[#2563eb] dark:hover:text-[#60a5fa]"
                        >
                          <span>{t.vault.openPdf}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Detail Panel */}
                    {isOpen && (
                      <div className="border-t border-[var(--border-hairline)] px-4 pt-4 pb-5 sm:pr-5 sm:pl-11">
                        {/* Version highlight inline line */}
                        <div className="mb-4 border-l-2 border-[#3b82f6] pl-3 text-[13px] leading-relaxed">
                          <span className="font-medium text-[var(--text-primary)]">
                            {t.curriculum.versionNote} (MOS {version}):{' '}
                          </span>
                          <span className="text-[var(--text-secondary)]">{upgrade}</span>
                          <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)]">
                            ({lang === 'vi' ? mod.weekLabel : mod.weekLabelEn})
                          </span>
                        </div>

                        <div className="grid gap-6 lg:grid-cols-12">
                          {/* Left 7 cols: Core Skills */}
                          <div className="lg:col-span-7">
                            <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-secondary)]">
                              {t.curriculum.keySkills}
                            </h3>
                            <ul className="space-y-2 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                              {skills.map((sk, idx) => (
                                <li key={idx} className="flex items-start gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="mt-0.5 shrink-0 font-mono text-xs text-[var(--text-muted)]"
                                  >
                                    -
                                  </span>
                                  <span>{sk}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          {/* Right 5 cols: Interactive Ribbon Breadcrumbs + Exam Tip */}
                          <div className="space-y-4 lg:col-span-5">
                            <div>
                              <div className="mb-2 flex items-center justify-between gap-2">
                                <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                                  {t.curriculum.ribbonPath}
                                </h3>
                                <span className="text-[11px] text-[var(--text-muted)]">
                                  {t.curriculum.ribbonClickHint}
                                </span>
                              </div>
                              <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                                {mod.ribbonPaths.map((rp, idx) => {
                                  const spotlight = resolveRibbonSpotlight(mod.subject, rp);
                                  const isSelected =
                                    activeRibbonPath?.modId === mod.id &&
                                    activeRibbonPath.path === rp;
                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      disabled={!spotlight}
                                      onClick={() => {
                                        if (!spotlight) return;
                                        setActiveRibbonPath(
                                          isSelected ? null : { modId: mod.id, path: rp, spotlight }
                                        );
                                      }}
                                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                                        isSelected
                                          ? 'bg-blue-500/[0.08]'
                                          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                                      }`}
                                    >
                                      {renderRibbonSteps(rp, isSelected)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {activeRibbonPath && activeRibbonPath.modId === mod.id && (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                                  <span className="font-mono">
                                    {activeRibbonPath.spotlight.tab} - {activeRibbonPath.spotlight.group} - {activeRibbonPath.spotlight.command}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setActiveRibbonPath(null)}
                                    className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                  >
                                    {t.curriculum.hideRibbon}
                                  </button>
                                </div>
                                <RibbonSimulator
                                  subject={mod.subject}
                                  spotlight={activeRibbonPath.spotlight}
                                  compact
                                />
                              </div>
                            )}

                            <div className="border-l-2 border-amber-500/75 pl-3 text-xs leading-relaxed">
                              <span className="font-semibold text-amber-700 dark:text-amber-400">
                                {t.curriculum.examTip}:{' '}
                              </span>
                              <span className="text-[var(--text-secondary)]">{tip}</span>
                            </div>
                          </div>
                        </div>

                        {/* Additional slide PDFs for multi-part chapters */}
                        {pdfs.length > 1 && (
                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-3.5">
                            <span className="text-xs font-medium text-[var(--text-muted)]">
                              {lang === 'vi' ? 'Slide PDF liên quan:' : 'Related slide PDFs:'}
                            </span>
                            {pdfs.map((pdf) => (
                              <button
                                key={pdf.id}
                                type="button"
                                onClick={() => void handleOpenPdfFile(mod, pdf)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-2.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[#3b82f6]/45 hover:text-[#2563eb] dark:hover:text-[#60a5fa]"
                              >
                                <span className="max-w-[260px] truncate">
                                  {formatVaultDisplayName(pdf, lang)}
                                </span>
                                <ArrowUpRight className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : (
          /* Version Diff Matrix Table */
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-secondary)]">
                  <th className="px-5 py-3 font-medium">{t.curriculum.colTopic}</th>
                  <th
                    className={`px-4 py-3 font-medium ${
                      version === '2016'
                        ? 'bg-blue-500/[0.08] text-[#2563eb] dark:text-[#60a5fa]'
                        : ''
                    }`}
                  >
                    {t.curriculum.col2016}
                  </th>
                  <th
                    className={`px-4 py-3 font-medium ${
                      version === '2019'
                        ? 'bg-blue-500/[0.08] text-[#2563eb] dark:text-[#60a5fa]'
                        : ''
                    }`}
                  >
                    {t.curriculum.col2019}
                  </th>
                  <th
                    className={`px-4 py-3 font-medium ${
                      version === '365'
                        ? 'bg-blue-500/[0.08] text-[#2563eb] dark:text-[#60a5fa]'
                        : ''
                    }`}
                  >
                    {t.curriculum.col365}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {filteredDiff.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-sm text-[var(--text-muted)]">
                      {t.vault.emptyFilter}
                    </td>
                  </tr>
                ) : (
                  filteredDiff.map((row) => (
                    <tr
                      key={row.id}
                      className="group align-top transition-colors hover:bg-black/[0.015] dark:hover:bg-white/[0.015]"
                    >
                      <td className="relative min-w-[220px] overflow-hidden px-5 py-3.5 [clip-path:inset(0)]">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -right-2 -top-1.5 -rotate-[10deg] select-none opacity-[0.14] transition-[opacity,transform] duration-200 ease-out group-hover:-rotate-[6deg] group-hover:scale-[1.06] group-hover:opacity-[0.23] dark:opacity-[0.16] dark:group-hover:opacity-[0.25]"
                        >
                          <OfficeAppLogo subject={row.subject} className="h-[60px] w-[60px]" />
                        </div>
                        <div className="relative z-10 pr-11">
                          <div className="text-[11.5px] font-medium text-[var(--text-muted)]">
                            {SUBJECT_LABEL[row.subject]}
                          </div>
                          <div className="mt-1 font-medium text-[var(--text-primary)]">
                            {lang === 'vi' ? row.topicVi : row.topicEn}
                          </div>
                        </div>
                      </td>
                      <td
                        className={`min-w-[200px] px-4 py-3.5 leading-relaxed text-[var(--text-secondary)] ${
                          version === '2016' ? 'bg-blue-500/[0.03] text-[var(--text-primary)]' : ''
                        }`}
                      >
                        {lang === 'vi' ? row.v2016Vi : row.v2016En}
                      </td>
                      <td
                        className={`min-w-[200px] px-4 py-3.5 leading-relaxed text-[var(--text-secondary)] ${
                          version === '2019' ? 'bg-blue-500/[0.03] text-[var(--text-primary)]' : ''
                        }`}
                      >
                        {lang === 'vi' ? row.v2019Vi : row.v2019En}
                      </td>
                      <td
                        className={`min-w-[200px] px-4 py-3.5 leading-relaxed text-[var(--text-secondary)] ${
                          version === '365' ? 'bg-blue-500/[0.03] text-[var(--text-primary)]' : ''
                        }`}
                      >
                        {lang === 'vi' ? row.v365Vi : row.v365En}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
