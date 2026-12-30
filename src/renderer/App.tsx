import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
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
import { safeSetElementHtml } from '../utils/sanitize';
import { PlasmaOrb3D, VyroLogo } from './components/VyroLogo';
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
    adsBlocked: 942,
    trackersBlocked: 418,
    scriptsBlocked: 68,
    totalBlocked: 1428,
    dataSavedKb: 19840,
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
  const [toast, setToast] = useState<string | null>(null);
  const readerRef = useRef<HTMLDivElement | null>(null);
  const urlBarRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);

  const isElectron = window.vyro?.system.getPlatform() === 'electron';
  const isMobilePreview = window.vyro?.system.isMobilePreview() ?? false;

  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) ?? tabs[0], [tabs, activeTabId]);
  const currentDomain = useMemo(() => extractDomain(activeTab?.url ?? 'vyro://home'), [activeTab?.url]);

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
    media.pocketGuard;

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
    if (isMobilePreview) {
      api.system.checkBundleUpdated?.().then(({ stale }) => setBundleStale(stale)).catch(() => {});
    }
    return () => {
      unsubState?.();
      unsubMedia?.();
      unsubBundle?.();
    };
  }, [isMobilePreview]);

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

  const isHome = !activeTab || activeTab.url.startsWith('vyro://');

  useEffect(() => {
    const syncInsets = () => {
      const topEl = !isHome && urlBarRef.current ? urlBarRef.current : headerRef.current;
      const top = topEl ? Math.ceil(topEl.getBoundingClientRect().bottom) : 96;
      const bottom = footerRef.current ? Math.ceil(footerRef.current.getBoundingClientRect().height) : 74;
      window.vyro?.system.setViewportInsets?.({ top, bottom }).catch(() => {});
    };
    syncInsets();
    window.addEventListener('resize', syncInsets);
    return () => window.removeEventListener('resize', syncInsets);
  }, [isHome, findBarOpen, isMobilePreview]);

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

  const rootClasses = `h-screen w-screen flex flex-col bg-[#030305] text-[#FAFAFA] overflow-hidden relative ${
    settings.reducedMotionOverride === 'reduce' ? 'vyro-reduced-motion' : ''
  }`;

  return (
    <div className={rootClasses} style={{ paddingBottom: keyboardOffset }}>
      {/* Mobile APK Preview Upside Window Controls (Refresh if Updated / Minimize / Close) */}
      {isMobilePreview && (
        <div
          className="shrink-0 z-50 h-9 px-3 bg-[#09090D] border-b border-white/10 flex items-center justify-between select-none"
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

      {/* Top Status / Mobile Preview Bar */}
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

        {/* Light Pastel RGB Loading / Progress Bar */}
        <div className="w-full h-[2px] bg-white/10 rounded-full overflow-hidden">
          <div
            className={`h-full pastel-rgb-bar transition-all duration-300 ${activeTab?.isLoading ? 'is-loading' : ''}`}
            style={{ width: activeTab?.isLoading ? '78%' : '100%', opacity: activeTab?.isLoading ? 1 : 0.72 }}
          />
        </div>
      </header>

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
      <main className={`flex-1 overflow-y-auto ${isHome ? 'px-4 py-4' : 'p-0'}`}>
        {offline && <OfflineStateCard onRetry={() => setOffline(!navigator.onLine)} />}

        {isHome ? (
          <div className="max-w-3xl mx-auto flex flex-col gap-3.5 pb-20">
            {/* 3D Liquid Chrome Privacy Hero */}
            <section
              onClick={() => setPrivacyOpen(true)}
              className="st-action-3d chrome-glass chrome-glass-prism rounded-[22px] p-4 flex items-center gap-4 cursor-pointer"
            >
              <PlasmaOrb3D size={64} paused={!privacy.globalShieldsEnabled} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-[0.16em] text-[#8E8E93]">Privacy Shield</span>
                  <span className="text-[11px] font-semibold text-cyan-200">
                    {privacy.globalShieldsEnabled ? 'ACTIVE' : 'PAUSED'}
                  </span>
                </div>
                <p className="font-display text-[20px] font-bold text-white tabular-nums mt-0.5">
                  {privacy.totalBlocked.toLocaleString()} Blocked
                </p>
                <p className="text-[12px] text-[#8E8E93]">
                  Trackers · DoH ({privacy.dohProvider}) · TLS 1.3
                </p>
              </div>
            </section>

            {/* Clean Search Pill (Omnibox Trigger) */}
            <button
              type="button"
              onClick={() => setOmniboxOpen(true)}
              className="st-action-3d chrome-glass rounded-full px-4 py-3 flex items-center gap-3 w-full text-left"
            >
              <span className="px-2 py-0.5 rounded-full bg-white/10 text-[11px] font-semibold uppercase text-zinc-200">
                {settings.searchEngine === 'duckduckgo' ? 'DDG' : settings.searchEngine}
              </span>
              <span className="flex-1 text-[14px] text-[#8E8E93]">Search privately or enter URL</span>
              <Search className="w-4 h-4 text-zinc-400" />
            </button>

            {/* Dedicated Persistent YouTube Block (Separate from Pinned Sites) */}
            <section
              aria-label="Persistent YouTube Player"
              className="chrome-glass chrome-glass-prism rounded-[22px] p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                  YOUTUBE · PERSISTENT NATIVE
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleNavigate(media.url)}
                    className="st-action-3d px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] text-cyan-200 flex items-center gap-1"
                  >
                    <span>Open YT</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDjOpen(true)}
                    className="st-action-3d px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] text-white"
                  >
                    {media.speed}x · {media.stealth144p ? '144p' : 'Auto'}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <img
                  src={media.artwork}
                  alt={media.title}
                  className="w-14 h-14 rounded-xl object-cover border border-white/10 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-[15px] font-semibold text-white truncate">{media.title}</h2>
                  <p className="text-[12px] text-[#8E8E93] truncate">{media.channel}</p>
                </div>
              </div>

              <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full pastel-rgb-bar w-[48%]" />
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <button
                  type="button"
                  onClick={() => setDjOpen(true)}
                  className="st-action-3d text-[12px] text-cyan-200 flex items-center gap-1.5"
                >
                  <Disc3 className="w-4 h-4" />
                  <span>Open DJ Deck</span>
                </button>
                <div className="flex items-center gap-2">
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
                    aria-label="Next Track"
                    className="st-action-3d chrome-glass w-9 h-9 rounded-full flex items-center justify-center text-white"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </section>

            {/* Quick Access & Pinned Sites (Separate from Persistent YouTube Block) */}
            <section aria-label="Pinned Sites">
              <span className="text-[11px] uppercase tracking-[0.16em] text-[#8E8E93] block mb-2">Pinned Sites</span>
              <div className="grid grid-cols-4 gap-2.5">
                {shortcuts.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleNavigate(sc.url)}
                    className="st-action-3d chrome-glass rounded-2xl py-3 px-2 flex flex-col items-center gap-1.5"
                  >
                    <span className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-[12px] font-bold text-white">
                      {sc.title.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="text-[11px] font-medium text-zinc-200 truncate max-w-full">{sc.title}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* Quick Access Pills */}
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setTabsOpen(true)}
                className="st-action-3d chrome-glass px-3.5 py-2 rounded-full text-[12px] text-zinc-200 shrink-0"
              >
                {tabs.length} Open Tabs · 3D View
              </button>
              <button
                type="button"
                onClick={() => setPdfOpen(true)}
                className="st-action-3d chrome-glass px-3.5 py-2 rounded-full text-[12px] text-zinc-200 shrink-0"
              >
                PDF & Docs Studio
              </button>
              <button
                type="button"
                onClick={() => setLibrarySection('vault')}
                className="st-action-3d chrome-glass px-3.5 py-2 rounded-full text-[12px] text-zinc-200 shrink-0"
              >
                Biometric Vault
              </button>
            </div>
          </div>
        ) : (
          /* Active Browsing State (Electron uses WebContentsView directly below this 40px strip) */
          <div className="h-full flex flex-col">
            <div
              ref={urlBarRef}
              aria-label="Active Page Bar"
              className="shrink-0 h-[40px] px-3 bg-[#09090D] border-b border-white/10 flex items-center justify-between gap-2"
            >
              <button type="button" onClick={() => setPrivacyOpen(true)} className="flex items-center gap-1.5 text-[12px] text-cyan-200 min-w-0">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{currentDomain}</span>
              </button>
              <button type="button" onClick={() => setOmniboxOpen(true)} className="text-[11px] text-[#8E8E93] shrink-0">
                Search / URL
              </button>
            </div>

            {!isElectron && (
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

      {/* Floating Glass Bottom Navigation Dock */}
      <footer ref={footerRef} className="shrink-0 h-[74px] z-30 px-4 flex items-center justify-center bg-[#030305] border-t border-white/[0.06]">
        <nav
          aria-label="Browser Navigation Dock"
          className="w-full max-w-md chrome-glass chrome-glass-prism rounded-full px-4 py-2 flex items-center justify-between"
        >
          <button
            type="button"
            onClick={() => window.vyro.tabs.goBack()}
            aria-label="Back"
            className="st-action-3d p-1.5 text-zinc-300 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => window.vyro.tabs.goForward()}
            aria-label="Forward"
            className="st-action-3d p-1.5 text-zinc-300 hover:text-white"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={async () => {
              await window.vyro.tabs.create({ url: 'vyro://home', activate: true });
              setTabs(await window.vyro.tabs.list());
              setActiveTabId(await window.vyro.tabs.getActiveId());
            }}
            aria-label="New Tab"
            className="st-action-3d chrome-pill-button w-9 h-9 rounded-full flex items-center justify-center"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setDjOpen(true)}
            aria-label="YouTube DJ Deck"
            className="st-action-3d p-1.5 text-cyan-200"
          >
            <Headphones className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setTabsOpen(true)}
            aria-label="Open 3D Tab Switcher"
            className="st-action-3d px-2 py-0.5 rounded-md border border-white/25 text-[11px] font-bold tabular-nums flex items-center gap-1"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{tabs.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open Tool Center"
            className="st-action-3d p-1.5 text-zinc-300 hover:text-white"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </nav>
      </footer>

      {/* Micro-Elements (hidden when native WebContentsView covers page so nothing clips) */}
      <FloatingHeadphonesPill
        visible={settings.showFloatingHeadphones && !anyOverlayOpen && (isHome || !isElectron)}
        isPlaying={media.isPlaying}
        stealthActive={media.stealth144p}
        onOpenDj={() => setDjOpen(true)}
        onActivateStealth={() => handleExecMedia({ type: 'setStealth144p', enabled: true })}
      />
      <FloatingTabBubble
        visible={settings.showFloatingTabBubble && !anyOverlayOpen && (isHome || !isElectron)}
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
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 chrome-glass chrome-glass-prism px-4 py-2 rounded-full text-[12px] text-white shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
};
