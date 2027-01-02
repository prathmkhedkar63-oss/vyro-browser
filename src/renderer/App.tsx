import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Layers,
  Lock,
  Minus,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Terminal,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  BrowserUtilityAction,
  ClosedTabEntry,
  HistoryEntry,
  PrivacyStats,
  ShortcutItem,
  TabItem,
  VyroSettings,
  YouTubeShieldDiagnostics,
} from '../shared/types';
import { extractDomain, getDefaultFilterLists } from '../engine/filterEngine';
import { runCommand } from '../engine/controlApi';
import { safeSetElementHtml } from '../utils/sanitize';
import { VyroLogo } from './components/VyroLogo';
import { SiteFavicon } from './components/SiteFavicon';
import { SearchEngineSlider } from './components/SearchEngineSlider';
import { AgentDrawer } from './components/AgentDrawer';
import { TabsSheet } from './components/TabsSheet';
import { PrivacyCenter } from './components/PrivacyCenter';
import { LibraryAndVault } from './components/LibraryAndVault';
import {
  BrowserMenuSheet,
  type MenuSection,
  OfflineStateCard,
  OmniboxOverlay,
  OnboardingModal,
  QrShareDialog,
  SettingsSheet,
} from './components/OmniboxAndMenus';

export const App: React.FC = () => {
  const [tabs, setTabs] = useState<TabItem[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [lastClosed, setLastClosed] = useState<ClosedTabEntry | null>(null);
  const [privacy, setPrivacy] = useState<PrivacyStats>({
    globalShieldsEnabled: true,
    adsBlocked: 0,
    trackersBlocked: 0,
    scriptsBlocked: 0,
    totalBlocked: 0,
    dataSavedKb: 0,
    dohProvider: 'cloudflare',
    exceptions: [],
    filterLists: getDefaultFilterLists(),
  });
  const [diagnostics, setDiagnostics] = useState<YouTubeShieldDiagnostics | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [shortcuts, setShortcuts] = useState<ShortcutItem[]>([]);
  const [settings, setSettings] = useState<VyroSettings>({
    searchEngine: 'duckduckgo',
    doHProvider: 'cloudflare',
    preserveYoutubeOnWipe: true,
    doubleClickVolumeTrackSkip: false,
    backgroundAudioEnabled: true,
    defaultSpeed: 1,
    defaultEq: 'flat',
    reducedMotionOverride: 'system',
    githubRepo: 'prathmkhedkar63-oss/vyro-browser',
    onboardingComplete: true,
    showFloatingHeadphones: false,
    showFloatingTabBubble: false,
  });

  // Overlay & UI states
  const [omniboxOpen, setOmniboxOpen] = useState(false);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [librarySection, setLibrarySection] = useState<'bookmarks' | 'history' | 'downloads' | 'offline' | 'vault' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [agentDrawerOpen, setAgentDrawerOpen] = useState(false);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [readerHtml, setReaderHtml] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [bundleStale, setBundleStale] = useState(false);
  const [refreshingBundle, setRefreshingBundle] = useState(false);
  const [dockCompact, setDockCompact] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [agentStatus, setAgentStatus] = useState<{
    enabled: boolean;
    paused: boolean;
    recentCount: number;
    lastActionLabel: string;
  }>({ enabled: false, paused: false, recentCount: 0, lastActionLabel: '' });

  const readerRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);

  const isElectron = window.vyro?.system.getPlatform() === 'electron';
  const isMobilePreview = window.vyro?.system.isMobilePreview() ?? false;

  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) ?? tabs[0], [tabs, activeTabId]);
  const currentDomain = useMemo(() => extractDomain(activeTab?.url ?? 'vyro://home'), [activeTab?.url]);
  const isHome = !activeTab || activeTab.url.startsWith('vyro://');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2200);
  }, []);

  // Memoized overlay & find-bar handlers (hardware-back safeguard)
  const closeAllOverlays = useCallback(() => {
    setOmniboxOpen(false);
    setTabsOpen(false);
    setMenuOpen(false);
    setPrivacyOpen(false);
    setLibrarySection(null);
    setSettingsOpen(false);
    setQrOpen(false);
    setAgentDrawerOpen(false);
    setReaderHtml(null);
  }, []);

  const handleCloseFindBar = useCallback(() => {
    setFindBarOpen(false);
    setFindQuery('');
    window.vyro?.tabs.runUtility('findInPage', { query: '' }).catch(() => {});
  }, []);

  const anyOverlayOpen =
    omniboxOpen ||
    tabsOpen ||
    menuOpen ||
    privacyOpen ||
    Boolean(librarySection) ||
    settingsOpen ||
    qrOpen ||
    agentDrawerOpen ||
    Boolean(readerHtml) ||
    !settings.onboardingComplete;

  useEffect(() => {
    if (!window.vyro?.system.getAgentStatus) return;
    window.vyro.system.getAgentStatus().then(setAgentStatus).catch(() => {});
    const off = window.vyro.system.onAgentStatus?.(setAgentStatus);
    return () => { off?.(); };
  }, []);

  // Initial data sync & native IPC subscriptions
  useEffect(() => {
    const api = window.vyro;
    if (!api) return;
    Promise.all([
      api.tabs.list(),
      api.tabs.getActiveId(),
      api.privacy.getStats(),
      api.privacy.getYouTubeDiagnostics(),
      api.bookmarks.list(),
      api.history.list(),
      api.shortcuts.list(),
      api.settings.get(),
    ])
      .then(([tList, aId, pStats, diag, bms, hist, sc, st]) => {
        setTabs(tList);
        setActiveTabId(aId ?? tList[0]?.id ?? null);
        setPrivacy(pStats);
        setDiagnostics(diag);
        setBookmarks(bms);
        setHistory(hist);
        setShortcuts(sc);
        setSettings(st);
      })
      .catch(() => {});

    const unsubState = api.system.onStateSync?.(({ tabs: nextTabs, activeTabId: nextId }) => {
      setTabs(nextTabs);
      setActiveTabId(nextId);
    });
    const unsubBundle = api.system.onBundleUpdated?.(({ stale }) => setBundleStale(stale));
    const unsubScroll = api.system.onWebviewScroll?.((dir) => {
      if (!isHome) setDockCompact(dir === 'down');
    });
    const unsubChrome = api.system.onChromeAction?.(async (action) => {
      if (action === 'back') await api.tabs.goBack();
      else if (action === 'forward') await api.tabs.goForward();
      else if (action === 'newTab') {
        await api.tabs.create({ url: 'vyro://home', activate: true });
        setTabs(await api.tabs.list());
        setActiveTabId(await api.tabs.getActiveId());
      } else if (action === 'omnibox') setOmniboxOpen(true);
      else if (action === 'expandDock') setDockCompact(false);
      else if (action === 'tabs') setTabsOpen(true);
      else if (action === 'menu') setMenuOpen(true);
      else if (action === 'privacy') setPrivacyOpen(true);
    });
    if (isMobilePreview) {
      api.system.checkBundleUpdated?.().then(({ stale }) => setBundleStale(stale)).catch(() => {});
    }
    return () => {
      unsubState?.();
      unsubBundle?.();
      unsubScroll?.();
      unsubChrome?.();
    };
  }, [isMobilePreview, isHome]);

  // Single visualViewport listener to avoid keyboard/toolbar overlap
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const handleViewport = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(diff > 40 ? diff : 0);
    };
    vv.addEventListener('resize', handleViewport);
    return () => vv.removeEventListener('resize', handleViewport);
  }, []);

  useEffect(() => {
    window.vyro?.system.setOverlaysOpen?.(anyOverlayOpen).catch(() => {});
  }, [anyOverlayOpen]);

  useEffect(() => {
    if (isHome) setDockCompact(false);
  }, [isHome]);

  useEffect(() => {
    const syncInsets = () => {
      const topEl = isHome ? headerRef.current : inspectorRef.current;
      const top = topEl ? Math.ceil(topEl.getBoundingClientRect().bottom) : 0;
      const viewportHeight = window.innerHeight;
      const bottom = footerRef.current ? Math.ceil(viewportHeight - footerRef.current.getBoundingClientRect().top) : 48;
      window.vyro?.system.setViewportInsets?.({ top, bottom, viewportHeight }).catch(() => {});
    };
    syncInsets();
    const timer = window.setTimeout(syncInsets, 200);
    window.addEventListener('resize', syncInsets);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncInsets);
    if (observer && footerRef.current) observer.observe(footerRef.current);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', syncInsets);
      observer?.disconnect();
    };
  }, [isHome, findBarOpen, isMobilePreview, dockCompact]);

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Hardware-back / Escape handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (findBarOpen) handleCloseFindBar();
        else if (anyOverlayOpen) closeAllOverlays();
      }
    };
    const onPopState = () => {
      if (findBarOpen) handleCloseFindBar();
      else if (anyOverlayOpen) closeAllOverlays();
      else window.vyro?.tabs.goBack().catch(() => {});
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
    };
  }, [anyOverlayOpen, findBarOpen, closeAllOverlays, handleCloseFindBar]);

  useEffect(() => {
    if (readerHtml && readerRef.current) {
      safeSetElementHtml(readerRef.current, readerHtml);
    }
  }, [readerHtml]);

  const handleNavigate = useCallback(async (queryOrUrl: string) => {
    if (queryOrUrl.trim().startsWith('>')) {
      try {
        showToast(await runCommand(queryOrUrl));
        setSettings(await window.vyro.settings.get());
        setTabs(await window.vyro.tabs.list());
        setActiveTabId(await window.vyro.tabs.getActiveId());
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Command failed');
      }
      return;
    }
    const updated = await window.vyro.tabs.navigate(queryOrUrl);
    if (updated) {
      setTabs(await window.vyro.tabs.list());
      setHistory(await window.vyro.history.list());
    }
  }, [showToast]);

  const handlePanicWipe = useCallback(async () => {
    const res = await window.vyro.privacy.panicWipe({ preserveYoutube: settings.preserveYoutubeOnWipe });
    setTabs(await window.vyro.tabs.list());
    setActiveTabId(await window.vyro.tabs.getActiveId());
    setHistory(await window.vyro.history.list());
    closeAllOverlays();
    showToast(res.preservedYoutube ? 'Session cleared · YouTube preserved' : 'Session cleared');
  }, [settings.preserveYoutubeOnWipe, closeAllOverlays, showToast]);

  const handleUtility = useCallback(
    async (action: BrowserUtilityAction) => {
      if (action === 'findInPage') {
        setFindBarOpen(true);
      } else if (action === 'desktopMode' && activeTab) {
        await window.vyro.tabs.setDesktopMode(activeTab.id, !activeTab.isDesktopMode);
        setTabs(await window.vyro.tabs.list());
      } else if (action === 'readerMode') {
        const res = await window.vyro.tabs.runUtility('readerMode');
        setReaderHtml(
          res.data
            ? `<h1>${activeTab?.title ?? 'Reader'}</h1><p>${res.data.replace(/</g, '&lt;')}</p>`
            : `<h1>${activeTab?.title ?? 'Reader Mode'}</h1><p>Clean reader view active.</p>`,
        );
      } else if (action === 'qrShare') {
        setQrOpen(true);
      } else if (action === 'screenshot') {
        await window.vyro.tabs.captureScreenshot();
        showToast('Screenshot saved');
      } else if (action === 'shareSheet' && navigator.share) {
        navigator.share({ title: activeTab?.title, url: activeTab?.url }).catch(() => {});
      }
    },
    [activeTab, showToast],
  );

  const handleMenuSection = useCallback(async (sec: MenuSection) => {
    if (sec === 'privacy') setPrivacyOpen(true);
    else if (sec === 'bookmarks' || sec === 'history' || sec === 'downloads' || sec === 'vault') setLibrarySection(sec);
    else if (sec === 'agent') setAgentDrawerOpen(true);
    else if (sec === 'settings') setSettingsOpen(true);
    else if (sec === 'privateTab') {
      await window.vyro.tabs.create({ url: 'vyro://home', isPrivate: true, activate: true });
      setTabs(await window.vyro.tabs.list());
      setActiveTabId(await window.vyro.tabs.getActiveId());
    }
  }, []);

  const rootClasses = `vyro-root h-screen w-screen flex flex-col bg-[#09090b] text-zinc-100 overflow-hidden relative ${
    settings.reducedMotionOverride === 'reduce' ? 'vyro-reduced-motion' : ''
  }`;

  return (
    <div className={rootClasses} style={{ paddingBottom: keyboardOffset }}>
      {/* Mobile APK Preview Inspector Controls */}
      {isMobilePreview && (
        <div
          ref={inspectorRef}
          data-vyro-inspector="true"
          className="shrink-0 z-50 h-8 px-3 bg-[#09090b] border-b border-white/10 flex items-center justify-between select-none"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          <div className="flex items-center gap-2">
            <span className={`w-1.5 h-1.5 rounded-full ${bundleStale ? 'bg-amber-400' : 'bg-[#3ee6c1]'}`} />
            <span className="vx-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
              Mobile Inspector
            </span>
          </div>
          <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
            <button
              type="button"
              onClick={async () => {
                setRefreshingBundle(true);
                try {
                  await window.vyro.system.refreshMobileBundle();
                  setBundleStale(false);
                } finally {
                  setRefreshingBundle(false);
                }
              }}
              aria-label="Refresh mobile preview"
              className={`px-2 py-0.5 rounded-md border text-[10px] vx-mono flex items-center gap-1 ${
                bundleStale
                  ? 'border-amber-400/40 text-amber-300 bg-amber-500/10'
                  : 'border-white/10 text-zinc-300 hover:bg-white/5'
              }`}
            >
              <RefreshCw className={`w-3 h-3 ${refreshingBundle ? 'animate-spin' : ''}`} />
              <span>{bundleStale ? 'Update' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.vyro.system.minimizeWindow?.()}
              aria-label="Minimize window"
              className="w-6 h-6 rounded-md hover:bg-white/10 flex items-center justify-center text-zinc-400"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => window.vyro.system.closeWindow?.()}
              aria-label="Close window"
              className="w-6 h-6 rounded-md hover:bg-rose-500/30 flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Minimal Top Bar: Home only */}
      {isHome ? (
        <header
          ref={headerRef}
          className="shrink-0 z-20 h-12 px-4 bg-[#09090b] border-b border-white/[0.07] flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2.5">
            <VyroLogo size="md" privateMode={activeTab?.isPrivate} />
            {activeTab?.isPrivate && (
              <span className="vx-mono text-[10px] uppercase tracking-[0.12em] text-zinc-400 border border-white/15 px-1.5 py-0.5 rounded">
                Private
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="vx-panel hover:border-white/25 h-7 px-2.5 rounded-md vx-mono text-[10.5px] text-zinc-200 flex items-center gap-1.5"
            >
              <Shield className={`w-3 h-3 ${privacy.globalShieldsEnabled ? 'text-[#3ee6c1]' : 'text-amber-400'}`} />
              <span>{privacy.totalBlocked} Blocked</span>
            </button>
            <button
              type="button"
              onClick={() => setAgentDrawerOpen(true)}
              aria-label="Open Agent & CLI Drawer"
              className={`h-7 px-2 rounded-md border vx-mono text-[10px] font-medium flex items-center gap-1 ${
                agentStatus.enabled && !agentStatus.paused
                  ? 'border-[#3ee6c1]/40 text-[#3ee6c1] bg-[#3ee6c1]/10'
                  : 'border-white/10 text-zinc-300 bg-[#111114] hover:border-white/25'
              }`}
            >
              <Terminal className="w-3 h-3" />
              <span>{agentStatus.enabled ? (agentStatus.paused ? 'PAUSED' : 'AGENT') : 'CLI'}</span>
            </button>
          </div>
        </header>
      ) : activeTab?.isLoading ? (
        <div className="shrink-0 w-full h-[2px] bg-white/[0.06] overflow-hidden z-20">
          <div className="h-full vx-load-bar w-[72%]" />
        </div>
      ) : null}

      {/* Find-in-Page Bar */}
      {findBarOpen && (
        <div className="shrink-0 px-4 py-2 bg-[#111114] border-b border-white/10 flex items-center gap-2 z-20">
          <Search className="w-3.5 h-3.5 text-zinc-400" />
          <input
            type="search"
            autoFocus
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              window.vyro.tabs.runUtility('findInPage', { query: e.target.value });
            }}
            placeholder="Find in page..."
            className="flex-1 bg-transparent text-[13px] text-zinc-100 focus:outline-none"
          />
          <button type="button" onClick={handleCloseFindBar} aria-label="Close find bar" className="text-zinc-500 hover:text-zinc-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className={`flex-1 overflow-y-auto no-scrollbar ${isHome ? 'px-4 py-6 sm:py-10' : 'p-0'}`}>
        {offline && <OfflineStateCard onRetry={() => setOffline(!navigator.onLine)} />}

        {isHome ? (
          <div className="max-w-xl mx-auto flex flex-col gap-5">
            {/* Search / URL / >command input trigger */}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setOmniboxOpen(true)}
                className="vx-panel hover:border-white/25 rounded-lg px-3.5 py-3 flex items-center gap-2.5 w-full text-left transition-colors"
              >
                <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                <span className="flex-1 vx-mono text-[13px] text-zinc-500 truncate">
                  Search, URL, or &gt;command
                </span>
                <span className="vx-mono px-1.5 py-0.5 rounded bg-[#18181b] border border-white/10 text-[10px] uppercase text-zinc-300 shrink-0">
                  {settings.searchEngine === 'duckduckgo' ? 'DDG' : settings.searchEngine}
                </span>
              </button>

              <SearchEngineSlider
                value={settings.searchEngine}
                compact
                onChange={async (engine) => {
                  const updated = await window.vyro.settings.update({ searchEngine: engine });
                  setSettings(updated);
                  showToast(`Engine: ${engine}`);
                }}
              />
            </div>

            {/* Favorites Grid (responsive mobile 4-col, desktop 4-8 col) */}
            <section aria-label="Favorites">
              <div className="flex items-center justify-between mb-2 px-0.5">
                <span className="vx-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">Favorites</span>
                <button
                  type="button"
                  onClick={() => setTabsOpen(true)}
                  className="vx-mono text-[10.5px] text-zinc-400 hover:text-zinc-100"
                >
                  {tabs.length} Open
                </button>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {shortcuts.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleNavigate(sc.url)}
                    className="vx-panel hover:border-white/25 rounded-lg py-3 px-2 flex flex-col items-center gap-1.5 transition-colors"
                  >
                    <SiteFavicon url={sc.url} title={sc.title} size={24} />
                    <span className="text-[11px] font-medium text-zinc-300 truncate max-w-full">{sc.title}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* One-line Monospace Telemetry Strip */}
            <div className="vx-panel rounded-lg px-3 py-2 flex items-center justify-between gap-2 vx-mono text-[10.5px] text-zinc-400">
              <span className="flex items-center gap-2 min-w-0 truncate">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${privacy.globalShieldsEnabled ? 'bg-[#3ee6c1]' : 'bg-amber-400'}`} />
                <span className="truncate">
                  {privacy.globalShieldsEnabled ? 'SHIELD ON' : 'SHIELD PAUSED'} · {privacy.totalBlocked} blk · DoH · {tabs.length} tabs
                </span>
              </span>
              <button
                type="button"
                onClick={() => setAgentDrawerOpen(true)}
                className="text-zinc-300 hover:text-[#3ee6c1] shrink-0"
              >
                {agentStatus.enabled ? (agentStatus.paused ? 'agent:paused' : 'agent:ready') : 'agent:cli'}
              </button>
            </div>
          </div>
        ) : (
          /* Edge-to-edge Active Browsing (WebContentsView on Electron / VyroWebViewPlugin on Android / fallback iframe) */
          <div className="h-full flex flex-col">
            {!isElectron && window.vyro?.system.getPlatform() !== 'android' && (
              <iframe
                title={activeTab.title}
                src={activeTab.url}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                className="w-full flex-1 bg-white"
              />
            )}
          </div>
        )}
      </main>

      {/* Reader Mode Modal */}
      {readerHtml && (
        <div className="fixed inset-0 z-40 bg-[#09090b] overflow-y-auto px-5 py-6">
          <div className="max-w-2xl mx-auto">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-white/10">
              <span className="vx-mono text-[11px] uppercase tracking-[0.14em] text-zinc-400">Reader Mode</span>
              <button
                type="button"
                onClick={() => setReaderHtml(null)}
                aria-label="Close Reader Mode"
                className="vx-panel w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div ref={readerRef} className="prose prose-invert max-w-none text-zinc-200 leading-relaxed" />
          </div>
        </div>
      )}

      {/* Minimal Collapsible Bottom Navigation Dock */}
      <footer
        ref={footerRef}
        className={`shrink-0 z-30 flex items-center justify-center bg-[#09090b] transition-all duration-150 ${
          !isHome && dockCompact
            ? isElectron
              ? 'h-0 overflow-hidden border-0 p-0'
              : 'h-10 px-2'
            : 'h-13 px-2 border-t border-white/[0.08]'
        }`}
      >
        {!isHome && dockCompact ? (
          <div className="vx-panel rounded-lg h-7 px-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOmniboxOpen(true)}
              className="min-w-0 flex items-center gap-1.5 vx-mono text-[11px] text-zinc-200"
            >
              <Lock className="w-3 h-3 text-[#3ee6c1] shrink-0" />
              <span className="truncate max-w-[140px]">{currentDomain}</span>
            </button>
            <button
              type="button"
              onClick={() => setDockCompact(false)}
              aria-label="Expand browser bar"
              className="vx-mono text-[10.5px] text-zinc-400 hover:text-zinc-100 flex items-center gap-0.5 shrink-0"
            >
              <span>{tabs.length}</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <nav
            aria-label="Browser Navigation Dock"
            className="w-full max-w-2xl h-10 flex items-center justify-between gap-1"
          >
            <button
              type="button"
              onClick={() => window.vyro.tabs.goBack()}
              aria-label="Back"
              className="w-8 h-8 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => window.vyro.tabs.goForward()}
              aria-label="Forward"
              className="w-8 h-8 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setOmniboxOpen(true)}
              aria-label="Search or enter address"
              className="flex-1 min-w-0 h-8 px-2.5 rounded-md vx-panel hover:border-white/25 vx-mono text-[11.5px] text-zinc-200 flex items-center justify-center gap-1.5"
            >
              {isHome ? (
                <Search className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
              ) : (
                <Lock className="w-3 h-3 shrink-0 text-[#3ee6c1]" />
              )}
              <span className="truncate">{isHome ? 'Search or >cmd' : currentDomain}</span>
            </button>
            {isHome && (
              <button
                type="button"
                onClick={async () => {
                  await window.vyro.tabs.create({ url: 'vyro://home', activate: true });
                  setTabs(await window.vyro.tabs.list());
                  setActiveTabId(await window.vyro.tabs.getActiveId());
                }}
                aria-label="New Tab"
                className="w-8 h-8 rounded-md vx-panel-2 hover:border-white/25 flex items-center justify-center text-zinc-100 shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setTabsOpen(true)}
              aria-label="Open Tab Switcher"
              className="h-8 px-2 rounded-md vx-panel hover:border-white/25 vx-mono text-[11px] text-zinc-200 flex items-center gap-1 shrink-0"
            >
              <Layers className="w-3.5 h-3.5 text-zinc-400" />
              <span>{tabs.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open Menu"
              className="w-8 h-8 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {!isHome && (
              <button
                type="button"
                onClick={() => setDockCompact(true)}
                aria-label="Minimize bar to full-screen"
                className="w-8 h-8 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.06]"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            )}
          </nav>
        )}
      </footer>

      {/* Sheets & Modals */}
      <OmniboxOverlay
        open={omniboxOpen}
        initialValue={activeTab?.url ?? ''}
        activeEngine={settings.searchEngine}
        bookmarks={bookmarks}
        history={history}
        onChangeEngine={async (searchEngine) => setSettings(await window.vyro.settings.update({ searchEngine }))}
        onSubmit={handleNavigate}
        onClose={() => setOmniboxOpen(false)}
      />
      <TabsSheet
        open={tabsOpen}
        tabs={tabs}
        activeTabId={activeTabId}
        lastClosed={lastClosed}
        onSelectTab={async (id) => {
          await window.vyro.tabs.switch(id);
          setActiveTabId(id);
          setTabsOpen(false);
        }}
        onCloseTab={async (id) => {
          const res = await window.vyro.tabs.close(id);
          setLastClosed(res.closed);
          setTabs(await window.vyro.tabs.list());
          setActiveTabId(res.activeId);
        }}
        onCreateTab={async (isPrivate) => {
          await window.vyro.tabs.create({ url: 'vyro://home', isPrivate, activate: true });
          setTabs(await window.vyro.tabs.list());
          setActiveTabId(await window.vyro.tabs.getActiveId());
          setTabsOpen(false);
        }}
        onRestoreClosed={async () => {
          await window.vyro.tabs.restoreClosed();
          setLastClosed(null);
          setTabs(await window.vyro.tabs.list());
          setActiveTabId(await window.vyro.tabs.getActiveId());
        }}
        onClearAll={handlePanicWipe}
        onCloseView={() => setTabsOpen(false)}
      />
      <BrowserMenuSheet
        open={menuOpen}
        isDesktopMode={Boolean(activeTab?.isDesktopMode)}
        onOpenSection={handleMenuSection}
        onUtility={handleUtility}
        onPanicWipe={handlePanicWipe}
        onClose={() => setMenuOpen(false)}
      />
      <PrivacyCenter
        open={privacyOpen}
        currentDomain={currentDomain}
        stats={privacy}
        diagnostics={diagnostics}
        onToggleGlobal={async (enabled) => {
          await window.vyro.privacy.toggleGlobalShields(enabled);
          setPrivacy(await window.vyro.privacy.getStats());
        }}
        onSetException={async (dom, paused) => {
          await window.vyro.privacy.setSiteException(dom, paused);
          setPrivacy(await window.vyro.privacy.getStats());
        }}
        onChangeDoh={async (doHProvider) => {
          setSettings(await window.vyro.settings.update({ doHProvider }));
          setPrivacy(await window.vyro.privacy.getStats());
        }}
        onUpdateLists={async () => {
          await window.vyro.privacy.updateFilterLists();
          setPrivacy(await window.vyro.privacy.getStats());
          setDiagnostics(await window.vyro.privacy.getYouTubeDiagnostics());
        }}
        onPanicWipe={handlePanicWipe}
        onClose={() => setPrivacyOpen(false)}
      />
      <LibraryAndVault
        open={Boolean(librarySection)}
        initialSection={librarySection ?? 'bookmarks'}
        lastClosed={lastClosed}
        onNavigate={handleNavigate}
        onRestoreClosed={async () => {
          await window.vyro.tabs.restoreClosed();
          setLastClosed(null);
          setTabs(await window.vyro.tabs.list());
          setActiveTabId(await window.vyro.tabs.getActiveId());
        }}
        onClose={() => setLibrarySection(null)}
      />
      <SettingsSheet
        open={settingsOpen}
        settings={settings}
        onUpdate={async (patch) => setSettings(await window.vyro.settings.update(patch))}
        onClose={() => setSettingsOpen(false)}
      />
      <QrShareDialog url={activeTab?.url ?? 'https://vyro.local'} open={qrOpen} onClose={() => setQrOpen(false)} />
      <OnboardingModal
        open={!settings.onboardingComplete}
        onComplete={async () => setSettings(await window.vyro.settings.update({ onboardingComplete: true }))}
      />
      <AgentDrawer
        open={agentDrawerOpen}
        agentStatus={agentStatus}
        currentUrl={activeTab?.url ?? 'vyro://home'}
        onTogglePause={async () => {
          const next = await window.vyro.system.setAgentPaused?.(!agentStatus.paused);
          if (next) setAgentStatus(next);
        }}
        onExportMarkdown={async () => {
          const res = await window.vyro.tabs.runUtility('readerMode');
          const txt = typeof res.data === 'string' && res.data ? res.data : (activeTab?.url ?? '');
          await navigator.clipboard?.writeText(txt).catch(() => {});
          showToast('Copied Markdown');
        }}
        onClose={() => setAgentDrawerOpen(false)}
      />

      {agentStatus.enabled && agentStatus.recentCount > 0 && !agentStatus.paused && (
        <button
          type="button"
          onClick={async () => {
            const next = await window.vyro.system.setAgentPaused?.(true);
            if (next) setAgentStatus(next);
            showToast('Agent paused');
          }}
          className="fixed top-14 right-3 z-50 vx-panel px-2.5 py-1 rounded-md vx-mono text-[10.5px] font-medium text-[#3ee6c1] border-[#3ee6c1]/40 flex items-center gap-1.5"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#3ee6c1]" />
          <span>AI Active · Stop</span>
        </button>
      )}

      {toast && (
        <div
          className={`fixed ${isHome ? 'top-14' : 'bottom-14'} left-1/2 -translate-x-1/2 z-50 whitespace-nowrap vx-panel px-3 py-1.5 rounded-md vx-mono text-[11px] text-zinc-100`}
        >
          {toast}
        </div>
      )}
    </div>
  );
};
