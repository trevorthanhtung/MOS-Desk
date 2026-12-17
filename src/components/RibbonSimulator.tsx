import { useEffect, useState } from 'react';
import { getOfficeRibbonTabs } from '../data/ribbon';
import type { MosSubject, MosVersion } from '../lib/tauri';

interface RibbonSimulatorProps {
  subject: MosSubject;
  version?: MosVersion;
  /** When set, spotlights this Tab -> Group -> Command visually (Training Hint Mode) */
  spotlight?: {
    tab: string;
    group: string;
    command: string;
  };
  /** Interactive challenge callback: fires when user clicks any command */
  onCommandClick?: (tab: string, group: string, command: string) => void;
  /** Compact height for Exam Dock Bar */
  compact?: boolean;
  /** Highlight wrong/right clicked command in interactive challenge mode */
  feedbackCommand?: { tab: string; command: string; correct: boolean } | null;
}

const ACCENT_TAB: Record<MosSubject, string> = {
  word: 'text-[#2563eb] dark:text-[#60a5fa]',
  excel: 'text-emerald-700 dark:text-emerald-400',
  powerpoint: 'text-orange-600 dark:text-orange-400',
};

const ACCENT_LINE: Record<MosSubject, string> = {
  word: 'bg-[#2563eb] dark:bg-[#60a5fa]',
  excel: 'bg-emerald-500',
  powerpoint: 'bg-orange-500',
};

const ACCENT_BTN: Record<MosSubject, string> = {
  word: 'border-[#2563eb] bg-blue-500/12 text-[#1d4ed8] dark:border-[#60a5fa] dark:bg-blue-500/20 dark:text-[#93c5fd]',
  excel:
    'border-emerald-600 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-300',
  powerpoint:
    'border-orange-600 bg-orange-500/12 text-orange-700 dark:border-orange-400 dark:bg-orange-500/20 dark:text-orange-300',
};

export function RibbonSimulator({
  subject,
  version = '365',
  spotlight,
  onCommandClick,
  compact = false,
  feedbackCommand,
}: RibbonSimulatorProps) {
  const tabs = getOfficeRibbonTabs(subject, version);
  const [selectedTab, setSelectedTab] = useState<string>(
    spotlight?.tab ?? tabs[1]?.name ?? tabs[0].name
  );

  useEffect(() => {
    if (spotlight?.tab) {
      setSelectedTab(spotlight.tab);
    } else if (!tabs.some((t) => t.name === selectedTab)) {
      setSelectedTab(tabs[1]?.name ?? tabs[0].name);
    }
  }, [subject, version, spotlight?.tab]);

  const activeTabDef = tabs.find((t) => t.name === selectedTab) ?? tabs[0];

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[#eef2f8] dark:bg-[#0e1526]">
      {/* Office-style Ribbon Tab Strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 pt-1">
        {tabs.map((tab) => {
          const isCurrent = tab.name === activeTabDef.name;
          const isSpotTab = spotlight?.tab === tab.name;
          return (
            <button
              key={tab.name}
              type="button"
              onClick={() => setSelectedTab(tab.name)}
              className={`relative shrink-0 rounded-t-lg transition-colors duration-150 ${
                compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-[13px]'
              } font-medium ${
                isCurrent
                  ? `bg-[#eef2f8] dark:bg-[#0e1526] ${ACCENT_TAB[subject]}`
                  : isSpotTab
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.name}
              {(isCurrent || isSpotTab) && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-2.5 bottom-0 h-[2px] rounded-full ${
                    isCurrent ? ACCENT_LINE[subject] : 'bg-amber-500'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Ribbon Groups separated by crisp vertical hairlines */}
      <div className="flex items-stretch divide-x divide-[var(--border-strong)] overflow-x-auto">
        {activeTabDef.groups.map((grp) => {
          const isSpotGroup =
            spotlight?.tab === activeTabDef.name && spotlight?.group === grp.name;
          return (
            <div
              key={grp.name}
              className={`flex shrink-0 flex-col justify-between ${
                compact ? 'px-3 py-2.5' : 'px-3 py-3'
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {grp.commands.map((cmd) => {
                  const isSpotCmd =
                    spotlight?.tab === activeTabDef.name && spotlight?.command === cmd;
                  const isFb =
                    feedbackCommand &&
                    feedbackCommand.tab === activeTabDef.name &&
                    feedbackCommand.command === cmd;

                  let btnCls =
                    'border-slate-300/80 bg-white text-[var(--text-primary)] shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:border-[#3b82f6] hover:text-[#2563eb] dark:border-slate-700/80 dark:bg-[#162038] dark:hover:border-[#60a5fa] dark:hover:text-[#93c5fd]';
                  if (isFb) {
                    btnCls = feedbackCommand.correct
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                      : 'border-rose-600 bg-rose-600 text-white shadow-xs';
                  } else if (isSpotCmd) {
                    btnCls = ACCENT_BTN[subject];
                  }

                  return (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => onCommandClick?.(activeTabDef.name, grp.name, cmd)}
                      className={`inline-flex items-center rounded-lg border font-medium transition-colors duration-150 ${
                        compact ? 'px-2.5 py-1 text-xs' : 'min-h-[34px] px-2.5 py-1 text-[12.5px]'
                      } ${btnCls}`}
                    >
                      {cmd}
                    </button>
                  );
                })}
              </div>
              <div
                className={`mt-2.5 text-center font-medium ${
                  compact ? 'text-[10.5px]' : 'text-[11.5px]'
                } ${isSpotGroup ? ACCENT_TAB[subject] : 'text-[var(--text-secondary)]'}`}
              >
                {grp.name}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
