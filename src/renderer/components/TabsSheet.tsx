import React, { useEffect, useState } from 'react';
import { EyeOff, Grid2X2, List, Plus, RotateCcw, Search, Split, Trash2, X } from 'lucide-react';
import type { ClosedTabEntry, TabItem, WorkspaceItem } from '../../shared/types';
import { extractDomain } from '../../engine/filterEngine';
import { SiteFavicon } from './SiteFavicon';

interface TabsSheetProps {
  open: boolean;
  tabs: TabItem[];
  activeTabId: string | null;
  workspaces: WorkspaceItem[];
  activeWorkspaceId: string;
  lastClosed: ClosedTabEntry | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onSelectWorkspace: (id: string) => void;
  onAssignWorkspace: (tabId: string, workspaceId: string) => void;
  onCreateWorkspace: (name: string) => void;
  onSplitView: (ids: [string, string]) => void;
  onExitSplitView: () => void;
  splitViewActive: boolean;
  splitViewSupported: boolean;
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
  workspaces,
  activeWorkspaceId,
  lastClosed,
  onSelectTab,
  onCloseTab,
  onSelectWorkspace,
  onAssignWorkspace,
  onCreateWorkspace,
  onSplitView,
  onExitSplitView,
  splitViewActive,
  splitViewSupported,
  onCreateTab,
  onRestoreClosed,
  onClearAll,
  onCloseView,
}) => {
  const [query, setQuery] = useState('');
  const [workspaceDraft, setWorkspaceDraft] = useState('');
  const [listLayout, setListLayout] = useState(false);
  const [splitSelection, setSplitSelection] = useState<string[]>([]);
  useEffect(() => {
    if (open) {
      setQuery('');
      setSplitSelection([]);
    }
  }, [open]);
  if (!open) return null;
  const visibleTabs = tabs.filter((tab) => {
    const workspaceId = tab.workspaceId ?? 'personal';
    const matchesWorkspace = workspaceId === activeWorkspaceId;
    const searchText = `${tab.title} ${tab.url}`.toLowerCase();
    return matchesWorkspace && searchText.includes(query.trim().toLowerCase());
  });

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
              {workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.name ?? 'Tabs'}
            </span>
            <span className="vx-mono text-[11px] text-zinc-500">{visibleTabs.length} / {tabs.length}</span>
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

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {workspaces.map((workspace) => (
              <button
                key={workspace.id}
                type="button"
                onClick={() => onSelectWorkspace(workspace.id)}
                aria-pressed={workspace.id === activeWorkspaceId}
                className={`shrink-0 rounded-md px-2.5 py-1.5 text-[11px] ${
                  workspace.id === activeWorkspaceId ? 'vx-btn-primary' : 'vx-panel-2 text-zinc-300'
                }`}
              >
                {workspace.name}
              </button>
            ))}
            <form
              className="flex shrink-0 items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                const name = workspaceDraft.trim();
                if (!name) return;
                onCreateWorkspace(name);
                setWorkspaceDraft('');
              }}
            >
              <input
                value={workspaceDraft}
                onChange={(event) => setWorkspaceDraft(event.target.value)}
                aria-label="New workspace name"
                placeholder="Workspace"
                maxLength={24}
                className="w-24 rounded-md border border-white/10 bg-[#09090b] px-2 py-1.5 text-[11px] text-zinc-100"
              />
              <button type="submit" aria-label="Add workspace" className="vx-panel-2 rounded-md p-1.5 text-zinc-300">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
          <div className="flex items-center gap-2">
            <label className="vx-panel-2 flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search tabs"
                placeholder="Search tabs or addresses"
                className="min-w-0 flex-1 bg-transparent text-[11.5px] text-zinc-100 outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => setListLayout((current) => !current)}
              aria-label={listLayout ? 'Show tabs as grid' : 'Show tabs as vertical list'}
              aria-pressed={listLayout}
              className="vx-panel-2 rounded-md p-2 text-zinc-300"
            >
              {listLayout ? <Grid2X2 className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {splitSelection.length === 2 && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#111114] px-3 py-2">
            <span className="text-[11px] text-zinc-400">Two tabs selected for side-by-side view.</span>
            <button
              type="button"
              onClick={() => {
                onSplitView([splitSelection[0], splitSelection[1]]);
                setSplitSelection([]);
              }}
              disabled={!splitViewSupported}
              className="vx-btn-primary flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] disabled:opacity-40"
            >
              <Split className="h-3.5 w-3.5" />
              Split view
            </button>
          </div>
        )}
        {splitViewActive && (
          <button
            type="button"
            onClick={onExitSplitView}
            className="self-start rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-zinc-300"
          >
            Exit split view
          </button>
        )}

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
            <span className="vx-mono text-[11px] text-[var(--vyro-accent)] flex items-center gap-1 shrink-0">
              <RotateCcw className="w-3 h-3" />
              <span>Undo</span>
            </span>
          </button>
        )}

        {/* Responsive Tab Grid */}
        <div className={`flex-1 overflow-y-auto no-scrollbar content-start ${
          listLayout ? 'flex flex-col gap-1.5' : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2'
        }`}>
          {visibleTabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const domain = tab.url.startsWith('vyro://') ? 'home' : extractDomain(tab.url);
            const selectedForSplit = splitSelection.includes(tab.id);
            return (
              <div
                key={tab.id}
                className={`rounded-lg border px-3 py-2.5 flex items-center gap-2.5 transition-colors ${
                  selectedForSplit
                    ? 'bg-[#18181b] border-amber-300/60'
                    : isActive
                    ? 'bg-[#18181b] border-[var(--vyro-accent)]/55'
                    : 'bg-[#111114] border-white/10 hover:border-white/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  aria-label={`Select tab ${tab.title || domain}`}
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
                <select
                  aria-label={`Move ${tab.title || domain} to workspace`}
                  value={tab.workspaceId ?? 'personal'}
                  onChange={(event) => onAssignWorkspace(tab.id, event.target.value)}
                  className="max-w-24 rounded border border-white/10 bg-[#09090b] px-1 py-1 text-[10px] text-zinc-300"
                >
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={tab.url.startsWith('vyro://')}
                  onClick={() => setSplitSelection((current) => {
                    if (current.includes(tab.id)) return current.filter((id) => id !== tab.id);
                    return [...current, tab.id].slice(-2);
                  })}
                  aria-label={`${selectedForSplit ? 'Remove' : 'Select'} ${tab.title || domain} ${selectedForSplit ? 'from' : 'for'} split view`}
                  aria-pressed={selectedForSplit}
                  title={tab.url.startsWith('vyro://') ? 'Open a web page before adding it to split view' : 'Select for split view'}
                  className={`h-7 w-7 shrink-0 rounded-md flex items-center justify-center ${
                    selectedForSplit ? 'text-amber-300' : 'text-zinc-500 hover:text-zinc-100'
                  }`}
                >
                  <Split className="h-3.5 w-3.5" />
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
          {visibleTabs.length === 0 && (
            <p className="col-span-full py-8 text-center text-[12px] text-zinc-500">No matching tabs in this workspace.</p>
          )}
        </div>
      </div>
    </div>
  );
};
