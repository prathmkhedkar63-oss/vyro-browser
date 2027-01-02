import React from 'react';
import { EyeOff, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { ClosedTabEntry, TabItem } from '../../shared/types';
import { extractDomain } from '../../engine/filterEngine';
import { SiteFavicon } from './SiteFavicon';

interface TabsSheetProps {
  open: boolean;
  tabs: TabItem[];
  activeTabId: string | null;
  lastClosed: ClosedTabEntry | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onCreateTab: (isPrivate?: boolean) => void;
  onRestoreClosed: () => void;
  onClearAll: () => void;
  onCloseView: () => void;
}

/**
 * Minimal flat monochrome tab switcher for both mobile (1 col) and desktop (2-3 col).
 */
export const TabsSheet: React.FC<TabsSheetProps> = ({
  open,
  tabs,
  activeTabId,
  lastClosed,
  onSelectTab,
  onCloseTab,
  onCreateTab,
  onRestoreClosed,
  onClearAll,
  onCloseView,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 bg-[#09090b] flex flex-col px-4 pt-4 pb-5"
      role="dialog"
      aria-label="Tab Switcher"
    >
      <div className="max-w-4xl w-full mx-auto flex flex-col flex-1 min-h-0 gap-3">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="vx-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-zinc-100">
              Tabs
            </span>
            <span className="vx-mono text-[11px] text-zinc-500">{tabs.length}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onCreateTab(false)}
              className="vx-btn-primary h-8 px-2.5 rounded-lg text-[11.5px] font-medium flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={() => onCreateTab(true)}
              className="vx-panel h-8 px-2.5 rounded-lg text-[11.5px] text-zinc-200 hover:border-white/25 flex items-center gap-1"
            >
              <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
              <span>Private</span>
            </button>
            <button
              type="button"
              onClick={onClearAll}
              className="vx-panel h-8 px-2.5 rounded-lg text-[11.5px] text-zinc-400 hover:text-rose-300 hover:border-rose-400/30 flex items-center gap-1"
              aria-label="Clear session tabs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
            <button
              type="button"
              onClick={onCloseView}
              aria-label="Close Tab Switcher"
              className="vx-panel w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Restore recently closed tab */}
        {lastClosed && (
          <button
            type="button"
            onClick={onRestoreClosed}
            className="vx-panel rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-left hover:border-white/25"
          >
            <span className="text-[12px] text-zinc-300 truncate">
              Closed: {lastClosed.tab.title || extractDomain(lastClosed.tab.url)}
            </span>
            <span className="vx-mono text-[11px] text-[#3ee6c1] flex items-center gap-1 shrink-0">
              <RotateCcw className="w-3 h-3" />
              <span>Undo</span>
            </span>
          </button>
        )}

        {/* Responsive Tab Grid */}
        <div className="flex-1 overflow-y-auto no-scrollbar grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 content-start">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const domain = tab.url.startsWith('vyro://') ? 'home' : extractDomain(tab.url);
            return (
              <div
                key={tab.id}
                className={`rounded-lg border px-3 py-2.5 flex items-center gap-2.5 transition-colors ${
                  isActive
                    ? 'bg-[#18181b] border-[#3ee6c1]/55'
                    : 'bg-[#111114] border-white/10 hover:border-white/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                >
                  <SiteFavicon url={tab.url} title={tab.title} size={24} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12.5px] font-medium text-zinc-100 truncate">
                        {tab.title || domain}
                      </span>
                      {tab.isPrivate && (
                        <span className="vx-mono text-[9.5px] uppercase px-1 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-white/10 shrink-0">
                          Priv
                        </span>
                      )}
                    </div>
                    <span className="vx-mono text-[10.5px] text-zinc-500 truncate block">{domain}</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  aria-label={`Close tab ${tab.title || domain}`}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-100 hover:bg-white/10 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
