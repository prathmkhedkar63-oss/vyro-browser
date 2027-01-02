import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Globe2,
  Home,
  Layers,
  Lock,
  Minus,
  MoreVertical,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Star,
  Terminal,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AuthAccountStatus,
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
  AccountsSheet,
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
    accentPreset: 'mint',
    uiDensity: 'comfortable',
    highContrast: false,
    restoreSessionOnStartup: false,
    workspaces: [
      { id: 'personal', name: 'Personal' },
      { id: 'work', name: 'Work' },
    ],
    activeWorkspaceId: 'personal',
  });
  const [auth, setAuth] = useState<AuthAccountStatus>({
    googleSignedIn: false,
    githubSignedIn: false,
  });

  // Overlay & UI states
  const [omniboxOpen, setOmniboxOpen] = useState(false);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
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
  const [splitViewActive, setSplitViewActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1240,
  );
  const [agentStatus, setAgentStatus] = useState<{
    enabled: boolean;
    paused: boolean;
    recentCount: number;
    lastActionLabel: string;
  }>({ enabled: false, paused: false, recentCount: 0, lastActionLabel: '' });

  const readerRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);

  const isElectron = window.vyro?.system.getPlatform() === 'electron';
  const isMobilePreview = window.vyro?.system.isMobilePreview() ?? false;
  const isMobileUi = isMobilePreview || viewportWidth < 768;

  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) ?? tabs[0], [tabs, activeTabId]);
  const workspaceTabs = useMemo(
    () => tabs.filter((tab) => (tab.workspaceId ?? 'personal') === settings.activeWorkspaceId),
    [tabs, settings.activeWorkspaceId],
  );
  const recentSites = useMemo(() => {
    const seen = new Set<string>();
    return history.filter((entry) => {
      const domain = extractDomain(entry.url);
      if (entry.url.startsWith('vyro://') || seen.has(domain)) return false;
      seen.add(domain);
      return true;
    }).slice(0, 6);
  }, [history]);
  const currentDomain = useMemo(() => extractDomain(activeTab?.url ?? 'vyro://home'), [activeTab?.url]);
  const isHome = !activeTab || activeTab.url.startsWith('vyro://');
  const isSecure = activeTab?.url.startsWith('https://') ?? false;
  const isBookmarked = useMemo(
    () => Boolean(activeTab && !isHome && bookmarks.some((b) => b.url === activeTab.url)),
    [activeTab, isHome, bookmarks],
  );
  const anyAccountSignedIn = auth.googleSignedIn || auth.githubSignedIn;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2200);
  }, []);

  const refreshAuth = useCallback(async () => {
    const st = await window.vyro?.auth?.getStatus().catch(() => null);
    if (st) setAuth(st);
  }, []);

  const closeAllOverlays = useCallback(() => {
    setOmniboxOpen(false);
    setTabsOpen(false);
    setMenuOpen(false);
    setPrivacyOpen(false);
    setAccountsOpen(false);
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
    accountsOpen ||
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
    void refreshAuth();

    const unsubState = api.system.onStateSync?.(({ tabs: nextTabs, activeTabId: nextId }) => {
      setTabs(nextTabs);
      setActiveTabId(nextId);
      void refreshAuth();
    });
    const unsubBundle = api.system.onBundleUpdated?.(({ stale }) => setBundleStale(stale));
    const unsubScroll = api.system.onWebviewScroll?.((dir) => {
      if (isMobileUi && !isHome) setDockCompact(dir === 'down');
    });
    const unsubChrome = api.system.onChromeAction?.(async (action) => {
      if (action === 'back') await api.tabs.goBack();
      else if (action === 'forward') await api.tabs.goForward();
      else if (action === 'newTab') {
        await api.tabs.create({ url: 'vyro://home', activate: true });
        setTabs(await api.tabs.list());
        setActiveTabId(await api.tabs.getActiveId());
      } else if (action === 'reopenTab') {
        const restored = await api.tabs.restoreClosed();
        if (restored) {
          setLastClosed(null);
          setTabs(await api.tabs.list());
          setActiveTabId(await api.tabs.getActiveId());
        }
      } else if (action === 'closeTab') {
        const currentId = await api.tabs.getActiveId();
        if (currentId) {
          const result = await api.tabs.close(currentId);
          setLastClosed(result.closed);
          setTabs(await api.tabs.list());
          setActiveTabId(result.activeId);
        }
      } else if (action === 'nextTab' || action === 'prevTab') {
        const list = await api.tabs.list();
        const currentId = await api.tabs.getActiveId();
        const currentIndex = list.findIndex((tab) => tab.id === currentId);
        if (list.length > 0) {
          const offset = action === 'nextTab' ? 1 : -1;
          const next = list[(currentIndex + offset + list.length) % list.length];
          await api.tabs.switch(next.id);
          setTabs(list);
          setActiveTabId(next.id);
        }
      } else if (action === 'omnibox') setOmniboxOpen(true);
      else if (action === 'expandDock') setDockCompact(false);
      else if (action === 'tabs') setTabsOpen(true);
      else if (action === 'findInPage') setFindBarOpen(true);
      else if (action === 'menu') setMenuOpen(true);
      else if (action === 'privacy') setPrivacyOpen(true);
      else if (action === 'escape') {
        setOmniboxOpen(false);
        setTabsOpen(false);
        setMenuOpen(false);
        setPrivacyOpen(false);
        setAccountsOpen(false);
        setLibrarySection(null);
        setSettingsOpen(false);
        setFindBarOpen(false);
      }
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
  }, [isMobilePreview, isMobileUi, isHome, refreshAuth]);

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
    if (isHome || !isMobileUi) setDockCompact(false);
  }, [isHome, isMobileUi]);

  // Measure actual top chrome & bottom chrome so Electron WebContentsView / Android WebView sit flush with zero overlap
  useEffect(() => {
    const syncInsets = () => {
      if (typeof window === 'undefined') return;
      setViewportWidth(window.innerWidth);
      const top = headerRef.current ? Math.ceil(headerRef.current.getBoundingClientRect().bottom) : 0;
      const viewportHeight = window.innerHeight;
      const bottom =
        isMobileUi && footerRef.current
          ? Math.max(0, Math.ceil(viewportHeight - footerRef.current.getBoundingClientRect().top))
          : 0;
      window.vyro?.system.setViewportInsets?.({ top, bottom, viewportHeight }).catch(() => {});
    };
    syncInsets();
    const timer = window.setTimeout(syncInsets, 160);
    window.addEventListener('resize', syncInsets);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncInsets);
    if (observer && headerRef.current) observer.observe(headerRef.current);
    if (observer && footerRef.current) observer.observe(footerRef.current);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', syncInsets);
      observer?.disconnect();
    };
  }, [isHome, isMobileUi, findBarOpen, isMobilePreview, dockCompact, tabs.length]);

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

  // Desktop Chrome/Brave keyboard shortcuts + Android hardware-back
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (findBarOpen) handleCloseFindBar();
        else if (anyOverlayOpen) closeAllOverlays();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setOmniboxOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        window.vyro.tabs.create({ url: 'vyro://home', activate: true }).then(async () => {
          setTabs(await window.vyro.tabs.list());
          setActiveTabId(await window.vyro.tabs.getActiveId());
        }).catch(() => {});
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w' && activeTabId) {
        e.preventDefault();
        window.vyro.tabs.close(activeTabId).then(async (res) => {
          setLastClosed(res.closed);
          setTabs(await window.vyro.tabs.list());
          setActiveTabId(res.activeId);
        }).catch(() => {});
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        window.vyro.tabs.reload().catch(() => {});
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
  }, [anyOverlayOpen, findBarOpen, activeTabId, closeAllOverlays, handleCloseFindBar]);

  useEffect(() => {
    if (readerHtml && readerRef.current) {
      safeSetElementHtml(readerRef.current, readerHtml);
    }
  }, [readerHtml]);

  const handleNavigate = useCallback(async (queryOrUrl: string) => {
    const trimmed = queryOrUrl.trim();
    if (trimmed.startsWith('>')) {
      try {
        showToast(await runCommand(trimmed));
        setSettings(await window.vyro.settings.get());
        setTabs(await window.vyro.tabs.list());
        setActiveTabId(await window.vyro.tabs.getActiveId());
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Command failed');
      }
      return;
    }
    if (trimmed.toLowerCase().startsWith('@ai')) {
      setAgentDrawerOpen(true);
      return;
    }
    const updated = await window.vyro.tabs.navigate(trimmed);
    if (updated) {
      setTabs(await window.vyro.tabs.list());
      setHistory(await window.vyro.history.list());
    }
  }, [showToast]);

  const handleCreateTab = useCallback(async (isPrivate = false) => {
    await window.vyro.tabs.create({ url: 'vyro://home', isPrivate, activate: true });
    setTabs(await window.vyro.tabs.list());
    setActiveTabId(await window.vyro.tabs.getActiveId());
  }, []);

  const handleCreateWorkspace = useCallback(async (name: string) => {
    const baseId = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
    const id = `${baseId}-${Date.now().toString(36)}`;
    const updated = await window.vyro.settings.update({
      workspaces: [...settings.workspaces, { id, name }],
      activeWorkspaceId: id,
    });
    setSettings(updated);
  }, [settings.workspaces]);

  const handleSelectWorkspace = useCallback(async (id: string) => {
    setSettings(await window.vyro.settings.update({ activeWorkspaceId: id }));
    const workspaceTab = tabs.find((tab) => (tab.workspaceId ?? 'personal') === id);
    if (workspaceTab) {
      await window.vyro.tabs.switch(workspaceTab.id);
      setActiveTabId(workspaceTab.id);
    } else {
      await window.vyro.tabs.create({ url: 'vyro://home', activate: true });
      setTabs(await window.vyro.tabs.list());
      setActiveTabId(await window.vyro.tabs.getActiveId());
    }
  }, [tabs]);

  const handleAssignWorkspace = useCallback(async (tabId: string, workspaceId: string) => {
    const updated = await window.vyro.tabs.setWorkspace(tabId, workspaceId);
    if (!updated) return;
    let updatedTabs = await window.vyro.tabs.list();
    setTabs(updatedTabs);
    if (tabId === activeTabId && workspaceId !== settings.activeWorkspaceId) {
      const replacement = updatedTabs.find((tab) =>
        (tab.workspaceId ?? 'personal') === settings.activeWorkspaceId,
      );
      if (replacement) {
        await window.vyro.tabs.switch(replacement.id);
        setActiveTabId(replacement.id);
      } else {
        await window.vyro.tabs.create({ url: 'vyro://home', activate: true });
        updatedTabs = await window.vyro.tabs.list();
        setTabs(updatedTabs);
        setActiveTabId(await window.vyro.tabs.getActiveId());
      }
    }
  }, [activeTabId, settings.activeWorkspaceId]);

  const handleSplitView = useCallback(async (ids: [string, string]) => {
    await window.vyro.tabs.setSplitView(ids);
    setSplitViewActive(true);
    setTabsOpen(false);
    showToast('Split view enabled');
  }, [showToast]);

  const handleExitSplitView = useCallback(async () => {
    await window.vyro.tabs.setSplitView(null);
    setSplitViewActive(false);
  }, []);

  const handleCloseTab = useCallback(async (id: string) => {
    const res = await window.vyro.tabs.close(id);
    setLastClosed(res.closed);
    setTabs(await window.vyro.tabs.list());
    setActiveTabId(res.activeId);
  }, []);

  const handleSignIn = useCallback(async (provider: 'google' | 'github') => {
    await window.vyro.auth?.signIn(provider);
    setTabs(await window.vyro.tabs.list());
    setActiveTabId(await window.vyro.tabs.getActiveId());
    showToast(`Opening ${provider === 'google' ? 'Google' : 'GitHub'} sign-in`);
  }, [showToast]);

  const handleSignOut = useCallback(async (provider: 'google' | 'github') => {
    const next = await window.vyro.auth?.signOut(provider);
    if (next) setAuth(next);
    showToast(`Signed out of ${provider === 'google' ? 'Google' : 'GitHub'}`);
  }, [showToast]);

  const handlePanicWipe = useCallback(async () => {
    const res = await window.vyro.privacy.panicWipe({ preserveYoutube: settings.preserveYoutubeOnWipe });
    setTabs(await window.vyro.tabs.list());
    setActiveTabId(await window.vyro.tabs.getActiveId());
    setHistory(await window.vyro.history.list());
    closeAllOverlays();
    showToast(res.preservedYoutube ? 'Data cleared · Auth preserved' : 'Session cleared');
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
      } else if (action === 'translate' && activeTab && !activeTab.url.startsWith('vyro://')) {
        const url = `https://translate.google.com/translate?sl=auto&tl=en&u=${encodeURIComponent(activeTab.url)}`;
        await window.vyro.tabs.create({ url, activate: true });
        setTabs(await window.vyro.tabs.list());
        setActiveTabId(await window.vyro.tabs.getActiveId());
        showToast('Opened Google Translate in a new tab');
      } else if (action === 'qrShare') {
        setQrOpen(true);
      } else if (action === 'screenshot') {
        await window.vyro.tabs.captureScreenshot();
        showToast('Screenshot saved');
      } else if (action === 'saveOffline' && activeTab) {
        try {
          await window.vyro.offline.save(activeTab.id, activeTab.title, activeTab.url);
          showToast('Page saved for offline use');
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error));
        }
      } else if (action === 'addToHome' && activeTab && /^https?:\/\//i.test(activeTab.url)) {
        try {
          const pinned = await window.vyro.shortcuts.pinToHome(activeTab.title, activeTab.url);
          showToast(pinned ? 'Home-screen shortcut request sent' : 'Home-screen shortcuts are not supported here');
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error));
        }
      } else if (action === 'shareSheet' && navigator.share) {
        navigator.share({ title: activeTab?.title, url: activeTab?.url }).catch(() => {});
      }
    },
    [activeTab, showToast],
  );

  const handleMenuSection = useCallback(async (sec: MenuSection) => {
    if (sec === 'privacy') setPrivacyOpen(true);
    else if (sec === 'accounts') setAccountsOpen(true);
    else if (sec === 'bookmarks' || sec === 'history' || sec === 'downloads' || sec === 'offline' || sec === 'vault') setLibrarySection(sec);
    else if (sec === 'agent') setAgentDrawerOpen(true);
    else if (sec === 'settings') setSettingsOpen(true);
    else if (sec === 'privateTab') await handleCreateTab(true);
  }, [handleCreateTab]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable || target.matches('input, textarea, select')
      )) return;
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (modifier && !event.altKey && key === 'l') {
        event.preventDefault();
        setOmniboxOpen(true);
      } else if (modifier && !event.shiftKey && key === 't') {
        event.preventDefault();
        void handleCreateTab(false);
      } else if (modifier && !event.shiftKey && key === 'w' && activeTabId) {
        event.preventDefault();
        void handleCloseTab(activeTabId);
      } else if (modifier && event.shiftKey && key === 't') {
        event.preventDefault();
        void window.vyro.tabs.restoreClosed().then(async (restored) => {
          if (!restored) return;
          setLastClosed(null);
          setTabs(await window.vyro.tabs.list());
          setActiveTabId(await window.vyro.tabs.getActiveId());
        });
      } else if (modifier && event.shiftKey && key === 'a') {
        event.preventDefault();
        setTabsOpen(true);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [activeTabId, handleCloseTab, handleCreateTab]);

  const rootClasses = `vyro-root h-screen w-screen flex flex-col bg-[#09090b] text-zinc-100 overflow-hidden relative ${
    settings.reducedMotionOverride === 'reduce' ? 'vyro-reduced-motion' : ''
  }`;

  return (
    <div
      className={rootClasses}
      data-density={settings.uiDensity}
      data-contrast={settings.highContrast ? 'high' : 'normal'}
      style={{
        paddingBottom: keyboardOffset,
        '--vyro-accent': {
          mint: '#3ee6c1',
          blue: '#60a5fa',
          violet: '#a78bfa',
          amber: '#fbbf24',
        }[settings.accentPreset],
      } as React.CSSProperties}
    >
      {/* Top Browser Chrome (Chrome / Brave Style for Desktop & Mobile) */}
      <header ref={headerRef} className="shrink-0 z-30 bg-[#09090b] border-b border-white/[0.08]">
        {/* Mobile APK Preview Inspector Controls */}
        {isMobilePreview && (
          <div
            data-vyro-inspector="true"
            className="h-8 px-3 bg-[#09090b] border-b border-white/10 flex items-center justify-between select-none"
            style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
          >
            <div className="flex items-center gap-2">
              <span className={`w-1.5 h-1.5 rounded-full ${bundleStale ? 'bg-amber-400' : 'bg-[var(--vyro-accent)]'}`} />
              <span className="vx-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">Mobile Preview</span>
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
                className="px-2 py-0.5 rounded-md border border-white/10 text-[10px] vx-mono text-zinc-300 hover:bg-white/5 flex items-center gap-1"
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

        {/* DESKTOP: Classic Chrome/Brave Tab Strip + Main Navigation Toolbar */}
        {!isMobileUi ? (
          <div className="flex flex-col">
            {/* Desktop Tab Strip */}
            <div className="h-9 px-2 pt-1 bg-[#09090b] flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-white/[0.06]">
              {workspaceTabs.map((tab) => {
                const isActive = tab.id === activeTab?.id;
                const domain = tab.url.startsWith('vyro://') ? 'New Tab' : tab.title || extractDomain(tab.url);
                return (
                  <div
                    key={tab.id}
                    className={`group h-8 max-w-[190px] min-w-[110px] rounded-t-lg px-2.5 flex items-center gap-2 border border-b-0 transition-colors shrink-0 ${
                      isActive
                        ? 'bg-[#111114] border-white/15 text-zinc-100'
                        : 'bg-transparent border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        await window.vyro.tabs.switch(tab.id);
                        setActiveTabId(tab.id);
                      }}
                      className="flex-1 min-w-0 flex items-center gap-1.5 text-left"
                    >
                      <SiteFavicon url={tab.url} title={tab.title} size={14} />
                      <span className="text-[11.5px] font-medium truncate">{domain}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCloseTab(tab.id)}
                      aria-label={`Close tab ${domain}`}
                      className="w-4 h-4 rounded flex items-center justify-center text-zinc-500 hover:text-zinc-100 hover:bg-white/10 shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => void handleCreateTab(false)}
                aria-label="New Tab"
                className="w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <div className="flex-1" />
              <span className="vx-mono text-[10px] text-zinc-500 px-2 hidden lg:inline">
                {activeTab?.isPrivate ? 'PRIVATE · ' : ''}{settings.workspaces.find((space) => space.id === settings.activeWorkspaceId)?.name ?? 'WORKSPACE'}
              </span>
            </div>

            {/* Desktop Main Chrome/Brave Navigation Toolbar */}
            <div className="h-11 px-3 bg-[#111114] flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => window.vyro.tabs.goBack()}
                aria-label="Back"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:bg-white/[0.08]"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => window.vyro.tabs.goForward()}
                aria-label="Forward"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:bg-white/[0.08]"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => (activeTab?.isLoading ? window.vyro.tabs.stop() : window.vyro.tabs.reload())}
                aria-label={activeTab?.isLoading ? 'Stop loading' : 'Reload page'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:bg-white/[0.08]"
              >
                {activeTab?.isLoading ? <X className="w-4 h-4" /> : <RefreshCw className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void handleNavigate('vyro://home')}
                aria-label="Home"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:bg-white/[0.08]"
              >
                <Home className="w-3.5 h-3.5" />
              </button>

              {/* Center Chrome/Brave Pill Omnibox */}
              <div className="flex-1 min-w-0 h-8 rounded-full bg-[#09090b] border border-white/10 hover:border-white/25 px-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOmniboxOpen(true)}
                  aria-label={isHome ? 'Search or enter address' : isSecure ? 'Address bar, secure HTTPS connection' : 'Address bar, connection not secure'}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left"
                >
                  {isHome ? (
                    <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  ) : (
                    isSecure
                      ? <Lock aria-label="Secure HTTPS connection" className="w-3.5 h-3.5 text-[var(--vyro-accent)] shrink-0" />
                      : <Globe2 aria-label="Connection is not secure" className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span className="truncate text-[12.5px] text-zinc-200 vx-mono">
                    {isHome ? 'Search, URL, or >command' : activeTab?.url}
                  </span>
                </button>
                {!isHome && activeTab && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.vyro.bookmarks.toggle(activeTab.title || currentDomain, activeTab.url);
                      setBookmarks(res.items);
                      showToast(res.bookmarked ? 'Bookmarked' : 'Removed bookmark');
                    }}
                    aria-label="Bookmark this page"
                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                      isBookmarked ? 'text-[var(--vyro-accent)]' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                  </button>
                )}
              </div>

              {/* Right Chrome/Brave Controls: Shield, Google/GitHub Accounts, AI, Tabs, Menu */}
              <button
                type="button"
                onClick={() => setPrivacyOpen(true)}
                className="h-8 px-2.5 rounded-full bg-[#09090b] border border-white/10 hover:border-white/25 vx-mono text-[10.5px] text-zinc-200 flex items-center gap-1.5 shrink-0"
              >
                <Shield className={`w-3.5 h-3.5 ${privacy.globalShieldsEnabled ? 'text-[var(--vyro-accent)]' : 'text-amber-400'}`} />
                <span>{privacy.totalBlocked} Blocked</span>
              </button>
              <button
                type="button"
                onClick={() => setAccountsOpen(true)}
                aria-label="Accounts and Sign In"
                className={`h-8 px-2.5 rounded-full border vx-mono text-[10.5px] flex items-center gap-1.5 shrink-0 ${
                  anyAccountSignedIn
                    ? 'bg-[var(--vyro-accent)]/10 border-[var(--vyro-accent)]/35 text-[var(--vyro-accent)]'
                    : 'bg-[#09090b] border-white/10 text-zinc-300 hover:border-white/25'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{auth.githubUser ? `@${auth.githubUser}` : anyAccountSignedIn ? 'Signed In' : 'Sign In'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAgentDrawerOpen(true)}
                aria-label="Open Agent & CLI Drawer"
                className={`h-8 px-2.5 rounded-full border vx-mono text-[10.5px] flex items-center gap-1 shrink-0 ${
                  agentStatus.enabled && !agentStatus.paused
                    ? 'border-[var(--vyro-accent)]/40 text-[var(--vyro-accent)] bg-[var(--vyro-accent)]/10'
                    : 'border-white/10 text-zinc-300 bg-[#09090b] hover:border-white/25'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>{agentStatus.enabled ? (agentStatus.paused ? 'PAUSED' : 'AI') : 'AI'}</span>
              </button>
              <button
                type="button"
                onClick={() => setTabsOpen(true)}
                aria-label="Open Tab Switcher"
                className="h-8 px-2 rounded-full bg-[#09090b] border border-white/10 hover:border-white/25 vx-mono text-[11px] text-zinc-200 flex items-center gap-1 shrink-0"
              >
                <Layers className="w-3.5 h-3.5 text-zinc-400" />
                <span>{workspaceTabs.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open Menu"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:bg-white/[0.08] shrink-0"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : isHome ? (
          /* MOBILE Home Top Bar */
          <div className="h-12 px-3 bg-[#09090b] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <VyroLogo size="md" privateMode={activeTab?.isPrivate} />
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPrivacyOpen(true)}
                className="vx-panel h-7 px-2 rounded-md vx-mono text-[10.5px] text-zinc-200 flex items-center gap-1"
              >
                <Shield className={`w-3 h-3 ${privacy.globalShieldsEnabled ? 'text-[var(--vyro-accent)]' : 'text-amber-400'}`} />
                <span>{privacy.totalBlocked} Blocked</span>
              </button>
              <button
                type="button"
                onClick={() => setAccountsOpen(true)}
                aria-label="Accounts and Sign In"
                className={`h-7 px-2 rounded-md border vx-mono text-[10px] flex items-center gap-1 ${
                  anyAccountSignedIn
                    ? 'border-[var(--vyro-accent)]/35 text-[var(--vyro-accent)] bg-[var(--vyro-accent)]/10'
                    : 'border-white/10 text-zinc-300 bg-[#111114]'
                }`}
              >
                <UserCheck className="w-3 h-3" />
                <span>{anyAccountSignedIn ? 'Account' : 'Login'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAgentDrawerOpen(true)}
                aria-label="Open Agent & CLI Drawer"
                className={`h-7 px-2 rounded-md border vx-mono text-[10px] font-medium flex items-center gap-1 ${
                  agentStatus.enabled && !agentStatus.paused
                    ? 'border-[var(--vyro-accent)]/40 text-[var(--vyro-accent)] bg-[var(--vyro-accent)]/10'
                    : 'border-white/10 text-zinc-300 bg-[#111114]'
                }`}
              >
                <Terminal className="w-3 h-3" />
                <span>AI</span>
              </button>
            </div>
          </div>
        ) : !dockCompact ? (
          /* MOBILE Active Webpage Top Chrome/Brave Address Bar */
          <div className="h-11 px-2 bg-[#111114] flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleNavigate('vyro://home')}
              aria-label="Home"
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-100 shrink-0"
            >
              <Home className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setOmniboxOpen(true)}
              aria-label={isSecure ? 'Address bar, secure HTTPS connection' : 'Address bar, connection not secure'}
              className="flex-1 min-w-0 h-8 px-3 rounded-full bg-[#09090b] border border-white/10 vx-mono text-[11.5px] text-zinc-200 flex items-center gap-1.5"
            >
              {isSecure
                ? <Lock aria-label="Secure HTTPS connection" className="w-3 h-3 text-[var(--vyro-accent)] shrink-0" />
                : <Globe2 aria-label="Connection is not secure" className="w-3 h-3 text-amber-400 shrink-0" />}
              <span className="truncate">{currentDomain}</span>
            </button>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              aria-label="Open site privacy controls"
              title="Site privacy controls"
              className="w-7 h-8 rounded-full flex items-center justify-center text-zinc-300 shrink-0"
            >
              <Shield className={`h-3.5 w-3.5 ${privacy.globalShieldsEnabled ? 'text-[var(--vyro-accent)]' : 'text-amber-400'}`} />
            </button>
            <button
              type="button"
              onClick={() => (activeTab?.isLoading ? window.vyro.tabs.stop() : window.vyro.tabs.reload())}
              aria-label="Reload page"
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${activeTab?.isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setDockCompact(true)}
              aria-label="Minimize bar to full-screen"
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 shrink-0"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
        ) : null}

        {/* Loading Progress Strip */}
        {activeTab?.isLoading && (
          <div className="w-full h-[2px] bg-white/[0.06] overflow-hidden">
            <div className="h-full vx-load-bar w-[72%]" />
          </div>
        )}

        {/* Find-in-Page Bar */}
        {findBarOpen && (
          <div className="px-4 py-2 bg-[#111114] border-t border-white/10 flex items-center gap-2">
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
      </header>

      {/* Main Content (Chrome/Brave New Tab Page OR Edge-to-edge WebView) */}
      <main className={`flex-1 overflow-y-auto no-scrollbar ${isHome ? 'px-4 py-6 sm:py-12' : 'p-0'}`}>
        {offline && <OfflineStateCard onRetry={() => setOffline(!navigator.onLine)} />}

        {isHome ? (
          <div className="max-w-xl mx-auto flex flex-col gap-5">
            {/* Clean Chrome/Brave Center Wordmark + Status */}
            <div className="flex flex-col items-center gap-2 text-center pt-1">
              <VyroLogo size="lg" privateMode={activeTab?.isPrivate} />
              <div className="flex flex-wrap items-center justify-center gap-1.5 vx-mono text-[10.5px]">
                <button
                  type="button"
                  onClick={() => handleSignIn('google')}
                  className={`px-2.5 py-1 rounded-full border ${
                    auth.googleSignedIn
                      ? 'border-[var(--vyro-accent)]/35 text-[var(--vyro-accent)] bg-[var(--vyro-accent)]/10'
                      : 'border-white/10 text-zinc-300 bg-[#111114] hover:border-white/25'
                  }`}
                >
                  {auth.googleSignedIn ? 'Google: Active' : 'Sign in with Google'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSignIn('github')}
                  className={`px-2.5 py-1 rounded-full border ${
                    auth.githubSignedIn
                      ? 'border-[var(--vyro-accent)]/35 text-[var(--vyro-accent)] bg-[var(--vyro-accent)]/10'
                      : 'border-white/10 text-zinc-300 bg-[#111114] hover:border-white/25'
                  }`}
                >
                  {auth.githubSignedIn ? `GitHub: ${auth.githubUser ? `@${auth.githubUser}` : 'Active'}` : 'Sign in with GitHub'}
                </button>
              </div>
            </div>

            {/* Pill Search / URL / >command Input */}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                aria-label="Search or enter address"
                onClick={() => setOmniboxOpen(true)}
                className="vx-panel hover:border-white/25 rounded-full px-4 py-3 flex items-center gap-3 w-full text-left transition-colors"
              >
                <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                <span className="flex-1 vx-mono text-[13px] text-zinc-400 truncate">
                  Search, URL, or &gt;command
                </span>
                <span className="vx-mono px-2 py-0.5 rounded-full bg-[#18181b] border border-white/10 text-[10px] uppercase text-zinc-300 shrink-0">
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

            {/* Chrome/Brave Style Top Sites Shortcuts */}
            <section aria-label="Favorites">
              <div className="flex items-center justify-between mb-2 px-0.5">
                <span className="vx-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">Top Sites</span>
                <button
                  type="button"
                  onClick={() => setTabsOpen(true)}
                  className="vx-mono text-[10.5px] text-zinc-400 hover:text-zinc-100"
                >
                  {workspaceTabs.length} Open
                </button>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {shortcuts.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => void handleNavigate(sc.url)}
                    className="vx-panel hover:border-white/25 rounded-xl py-3 px-2 flex flex-col items-center gap-1.5 transition-colors"
                  >
                    <SiteFavicon url={sc.url} title={sc.title} size={24} />
                    <span className="text-[11px] font-medium text-zinc-300 truncate max-w-full">{sc.title}</span>
                  </button>
                ))}
              </div>
            </section>

            {recentSites.length > 0 && (
              <section aria-label="Recent sites" className="flex flex-col gap-2">
                <span className="vx-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">Recent sites</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  {recentSites.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => void handleNavigate(entry.url)}
                      className="vx-panel rounded-lg px-3 py-2 flex min-w-0 items-center gap-2 text-left hover:border-white/25"
                    >
                      <SiteFavicon url={entry.url} title={entry.title} size={18} />
                      <span className="min-w-0">
                        <span className="block truncate text-[11.5px] text-zinc-200">
                          {entry.title || extractDomain(entry.url)}
                        </span>
                        <span className="block truncate vx-mono text-[10px] text-zinc-500">
                          {extractDomain(entry.url)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Brave-style Compact Telemetry + AI Plane Strip */}
            <div className="vx-panel rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 vx-mono text-[10.5px] text-zinc-400">
              <span className="flex items-center gap-2 min-w-0 truncate">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${privacy.globalShieldsEnabled ? 'bg-[var(--vyro-accent)]' : 'bg-amber-400'}`} />
                <span className="truncate">
                  {privacy.globalShieldsEnabled ? 'SHIELD ON' : 'SHIELD PAUSED'} · {privacy.totalBlocked} blk · DoH · {tabs.length} tabs
                </span>
              </span>
              <button
                type="button"
                onClick={() => setAgentDrawerOpen(true)}
                className="text-zinc-300 hover:text-[var(--vyro-accent)] shrink-0"
              >
                {agentStatus.enabled ? (agentStatus.paused ? 'agent:paused' : 'agent:ready') : 'agent:cli'}
              </button>
            </div>
          </div>
        ) : (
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

      {/* MOBILE Bottom Chrome/Brave Navigation Dock (Desktop uses top tab/tool bar!) */}
      {isMobileUi && (
        <footer
          ref={footerRef}
          className={`shrink-0 z-30 flex items-center justify-center bg-[#09090b] transition-all duration-150 ${
            !isHome && dockCompact
              ? isElectron
                ? 'h-0 overflow-hidden border-0 p-0'
                : 'h-10 px-2'
              : 'h-12 px-2 border-t border-white/[0.08]'
          }`}
        >
          {!isHome && dockCompact ? (
            <div className="vx-panel rounded-full h-7 px-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOmniboxOpen(true)}
                className="min-w-0 flex items-center gap-1.5 vx-mono text-[11px] text-zinc-200"
              >
                <Lock className="w-3 h-3 text-[var(--vyro-accent)] shrink-0" />
                <span className="truncate max-w-[140px]">{currentDomain}</span>
              </button>
              <button
                type="button"
                onClick={() => setDockCompact(false)}
                aria-label="Expand browser bar"
                className="vx-mono text-[10.5px] text-zinc-400 hover:text-zinc-100 flex items-center gap-0.5 shrink-0"
              >
                <span>{workspaceTabs.length}</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <nav
              aria-label="Browser Navigation Dock"
              className="w-full max-w-md h-10 flex items-center justify-between gap-1"
            >
              <button
                type="button"
                onClick={() => window.vyro.tabs.goBack()}
                aria-label="Back"
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-100"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => window.vyro.tabs.goForward()}
                aria-label="Forward"
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-100"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleCreateTab(false)}
                aria-label="New Tab"
                className="w-9 h-9 rounded-full vx-panel-2 flex items-center justify-center text-zinc-100"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTabsOpen(true)}
                aria-label="Open Tab Switcher"
                className="h-8 px-2.5 rounded-lg vx-panel vx-mono text-[11px] text-zinc-200 flex items-center gap-1"
              >
                <Layers className="w-3.5 h-3.5 text-zinc-400" />
                <span>{tabs.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open Menu"
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-100"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </nav>
          )}
        </footer>
      )}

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
        workspaces={settings.workspaces}
        activeWorkspaceId={settings.activeWorkspaceId}
        lastClosed={lastClosed}
        onSelectTab={async (id) => {
          await window.vyro.tabs.switch(id);
          const selected = tabs.find((tab) => tab.id === id);
          const selectedWorkspaceId = selected?.workspaceId ?? 'personal';
          if (selected && selectedWorkspaceId !== settings.activeWorkspaceId) {
            setSettings(await window.vyro.settings.update({ activeWorkspaceId: selectedWorkspaceId }));
          }
          setActiveTabId(id);
          setTabsOpen(false);
        }}
        onCloseTab={handleCloseTab}
        onSelectWorkspace={handleSelectWorkspace}
        onAssignWorkspace={handleAssignWorkspace}
        onCreateWorkspace={(name) => void handleCreateWorkspace(name)}
        onSplitView={(ids) => void handleSplitView(ids)}
        onExitSplitView={() => void handleExitSplitView()}
        splitViewActive={splitViewActive}
        splitViewSupported={isElectron}
        onCreateTab={async (isPrivate) => {
          await handleCreateTab(isPrivate);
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
        isAndroid={window.vyro.system.getPlatform() === 'android'}
        onOpenSection={handleMenuSection}
        onUtility={handleUtility}
        onPanicWipe={handlePanicWipe}
        onClose={() => setMenuOpen(false)}
      />
      <AccountsSheet
        open={accountsOpen}
        auth={auth}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onRefresh={refreshAuth}
        onClose={() => setAccountsOpen(false)}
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

      {toast && (
        <div
          className={`fixed ${isMobileUi && !isHome ? 'bottom-14' : 'bottom-4'} left-1/2 -translate-x-1/2 z-50 whitespace-nowrap vx-panel px-3 py-1.5 rounded-md vx-mono text-[11px] text-zinc-100`}
        >
          {toast}
        </div>
      )}
    </div>
  );
};
