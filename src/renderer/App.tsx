import { runCommand } from '../engine/controlApi';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Disc3,
  ExternalLink,
  Headphones,
  Layers,
  Lock,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  BrowserUtilityAction,
  ClosedTabEntry,
  HistoryEntry,
  MediaExecCommand,
  PrivacyStats,
  ShortcutItem,
  TabItem,
  VyroSettings,
  YouTubeMediaState,
  YouTubeShieldDiagnostics,
} from '../shared/types';
import { createInitialYouTubeMediaState } from '../engine/youtubeShield';
import { extractDomain, getDefaultFilterLists } from '../engine/filterEngine';
import { getVyroControlConfig } from '../engine/vyroControlApi';
import { safeSetElementHtml } from '../utils/sanitize';
import { VyroLogo } from './components/VyroLogo';
import { SiteFavicon } from './components/SiteFavicon';
import { SearchEngineSlider } from './components/SearchEngineSlider';
import { SliderTabs3D } from './components/SliderTabs3D';
import { YouTubeDJDeck } from './components/YouTubeDJDeck';
import { FixedVideoPlayer } from './components/FixedVideoPlayer';
import {
  FireSweepOverlay,
  FloatingHeadphonesPill,
  FloatingTabBubble,
  PocketGuardOverlay,
  SplitScreenPane,
  StealthCurtain,
} from './components/MicroElements';
import { PrivacyCenter } from './components/PrivacyCenter';
import { LibraryAndVault } from './components/LibraryAndVault';
import { PdfDocsStudio } from './components/PdfDocsStudio';
import {
  BrowserMenuSheet,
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
  const [media, setMedia] = useState<YouTubeMediaState>(() => createInitialYouTubeMediaState());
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
    doubleClickVolumeTrackSkip: true,
    backgroundAudioEnabled: true,
    defaultSpeed: 1,
    defaultEq: 'warm',
    reducedMotionOverride: 'system',
    githubRepo: 'vyro-browser/vyro',
    onboardingComplete: true,
    showFloatingHeadphones: true,
    showFloatingTabBubble: false,
  });

  // Overlay & sheet states
  const [omniboxOpen, setOmniboxOpen] = useState(false);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [librarySection, setLibrarySection] = useState<'bookmarks' | 'history' | 'downloads' | 'offline' | 'vault' | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [djOpen, setDjOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [readerHtml, setReaderHtml] = useState<string | null>(null);
  const [tiltVeil, setTiltVeil] = useState(false);
  const [privacyVeil, setPrivacyVeil] = useState(false);
  const [fireSweep, setFireSweep] = useState(false);
  const [offline, setOffline] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [bundleStale, setBundleStale] = useState(false);
  const [refreshingBundle, setRefreshingBundle] = useState(false);
  const [dockCompact, setDockCompact] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const readerRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);

  const isElectron = window.vyro?.system.getPlatform() === 'electron';
  const isMobilePreview = window.vyro?.system.isMobilePreview() ?? false;

  const controlCfg = useMemo(() => getVyroControlConfig(), []);
  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) ?? tabs[0], [tabs, activeTabId]);
  const currentDomain = useMemo(() => extractDomain(activeTab?.url ?? 'vyro://home'), [activeTab?.url]);
  const isHome = !activeTab || activeTab.url.startsWith('vyro://');
  const isYoutubePage = currentDomain.includes('youtube.com') || currentDomain.includes('youtu.be');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  // Memoized overlay & find-bar handlers (strict hardware-back safeguard)
  const closeAllOverlays = useCallback(() => {
    setOmniboxOpen(false);
    setTabsOpen(false);
    setMenuOpen(false);
    setPrivacyOpen(false);
    setLibrarySection(null);
    setPdfOpen(false);
    setVideoOpen(false);
    setDjOpen(false);
    setSplitOpen(false);
    setSettingsOpen(false);
    setQrOpen(false);
    setReaderHtml(null);
    setPrivacyVeil(false);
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
    pdfOpen ||
    videoOpen ||
    djOpen ||
    splitOpen ||
    settingsOpen ||
    qrOpen ||
    Boolean(readerHtml) ||
    media.stealth144p ||
    media.pocketGuard ||
    // the native page view draws above the web UI, so it must hide for these too
    tiltVeil ||
    privacyVeil ||
    fireSweep ||
    !settings.onboardingComplete;

  // Sync initial data & native IPC subscriptions
  useEffect(() => {
    const api = window.vyro;
    if (!api) return;
    Promise.all([
      api.tabs.list(),
      api.tabs.getActiveId(),
      api.tabs.getMediaState(),
      api.privacy.getStats(),
      api.privacy.getYouTubeDiagnostics(),
      api.bookmarks.list(),
      api.history.list(),
      api.shortcuts.list(),
      api.settings.get(),
    ])
      .then(([tList, aId, mState, pStats, diag, bms, hist, sc, st]) => {
        setTabs(tList);
        setActiveTabId(aId ?? tList[0]?.id ?? null);
        setMedia(mState);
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
    const unsubMedia = api.system.onMediaSync?.((nextMedia) => setMedia(nextMedia));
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
      else if (action === 'dj') setDjOpen(true);
      else if (action === 'tabs') setTabsOpen(true);
      else if (action === 'menu') setMenuOpen(true);
      else if (action === 'privacy') setPrivacyOpen(true);
    });
    if (isMobilePreview) {
      api.system.checkBundleUpdated?.().then(({ stale }) => setBundleStale(stale)).catch(() => {});
    }
    return () => {
      unsubState?.();
      unsubMedia?.();
      unsubBundle?.();
      unsubScroll?.();
      unsubChrome?.();
    };
  }, [isMobilePreview, isHome]);

  // Single visualViewport listener to avoid keyboard / bottom-toolbar overlap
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

  // Sync native WebContentsView bounds & visibility from actual DOM rects
  useEffect(() => {
    window.vyro?.system.setOverlaysOpen?.(anyOverlayOpen).catch(() => {});
  }, [anyOverlayOpen]);

  // Morph bottom bar strictly on user scroll direction (via webviewPreload) or explicit toggle to avoid mid-load WebContentsView resize jumps
  useEffect(() => {
    if (isHome) {
      setDockCompact(false);
    }
  }, [isHome]);

  useEffect(() => {
    const syncInsets = () => {
      const topEl = isHome ? headerRef.current : inspectorRef.current;
      const top = topEl ? Math.ceil(topEl.getBoundingClientRect().bottom) : 0;
      // distance from the bar's top edge, so a gap below the bar is not covered by the page
      const viewportHeight = window.innerHeight;
      const bottom = footerRef.current ? Math.ceil(viewportHeight - footerRef.current.getBoundingClientRect().top) : 48;
      window.vyro?.system.setViewportInsets?.({ top, bottom, viewportHeight }).catch(() => {});
    };
    syncInsets();
    const timer = window.setTimeout(syncInsets, 220);
    window.addEventListener('resize', syncInsets);
    // follow the bar while it animates, so the page never covers it
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncInsets);
    if (observer && footerRef.current) observer.observe(footerRef.current);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', syncInsets);
      observer?.disconnect();
    };
  }, [isHome, findBarOpen, isMobilePreview, dockCompact]);

  // Online / offline network listener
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

  // Hardware-back / Escape key handler with memoized dependencies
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

  // Reader mode safe DOM sanitization
  useEffect(() => {
    if (readerHtml && readerRef.current) {
      safeSetElementHtml(readerRef.current, readerHtml);
    }
  }, [readerHtml]);

  const handleExecMedia = useCallback(async (cmd: MediaExecCommand) => {
    const next = await window.vyro.tabs.execMedia(cmd);
    setMedia(next);
  }, []);

  const handleNavigate = useCallback(async (queryOrUrl: string) => {
    if (queryOrUrl.trim().startsWith('>')) {
      try {
        setToast(await runCommand(queryOrUrl));
        setSettings(await window.vyro.settings.get());
        setTabs(await window.vyro.tabs.list());
        setActiveTabId(await window.vyro.tabs.getActiveId());
      } catch (error) {
        setToast(error instanceof Error ? error.message : 'Command failed');
      }
      setTimeout(() => setToast(null), 2500);
      return;
    }
    const updated = await window.vyro.tabs.navigate(queryOrUrl);
    if (updated) {
      setTabs(await window.vyro.tabs.list());
      setHistory(await window.vyro.history.list());
    }
  }, []);

  const handlePanicWipe = useCallback(async () => {
    setFireSweep(true);
    window.setTimeout(async () => {
      const res = await window.vyro.privacy.panicWipe({ preserveYoutube: settings.preserveYoutubeOnWipe });
      setTabs(await window.vyro.tabs.list());
      setActiveTabId(await window.vyro.tabs.getActiveId());
      setHistory(await window.vyro.history.list());
      closeAllOverlays();
      setFireSweep(false);
      showToast(res.preservedYoutube ? 'Session wiped · YouTube preserved' : 'Full Fire Sweep complete');
    }, 550);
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
            : `<h1>${activeTab?.title ?? 'Reader Mode'}</h1><p>Clean typography reader view active with zero distractions.</p>`,
        );
      } else if (action === 'tiltVeil') {
        setTiltVeil((v) => !v);
      } else if (action === 'privacyVeil') {
        setPrivacyVeil((v) => !v);
      } else if (action === 'qrShare') {
        setQrOpen(true);
      } else if (action === 'screenshot') {
        await window.vyro.tabs.captureScreenshot();
        showToast('Full-Page Screenshot captured');
      } else if (action === 'elementZap') {
        showToast('Element Zap ready — tap page element to hide');
      } else if (action === 'pipMode') {
        setVideoOpen(true);
      } else if (action === 'shareSheet' && navigator.share) {
        navigator.share({ title: activeTab?.title, url: activeTab?.url }).catch(() => {});
      }
    },
    [activeTab, showToast],
  );

  const rootClasses = `vyro-root h-screen w-screen flex flex-col bg-[#030305] text-[#FAFAFA] overflow-hidden relative ${
    settings.reducedMotionOverride === 'reduce' ? 'vyro-reduced-motion' : ''
  }`;

  return (
    <div className={rootClasses} style={{ paddingBottom: keyboardOffset }}>
      {/* Mobile APK Preview Inspector Controls (Refresh if Updated / Minimize / Close) */}
      {isMobilePreview && (
        <div
          ref={inspectorRef}
          data-vyro-inspector="true"
          className="shrink-0 z-50 h-8 px-3 bg-[#09090D] border-b border-white/10 flex items-center justify-between select-none"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${bundleStale ? 'bg-amber-300 animate-pulse' : 'bg-cyan-300'}`}
              title={bundleStale ? 'Source updated — click Refresh to rebuild' : 'Mobile APK bundle up to date'}
            />
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-300">
              Mobile APK Inspector
            </span>
          </div>
          <div
            className="flex items-center gap-1.5"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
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
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                bundleStale
                  ? 'bg-cyan-300/20 text-cyan-200 border border-cyan-300/40'
                  : 'bg-white/10 text-zinc-200 hover:bg-white/15'
              }`}
            >
              <RefreshCw className={`w-3 h-3 ${refreshingBundle ? 'animate-spin' : ''}`} />
              <span>{bundleStale ? 'Update & Refresh' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.vyro.system.minimizeWindow?.()}
              aria-label="Minimize window"
              className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-300"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => window.vyro.system.closeWindow?.()}
              aria-label="Close window"
              className="w-6 h-6 rounded-full bg-white/10 hover:bg-rose-500/40 flex items-center justify-center text-zinc-300 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Top Header: Shown ONLY on Home / New Tab — completely removed during full-screen browsing */}
      {isHome ? (
        <header ref={headerRef} className="shrink-0 h-[56px] z-20 px-4 pt-2.5 pb-1.5 bg-[#030305] border-b border-white/[0.06] flex flex-col justify-between">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <VyroLogo size="md" privateMode={activeTab?.isPrivate} />
              {activeTab?.isPrivate && (
                <span className="text-[10px] uppercase tracking-[0.18em] text-violet-200 font-semibold">
                  Private
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPrivacyOpen(true)}
                className="st-action-3d chrome-glass px-3 py-1 rounded-full text-[11px] font-medium text-zinc-200 flex items-center gap-1.5"
              >
                <Shield className={`w-3.5 h-3.5 ${privacy.globalShieldsEnabled ? 'text-cyan-200' : 'text-amber-300'}`} />
                <span className="tabular-nums">{privacy.totalBlocked} Blocked</span>
              </button>
            </div>
          </div>

          <div className="w-full h-[2px] bg-white/10 rounded-full overflow-hidden">
            <div className="h-full pastel-rgb-bar w-full opacity-72" />
          </div>
        </header>
      ) : activeTab?.isLoading ? (
        <div className="shrink-0 w-full h-[2px] bg-white/10 overflow-hidden z-20">
          <div className="h-full pastel-rgb-bar is-loading w-[78%]" />
        </div>
      ) : null}

      {/* Find-in-Page Bar */}
      {findBarOpen && (
        <div className="shrink-0 px-4 py-2 bg-[#121216] border-b border-white/10 flex items-center gap-2 z-20">
          <Search className="w-4 h-4 text-cyan-200" />
          <input
            type="search"
            autoFocus
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              window.vyro.tabs.runUtility('findInPage', { query: e.target.value });
            }}
            placeholder="Find in page..."
            className="flex-1 bg-transparent text-[13px] text-white focus:outline-none"
          />
          <button type="button" onClick={handleCloseFindBar} aria-label="Close find bar" className="text-zinc-400">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className={`flex-1 overflow-y-auto no-scrollbar ${isHome ? 'px-4 py-4' : 'p-0'}`}>
        {offline && <OfflineStateCard onRetry={() => setOffline(!navigator.onLine)} />}

        {isHome ? (
          <div className="max-w-md mx-auto flex flex-col gap-4 pb-8 pt-1">
            {/* Obsidian Glass Pro Compact Shield Pill */}
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="st-action-3d chrome-glass rounded-2xl px-3.5 py-2.5 flex items-center justify-between w-full"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${privacy.globalShieldsEnabled ? 'bg-[#3ee6c1] shadow-[0_0_8px_#3ee6c1]' : 'bg-amber-400'}`} />
                <span className="text-[12.5px] font-medium text-white/90 tabular-nums truncate">
                  {privacy.totalBlocked.toLocaleString()} Blocked · DoH Encrypted
                </span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide shrink-0 ${
                  privacy.globalShieldsEnabled
                    ? 'bg-[#3ee6c1]/15 text-[#3ee6c1] border border-[#3ee6c1]/25'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-400/25'
                }`}
              >
                {privacy.globalShieldsEnabled ? 'ON' : 'PAUSED'}
              </span>
            </button>

            {/* Hero Search Pill */}
            <button
              type="button"
              onClick={() => setOmniboxOpen(true)}
              className="st-action-3d chrome-glass chrome-glass-prism rounded-2xl px-4 py-3.5 flex items-center gap-3 w-full text-left"
            >
              <Search className="w-4 h-4 text-[#3ee6c1] shrink-0" />
              <span className="flex-1 text-[14px] text-white/55 font-medium">Search privately or enter URL</span>
              <span className="px-2 py-0.5 rounded-lg bg-white/[0.08] border border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-white/75">
                {settings.searchEngine === 'duckduckgo' ? 'DDG' : settings.searchEngine}
              </span>
            </button>

            {/* Sliding Search Engine Selector */}
            <SearchEngineSlider
              value={settings.searchEngine}
              compact
              onChange={async (engine) => {
                const updated = await window.vyro.settings.update({ searchEngine: engine });
                setSettings(updated);
                showToast(`Search engine: ${engine}`);
              }}
            />

            {/* 4x2 Favorites Squircle Grid (Real Website Logos) */}
            <section aria-label="Pinned Sites">
              <div className="flex items-center justify-between mb-2.5 px-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/45">Favorites</span>
                <button
                  type="button"
                  onClick={() => setMenuOpen(true)}
                  className="text-[11px] font-semibold text-[#3ee6c1] hover:text-white"
                >
                  All Tools
                </button>
              </div>
              <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
                {shortcuts.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleNavigate(sc.url)}
                    className="st-action-3d flex flex-col items-center gap-1.5 group"
                  >
                    <span className="w-[56px] h-[56px] rounded-[16px] chrome-glass flex items-center justify-center">
                      <SiteFavicon url={sc.url} title={sc.title} size={30} />
                    </span>
                    <span className="text-[11px] font-medium text-white/75 truncate max-w-[64px]">{sc.title}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* Obsidian Glass Pro YouTube Music Card */}
            <section
              aria-label="YouTube Home Music Player"
              className="relative overflow-hidden chrome-glass chrome-glass-prism rounded-[24px] p-3.5 flex flex-col gap-3"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-12 -right-8 w-40 h-40 rounded-full blur-3xl opacity-25 bg-[#3ee6c1]"
              />
              <div className="relative flex items-center gap-3">
                <div className="relative w-14 h-14 rounded-[14px] overflow-hidden bg-gradient-to-br from-zinc-800 to-zinc-950 border border-white/15 flex items-center justify-center shrink-0">
                  <Disc3 className={`w-6 h-6 text-[#3ee6c1]/70 ${media.isPlaying ? 'animate-spin' : ''}`} />
                  <img
                    src={media.artwork}
                    alt={media.title}
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#3ee6c1]">
                      YouTube Music
                    </span>
                    <button
                      type="button"
                      onClick={() => handleNavigate('https://m.youtube.com')}
                      className="text-[11px] font-medium text-white/70 hover:text-white flex items-center gap-1"
                    >
                      <span>Open YT</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  <h2 className="font-display text-[14px] font-semibold text-white truncate mt-0.5">{media.title}</h2>
                  <p className="text-[11.5px] text-white/50 truncate">{media.channel}</p>
                </div>
              </div>

              <div className="relative w-full h-1 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full pastel-rgb-bar w-[48%] rounded-full" />
              </div>

              <div className="relative flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDjOpen(true)}
                    className="st-action-3d px-2.5 py-1 rounded-full bg-white/[0.07] border border-white/[0.08] text-[10.5px] font-semibold text-white/90"
                  >
                    {media.speed}x · {media.eq.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExecMedia({ type: 'setStealth144p', enabled: !media.stealth144p })}
                    className={`st-action-3d px-2.5 py-1 rounded-full border text-[10.5px] font-semibold ${
                      media.stealth144p
                        ? 'bg-[#3ee6c1]/20 border-[#3ee6c1]/40 text-[#3ee6c1]'
                        : 'bg-white/[0.06] border-white/[0.08] text-white/75'
                    }`}
                  >
                    {media.stealth144p ? '144p On' : '144p'}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleExecMedia({ type: 'prev' })}
                    aria-label="Previous Song"
                    className="st-action-3d w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-white"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExecMedia({ type: 'togglePlay' })}
                    aria-label={media.isPlaying ? 'Pause YouTube' : 'Play YouTube'}
                    className="st-action-3d chrome-pill-button w-9 h-9 rounded-full flex items-center justify-center"
                  >
                    {media.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExecMedia({ type: 'next' })}
                    aria-label="Next Song"
                    className="st-action-3d w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-white"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Quick Native YouTube Hubs */}
              <div className="relative flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { label: 'Music', url: 'https://m.youtube.com/results?search_query=music+official+video' },
                  { label: 'Hindi Hits', url: 'https://m.youtube.com/results?search_query=latest+hindi+songs+official+video' },
                  { label: 'Lo-Fi Live', url: 'https://m.youtube.com/results?search_query=lofi+hip+hop+radio+live' },
                  { label: 'Trending', url: 'https://m.youtube.com/feed/trending' },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => handleNavigate(chip.url)}
                    className="st-action-3d px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.08] text-[10.5px] font-medium text-white/80 hover:text-white shrink-0"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {/* Playable YouTube Songs List */}
              <div className="relative flex flex-col gap-1.5 pt-2 border-t border-white/[0.07]">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/45">Songs from YouTube</span>
                  <button
                    type="button"
                    onClick={() => setTabsOpen(true)}
                    className="text-[11px] font-medium text-[#3ee6c1]"
                  >
                    {tabs.length} Open Tabs · 3D View
                  </button>
                </div>
                {media.queue.slice(0, 2).map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={async () => {
                      await handleExecMedia({ type: 'playQueueTrack', track });
                      await handleNavigate(track.url.replace('www.youtube.com', 'm.youtube.com'));
                    }}
                    className="st-action-3d flex items-center gap-2.5 p-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-transparent hover:border-white/[0.08] text-left"
                  >
                    <img src={track.artwork} alt={track.title} className="w-9 h-9 rounded-lg object-cover shrink-0 bg-zinc-900" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-semibold text-white truncate">{track.title}</p>
                      <p className="text-[11px] text-white/55 truncate">{track.channel}</p>
                    </div>
                    <span className="text-[10px] text-cyan-200 tabular-nums pr-1 shrink-0">{track.duration}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        ) : (
          /* Full-Screen Active Browsing (native WebContentsView on Electron / native Android WebView via VyroWebViewPlugin) */
          <div className="h-full flex flex-col">
            {!isElectron && window.vyro?.system.getPlatform() !== 'android' && (
              <div className="flex-1 overflow-hidden flex flex-col">
                <iframe
                  title={activeTab.title}
                  src={activeTab.url}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  className="w-full flex-1 bg-white"
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Tilt Veil / Privacy Veil */}
      {(tiltVeil || privacyVeil) && (
        <div
          onClick={() => {
            setTiltVeil(false);
            setPrivacyVeil(false);
          }}
          className="fixed inset-0 z-30 bg-black/90 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-center"
        >
          <p className="text-[13px] font-medium text-zinc-300">
            {privacyVeil ? 'Privacy Veil Active — Tap anywhere to reveal screen' : 'Tilt Veil Dimmed — Tap to restore'}
          </p>
        </div>
      )}

      {/* Reader Mode Modal */}
      {readerHtml && (
        <div className="fixed inset-0 z-40 bg-[#070709] overflow-y-auto px-5 py-6">
          <div className="max-w-xl mx-auto">
            <div className="flex justify-between items-center mb-4">
              <span className="text-[11px] uppercase tracking-widest text-cyan-200">VYRO Reader Mode</span>
              <button type="button" onClick={() => setReaderHtml(null)} className="chrome-glass w-8 h-8 rounded-full flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div ref={readerRef} className="prose prose-invert max-w-none text-zinc-200 leading-relaxed" />
          </div>
        </div>
      )}

      {/* Downside Navigation Dock: Full-bleed webpage in Electron compact mode (floating Shadow-DOM pill renders over webpage) */}
      <footer
        ref={footerRef}
        className={`shrink-0 z-30 flex items-center justify-center bg-[#000000] transition-all duration-200 ${
          !isHome && dockCompact
            ? isElectron
              ? 'h-0 overflow-hidden border-0 p-0'
              : 'h-[40px] px-2'
            : 'h-[66px] px-2 border-t border-white/[0.06]'
        }`}
      >
        {!isHome && dockCompact ? (
          <div className="flex items-center justify-center gap-2">
            <div className="h-[32px] max-w-[236px] chrome-glass chrome-glass-prism rounded-full px-3 flex items-center gap-2 shadow-2xl">
              <button
                type="button"
                onClick={() => setOmniboxOpen(true)}
                className="min-w-0 flex items-center gap-1.5 text-[12px] text-zinc-100 font-medium"
              >
                <Lock className="w-3 h-3 text-cyan-200 shrink-0" />
                <span className="truncate max-w-[128px]">{currentDomain}</span>
              </button>
              <button
                type="button"
                onClick={() => setDockCompact(false)}
                aria-label="Expand browser bar"
                className="st-action-3d text-zinc-300 hover:text-white flex items-center gap-0.5 text-[11px] tabular-nums shrink-0"
              >
                <span>{tabs.length}</span>
                <svg
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  aria-hidden="true"
                  className="drop-shadow-[0_1px_4px_rgba(165,243,252,0.45)]"
                >
                  <defs>
                    <linearGradient id="vyro-dock-arrow-3d" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#ffffff" />
                      <stop offset="55%" stopColor="#a5f3fc" />
                      <stop offset="100%" stopColor="#38bdf8" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M12 4L4.5 14.5H9.5V20H14.5V14.5H19.5L12 4Z"
                    fill="url(#vyro-dock-arrow-3d)"
                    stroke="rgba(255,255,255,0.65)"
                    strokeWidth="0.9"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
            {controlCfg.layout.musicButtonBesidePill && (
              <button
                type="button"
                onClick={() => setDjOpen(true)}
                aria-label="Open iPhone Music Player"
                title="Open YouTube Music Deck"
                className={`st-action-3d chrome-glass chrome-glass-prism w-[32px] h-[32px] rounded-full flex items-center justify-center shrink-0 shadow-2xl ${
                  isYoutubePage || media.isPlaying ? 'text-cyan-200 ring-1 ring-cyan-200/40' : 'text-zinc-200'
                }`}
              >
                <Disc3 className={`w-4 h-4 ${media.isPlaying ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        ) : (
          <nav
            aria-label="Browser Navigation Dock"
            className="w-full max-w-2xl h-[54px] chrome-glass chrome-glass-prism rounded-full px-1.5 flex items-center justify-between gap-0.5"
          >
            <button
              type="button"
              onClick={() => window.vyro.tabs.goBack()}
              aria-label="Back"
              className="st-action-3d p-2.5 text-zinc-300 hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => window.vyro.tabs.goForward()}
              aria-label="Forward"
              className="st-action-3d p-2.5 text-zinc-300 hover:text-white"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setOmniboxOpen(true)}
              aria-label="Search or enter address"
              className="flex-1 min-w-0 mx-1 h-10 px-3 rounded-full bg-white/10 border border-white/10 text-[13px] text-zinc-100 flex items-center justify-center gap-1.5"
            >
              {isHome ? (
                <Search className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
              ) : (
                <>
                  <SiteFavicon url={activeTab?.url ?? ''} title={currentDomain} size={18} className="!rounded-md !border-0" />
                  <Lock className="w-3 h-3 shrink-0 text-[#3ee6c1]" />
                </>
              )}
              <span className="truncate">{isHome ? 'Search' : currentDomain}</span>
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
              className="st-action-3d chrome-pill-button w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
            )}
            <button
              type="button"
              onClick={() => setDjOpen(true)}
              aria-label="YouTube DJ Deck"
              className="st-action-3d p-2.5 text-cyan-200"
            >
              <Headphones className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTabsOpen(true)}
              aria-label="Open 3D Tab Switcher"
              className="st-action-3d px-2.5 py-1 rounded-full border border-white/25 text-[11px] font-bold tabular-nums flex items-center gap-1"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{tabs.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open Tool Center"
              className="st-action-3d p-2.5 text-zinc-300 hover:text-white"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {!isHome && (
              <button
                type="button"
                onClick={() => setDockCompact(true)}
                aria-label="Minimize bar to full-screen"
                className="st-action-3d p-2.5 text-zinc-400 hover:text-white"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            )}
          </nav>
        )}
      </footer>

      {/* Micro-Elements (strictly floating during web mode only — never cluttering Home) */}
      <FloatingHeadphonesPill
        visible={settings.showFloatingHeadphones && !anyOverlayOpen && !isHome && !isElectron}
        isPlaying={media.isPlaying}
        stealthActive={media.stealth144p}
        onOpenDj={() => setDjOpen(true)}
        onActivateStealth={() => handleExecMedia({ type: 'setStealth144p', enabled: true })}
      />
      <FloatingTabBubble
        visible={settings.showFloatingTabBubble && !anyOverlayOpen && !isHome && !isElectron}
        tab={activeTab}
        tabCount={tabs.length}
        onOpenTabs={() => setTabsOpen(true)}
      />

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
      <SliderTabs3D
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
        onPanicWipe={handlePanicWipe}
        onCloseView={() => setTabsOpen(false)}
      />
      <BrowserMenuSheet
        open={menuOpen}
        isDesktopMode={Boolean(activeTab?.isDesktopMode)}
        onOpenSection={async (sec) => {
          if (sec === 'privacy') setPrivacyOpen(true);
          else if (sec === 'bookmarks' || sec === 'history' || sec === 'downloads' || sec === 'vault') setLibrarySection(sec);
          else if (sec === 'pdf') setPdfOpen(true);
          else if (sec === 'video') setVideoOpen(true);
          else if (sec === 'dj') setDjOpen(true);
          else if (sec === 'split') setSplitOpen(true);
          else if (sec === 'settings') setSettingsOpen(true);
          else if (sec === 'privateTab') {
            await window.vyro.tabs.create({ url: 'vyro://home', isPrivate: true, activate: true });
            setTabs(await window.vyro.tabs.list());
            setActiveTabId(await window.vyro.tabs.getActiveId());
          }
        }}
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
      <PdfDocsStudio open={pdfOpen} onClose={() => setPdfOpen(false)} />
      <FixedVideoPlayer open={videoOpen} onClose={() => setVideoOpen(false)} />
      <YouTubeDJDeck
        open={djOpen}
        media={media}
        onExec={handleExecMedia}
        onEnableStealth={() => {
          setDjOpen(false);
          handleExecMedia({ type: 'setStealth144p', enabled: true });
        }}
        onClose={() => setDjOpen(false)}
      />
      <SplitScreenPane open={splitOpen} tabs={tabs} onClose={() => setSplitOpen(false)} />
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
      <StealthCurtain
        active={media.stealth144p}
        trackTitle={media.title}
        onUnlock={() => handleExecMedia({ type: 'setStealth144p', enabled: false })}
      />
      <PocketGuardOverlay
        active={media.pocketGuard}
        trackTitle={media.title}
        onUnlock={() => setMedia((m) => ({ ...m, pocketGuard: false }))}
      />
      <FireSweepOverlay active={fireSweep} />

      {toast && (
        <div className={`fixed ${isHome ? 'top-16' : 'bottom-1'} left-1/2 -translate-x-1/2 z-50 whitespace-nowrap chrome-glass chrome-glass-prism px-4 py-2 rounded-full text-[12px] text-white shadow-2xl`}>
          {toast}
        </div>
      )}
    </div>
  );
};
