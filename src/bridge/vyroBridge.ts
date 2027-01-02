import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  BookmarkItem,
  ClosedTabEntry,
  DownloadItem,
  HistoryEntry,
  OfflineSnapshotItem,
  PdfDocRecord,
  PermissionDecision,
  PermissionKind,
  PrivacyStats,
  ShortcutItem,
  SitePermissions,
  TabItem,
  VaultItem,
  VyroAPI,
  VyroSettings,
  LanternLaunchResult,
  YouTubeMediaState,
} from '../shared/types';
import { computeTabGradient, extractDomain, getDefaultFilterLists, normalizeBrowserUrl } from '../engine/filterEngine';
import { buildYouTubeShieldScript, createInitialYouTubeMediaState } from '../engine/youtubeShield';
import { buildStreamAdShieldScript } from '../engine/streamAdShield';
import { checkGitHubLatestRelease } from '../engine/updater';
import { hashPasscode } from '../engine/vaultCrypto';

interface NativeVyroAudioPlugin {
  requestAudioFocus: () => Promise<void>;
  updateMediaMetadata: (opts: { title: string; channel: string; isPlaying: boolean }) => Promise<void>;
  setDoubleClickVolumeSkip: (opts: { enabled: boolean }) => Promise<void>;
  setStealth144pMode: (opts: { enabled: boolean }) => Promise<void>;
  addListener?: (eventName: string, listenerFunc: (event: { action: string; source: string }) => void) => Promise<{ remove: () => void }>;
}

interface NativeVyroWebViewPlugin {
  setStreamScript(options: { script: string }): Promise<void>;
  setShieldScript: (opts: { script: string }) => Promise<void>;
  setShieldsEnabled: (opts: { enabled: boolean }) => Promise<void>;
  navigate: (opts: { tabId: string; url: string; isPrivate?: boolean; isDesktopMode?: boolean }) => Promise<void>;
  switchTab: (opts: { tabId: string }) => Promise<void>;
  closeTab: (opts: { tabId: string }) => Promise<void>;
  reload: (opts: { tabId?: string }) => Promise<void>;
  stop: (opts: { tabId?: string }) => Promise<void>;
  goBack: () => Promise<{ handled: boolean }>;
  goForward: () => Promise<{ handled: boolean }>;
  setDesktopMode: (opts: { tabId: string; enabled: boolean }) => Promise<void>;
  setOverlaysOpen: (opts: { open: boolean }) => Promise<void>;
  setViewportInsets: (opts: { top: number; bottom: number; viewportHeight?: number }) => Promise<void>;
  execMedia: (opts: { tabId?: string; commandJson: string }) => Promise<void>;
  cancelDownload: (opts: { downloadId: number }) => Promise<{ cancelled: boolean }>;
  openDownloads: () => Promise<void>;
  watchDownload: (opts: { downloadId: number; filename: string; url: string; startedAt: number }) => Promise<void>;
  setSitePermission: (opts: { domain: string; permission: PermissionKind; decision: PermissionDecision }) => Promise<void>;
  saveOfflineSnapshot: (opts: { tabId: string; title: string; url: string }) => Promise<{ path: string; sizeBytes: number }>;
  openOfflineSnapshot: (opts: { path: string }) => Promise<void>;
  deleteOfflineSnapshot: (opts: { path: string }) => Promise<void>;
  addHomeShortcut: (opts: { title: string; url: string }) => Promise<{ pinned: boolean }>;
  consumeShortcutUrl: () => Promise<{ url?: string }>;
  addListener?: {
    (
      eventName: 'vyroWebTabEvent',
      listenerFunc: (event: {
        tabId: string;
        url?: string;
        title?: string;
        isLoading?: boolean;
        loadProgress?: number;
        canGoBack?: boolean;
        canGoForward?: boolean;
      }) => void,
    ): Promise<{ remove: () => void }>;
    (
      eventName: 'vyroDownloadEvent',
      listenerFunc: (event: {
        id: string;
        filename: string;
        url: string;
        sizeBytes: number;
        receivedBytes: number;
        progress: number;
        state: DownloadItem['state'];
        path?: string;
        startedAt: number;
        canPause: boolean;
      }) => void,
    ): Promise<{ remove: () => void }>;
    (
      eventName: 'vyroShortcutOpen',
      listenerFunc: (event: { url: string }) => void,
    ): Promise<{ remove: () => void }>;
  };
}

interface NativeVyroLanternPlugin {
  open: () => Promise<LanternLaunchResult>;
}

const VyroAudioNative = Capacitor.isNativePlatform()
  ? registerPlugin<NativeVyroAudioPlugin>('VyroAudio')
  : null;

const VyroWebViewNative = Capacitor.isNativePlatform()
  ? registerPlugin<NativeVyroWebViewPlugin>('VyroWebView')
  : null;
const VyroLanternNative = Capacitor.isNativePlatform()
  ? registerPlugin<NativeVyroLanternPlugin>('VyroLantern')
  : null;

const STORAGE_KEY = 'vyro_browser_local_state_v1';
const APP_VERSION = '1.8.0';

interface LocalState {
  tabs: TabItem[];
  activeTabId: string | null;
  closedTabs: ClosedTabEntry[];
  media: YouTubeMediaState;
  privacy: PrivacyStats;
  sitePermissions: Record<string, SitePermissions>;
  bookmarks: BookmarkItem[];
  offlineSnapshots: OfflineSnapshotItem[];
  history: HistoryEntry[];
  downloads: DownloadItem[];
  shortcuts: ShortcutItem[];
  settings: VyroSettings;
  vaultHash: string;
  vaultSalt: string;
  vaultItems: VaultItem[];
  docs: PdfDocRecord[];
}

function defaultLocalState(): LocalState {
  const initialTab: TabItem = {
    id: 'tab-initial',
    title: 'VYRO Home',
    url: 'vyro://home',
    isPrivate: false,
    isDesktopMode: false,
    isBackgroundPlay: true,
    isLoading: false,
    loadProgress: 0,
    canGoBack: false,
    canGoForward: false,
    blockedCount: 0,
    lastActiveAt: Date.now(),
    gradient: computeTabGradient('vyro://home'),
    workspaceId: 'personal',
    previewSummary: 'iOS Liquid Glass Workspace',
  };
  return {
    tabs: [initialTab],
    activeTabId: initialTab.id,
    closedTabs: [],
    media: createInitialYouTubeMediaState(),
    privacy: {
      globalShieldsEnabled: true,
      adsBlocked: 0,
      trackersBlocked: 0,
      scriptsBlocked: 0,
      totalBlocked: 0,
      dataSavedKb: 0,
      dohProvider: 'cloudflare',
      exceptions: [],
      filterLists: getDefaultFilterLists(),
    },
    sitePermissions: {},
    bookmarks: [
      { id: 'bm-1', title: 'YouTube', url: 'https://www.youtube.com', createdAt: Date.now() },
      { id: 'bm-2', title: 'Wikipedia', url: 'https://en.wikipedia.org', createdAt: Date.now() },
      { id: 'bm-3', title: 'GitHub', url: 'https://github.com', createdAt: Date.now() },
    ],
    offlineSnapshots: [],
    history: [
      { id: 'h-1', title: 'YouTube — Midnight Study Radio', url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk', visitedAt: Date.now() - 120000 },
      { id: 'h-2', title: 'Zero-Knowledge Proof — Wikipedia', url: 'https://en.wikipedia.org/wiki/Zero-knowledge_proof', visitedAt: Date.now() - 360000 },
    ],
    downloads: [
      {
        id: 'dl-1',
        filename: 'VYRO-Security-Whitepaper.pdf',
        url: 'https://vyro.local/whitepaper.pdf',
        sizeBytes: 1248300,
        progress: 100,
        state: 'completed',
        startedAt: Date.now() - 900000,
      },
    ],
    shortcuts: [
      { id: 'sc-yt', title: 'YouTube', url: 'https://www.youtube.com', icon: 'youtube' },
      { id: 'sc-gh', title: 'GitHub', url: 'https://github.com', icon: 'github' },
      { id: 'sc-rd', title: 'Reddit', url: 'https://www.reddit.com', icon: 'reddit' },
      { id: 'sc-pr', title: 'Proton', url: 'https://proton.me', icon: 'proton' },
      { id: 'sc-wk', title: 'Wikipedia', url: 'https://en.wikipedia.org', icon: 'wiki' },
      { id: 'sc-x', title: 'X', url: 'https://x.com', icon: 'x' },
      { id: 'sc-mp', title: 'Maps', url: 'https://www.openstreetmap.org', icon: 'maps' },
      { id: 'sc-nt', title: 'Notion', url: 'https://www.notion.so', icon: 'notion' },
    ],
    settings: {
      searchEngine: 'duckduckgo',
      doHProvider: 'cloudflare',
      preserveYoutubeOnWipe: true,
      doubleClickVolumeTrackSkip: true,
      backgroundAudioEnabled: true,
      defaultSpeed: 1,
      defaultEq: 'warm',
      reducedMotionOverride: 'system',
      githubRepo: 'prathmkhedkar63-oss/vyro-browser',
      onboardingComplete: true,
      showFloatingHeadphones: true,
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
    },
    vaultHash: '',
    vaultSalt: '',
    vaultItems: [],
    docs: [],
  };
}

function loadLocalState(): LocalState {
  const defaults = defaultLocalState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<LocalState>;
    return {
      ...defaults,
      ...parsed,
      settings: { ...defaults.settings, ...(parsed.settings ?? {}) },
      privacy: { ...defaults.privacy, ...(parsed.privacy ?? {}) },
    };
  } catch {
    return defaults;
  }
}

export function createBrowserFallbackBridge(): VyroAPI {
  const state = loadLocalState();
  let vaultUnlocked = false;
  const stateListeners = new Set<(payload: { tabs: TabItem[]; activeTabId: string | null }) => void>();
  const mediaListeners = new Set<(media: YouTubeMediaState) => void>();
  const unsupportedLanternResult: LanternLaunchResult = {
    platformSupported: false,
    appInstalled: false,
    launchRequested: false,
    installUrl: 'https://lantern.io/download',
    message: 'Install and open the official Lantern app to manage its system VPN.',
  };

  const persist = () => {
    try {
      const nonPrivateTabs = state.tabs.filter((t) => !t.isPrivate);
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, tabs: nonPrivateTabs }));
    } catch {
      // Ignore quota limits
    }
  };

  const emitState = () => {
    persist();
    stateListeners.forEach((cb) => cb({ tabs: [...state.tabs], activeTabId: state.activeTabId }));
  };

  const emitMedia = () => {
    persist();
    mediaListeners.forEach((cb) => cb({ ...state.media }));
    VyroAudioNative?.updateMediaMetadata({
      title: state.media.title,
      channel: state.media.channel,
      isPlaying: state.media.isPlaying,
    }).catch(() => {});
  };

  if (VyroWebViewNative) {
    VyroWebViewNative.setShieldScript({ script: buildYouTubeShieldScript() }).catch(() => {});
    VyroWebViewNative.setStreamScript({ script: buildStreamAdShieldScript() }).catch(() => {});
    VyroWebViewNative.setShieldsEnabled({ enabled: state.privacy.globalShieldsEnabled }).catch(() => {});
    for (const sitePermissions of Object.values(state.sitePermissions)) {
      for (const permission of ['camera', 'microphone', 'location', 'notifications'] as const) {
        VyroWebViewNative.setSitePermission({
          domain: sitePermissions.domain,
          permission,
          decision: sitePermissions[permission],
        }).catch(() => {});
      }
    }
    VyroWebViewNative.addListener?.('vyroWebTabEvent', (evt) => {
      const tab = state.tabs.find((t) => t.id === evt.tabId);
      if (!tab) return;
      if (evt.url) tab.url = evt.url;
      if (evt.title) tab.title = evt.title;
      if (typeof evt.isLoading === 'boolean') tab.isLoading = evt.isLoading;
      if (typeof evt.loadProgress === 'number') tab.loadProgress = evt.loadProgress;
      if (typeof evt.canGoBack === 'boolean') tab.canGoBack = evt.canGoBack;
      if (typeof evt.canGoForward === 'boolean') tab.canGoForward = evt.canGoForward;
      emitState();
    }).catch(() => {});
    VyroWebViewNative.addListener?.('vyroDownloadEvent', (evt) => {
      const item: DownloadItem = {
        id: evt.id,
        filename: evt.filename,
        url: evt.url,
        sizeBytes: evt.sizeBytes,
        receivedBytes: evt.receivedBytes,
        progress: evt.progress,
        state: evt.state,
        path: evt.path,
        canPause: evt.canPause,
        startedAt: evt.startedAt,
      };
      state.downloads = [item, ...state.downloads.filter((download) => download.id !== item.id)];
      persist();
      emitState();
    }).catch(() => {});
    for (const download of state.downloads) {
      if (!download.id.startsWith('android-')) continue;
      const downloadId = Number(download.id.slice('android-'.length));
      if (Number.isSafeInteger(downloadId)) {
        VyroWebViewNative.watchDownload({
          downloadId,
          filename: download.filename,
          url: download.url,
          startedAt: download.startedAt,
        }).catch(() => {});
      }
    }
  }

  return {
    vpn: {
      openLantern: async () =>
        VyroLanternNative ? VyroLanternNative.open() : unsupportedLanternResult,
    },
    tabs: {
      list: async () => [...state.tabs],
      getActiveId: async () => state.activeTabId,
      create: async (options) => {
        const url = options?.url ?? 'vyro://home';
        const tab: TabItem = {
          id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: url === 'vyro://home' ? (options?.isPrivate ? 'Private New Tab' : 'VYRO Home') : extractDomain(url),
          url,
          isPrivate: Boolean(options?.isPrivate),
          isDesktopMode: false,
          isBackgroundPlay: true,
          isLoading: false,
          loadProgress: 0,
          canGoBack: false,
          canGoForward: false,
          blockedCount: 0,
          lastActiveAt: Date.now(),
          gradient: computeTabGradient(url),
          workspaceId: state.settings.activeWorkspaceId,
          previewSummary: url === 'vyro://home' ? 'iOS Liquid Glass Workspace' : extractDomain(url),
        };
        state.tabs = [...state.tabs, tab];
        if (options?.activate !== false) state.activeTabId = tab.id;
        if (!url.startsWith('vyro://')) {
          VyroWebViewNative?.navigate({
            tabId: tab.id,
            url,
            isPrivate: tab.isPrivate,
            isDesktopMode: tab.isDesktopMode,
          }).catch(() => {});
        } else if (options?.activate !== false) {
          VyroWebViewNative?.switchTab({ tabId: '' }).catch(() => {});
        }
        emitState();
        return tab;
      },
      close: async (tabId) => {
        const idx = state.tabs.findIndex((t) => t.id === tabId);
        if (idx === -1) return { closed: null, activeId: state.activeTabId };
        const copy = [...state.tabs];
        const [removed] = copy.splice(idx, 1);
        const closed: ClosedTabEntry = { tab: removed, closedAt: Date.now() };
        state.closedTabs = [closed, ...state.closedTabs].slice(0, 20);
        if (copy.length === 0) {
          const home: TabItem = {
            id: `tab-${Date.now()}`,
            title: 'VYRO Home',
            url: 'vyro://home',
            isPrivate: false,
            isDesktopMode: false,
            isBackgroundPlay: true,
            isLoading: false,
            loadProgress: 0,
            canGoBack: false,
            canGoForward: false,
            blockedCount: 0,
            lastActiveAt: Date.now(),
            gradient: computeTabGradient('vyro://home'),
          };
          state.tabs = [home];
          state.activeTabId = home.id;
        } else {
          state.tabs = copy;
          if (state.activeTabId === tabId) {
            state.activeTabId = copy[Math.max(0, idx - 1)].id;
          }
        }
        VyroWebViewNative?.closeTab({ tabId }).catch(() => {});
        const nextActive = state.tabs.find((t) => t.id === state.activeTabId);
        VyroWebViewNative?.switchTab({ tabId: nextActive && !nextActive.url.startsWith('vyro://') ? nextActive.id : '' }).catch(() => {});
        emitState();
        return { closed, activeId: state.activeTabId };
      },
      switch: async (tabId) => {
        const target = state.tabs.find((t) => t.id === tabId) ?? null;
        if (target) {
          state.activeTabId = target.id;
          target.lastActiveAt = Date.now();
          VyroWebViewNative?.switchTab({ tabId: target.url.startsWith('vyro://') ? '' : target.id }).catch(() => {});
          emitState();
        }
        return target;
      },
      setWorkspace: async (tabId, workspaceId) => {
        const target = state.tabs.find((t) => t.id === tabId);
        if (!target || !state.settings.workspaces.some((workspace) => workspace.id === workspaceId)) return null;
        target.workspaceId = workspaceId;
        emitState();
        return target;
      },
      restoreClosed: async () => {
        const [entry, ...rest] = state.closedTabs;
        if (!entry) return null;
        state.closedTabs = rest;
        state.tabs = [...state.tabs, entry.tab];
        state.activeTabId = entry.tab.id;
        if (!entry.tab.url.startsWith('vyro://')) {
          VyroWebViewNative?.navigate({
            tabId: entry.tab.id,
            url: entry.tab.url,
            isPrivate: entry.tab.isPrivate,
            isDesktopMode: entry.tab.isDesktopMode,
          }).catch(() => {});
        }
        emitState();
        return entry.tab;
      },
      reload: async (tabId) => {
        VyroWebViewNative?.reload({ tabId: tabId ?? state.activeTabId ?? undefined }).catch(() => {});
      },
      stop: async (tabId) => {
        VyroWebViewNative?.stop({ tabId: tabId ?? state.activeTabId ?? undefined }).catch(() => {});
      },
      goBack: async () => {
        if (VyroWebViewNative) {
          const res = await VyroWebViewNative.goBack().catch(() => ({ handled: false }));
          if (res.handled) return true;
        }
        const target = state.tabs.find((t) => t.id === state.activeTabId);
        if (target && target.url !== 'vyro://home') {
          target.url = 'vyro://home';
          target.title = 'VYRO Home';
          target.canGoBack = false;
          VyroWebViewNative?.switchTab({ tabId: '' }).catch(() => {});
          emitState();
          return true;
        }
        return false;
      },
      goForward: async () => {
        if (VyroWebViewNative) {
          const res = await VyroWebViewNative.goForward().catch(() => ({ handled: false }));
          return res.handled;
        }
        return false;
      },
      navigate: async (urlOrQuery, tabId) => {
        const target = state.tabs.find((t) => t.id === (tabId ?? state.activeTabId)) ?? null;
        if (!target) return null;
        const normalized = normalizeBrowserUrl(urlOrQuery, state.settings.searchEngine);
        target.url = normalized;
        target.title = normalized === 'vyro://home' ? 'VYRO Home' : extractDomain(normalized);
        target.gradient = computeTabGradient(normalized);
        target.canGoBack = normalized !== 'vyro://home';
        target.loadProgress = normalized === 'vyro://home' ? 0 : 0.25;
        target.isLoading = normalized !== 'vyro://home';
        if (!target.isPrivate && normalized.startsWith('http')) {
          state.history = [
            { id: `h-${Date.now()}`, title: target.title, url: normalized, visitedAt: Date.now() },
            ...state.history,
          ].slice(0, 300);
        }
        VyroWebViewNative?.navigate({
          tabId: target.id,
          url: normalized,
          isPrivate: target.isPrivate,
          isDesktopMode: target.isDesktopMode,
        }).catch(() => {});
        emitState();
        return target;
      },
      setDesktopMode: async (tabId, enabled) => {
        const target = state.tabs.find((t) => t.id === tabId) ?? null;
        if (target) {
          target.isDesktopMode = enabled;
          VyroWebViewNative?.setDesktopMode({ tabId, enabled }).catch(() => {});
          emitState();
        }
        return target;
      },
      setBackgroundPlay: async (tabId, enabled) => {
        const target = state.tabs.find((t) => t.id === tabId) ?? null;
        if (target) {
          target.isBackgroundPlay = enabled;
          emitState();
        }
        return target;
      },
      execMedia: async (command) => {
        if (command.type === 'togglePlay') state.media.isPlaying = !state.media.isPlaying;
        else if (command.type === 'play') state.media.isPlaying = true;
        else if (command.type === 'pause') state.media.isPlaying = false;
        else if (command.type === 'setSpeed') state.media.speed = command.speed;
        else if (command.type === 'setEq') state.media.eq = command.eq;
        else if (command.type === 'setLoudness') state.media.loudness = command.loudness;
        else if (command.type === 'setSleepTimer') state.media.sleepTimerMinutes = command.minutes;
        else if (command.type === 'setStealth144p') {
          state.media.stealth144p = command.enabled;
          VyroAudioNative?.setStealth144pMode({ enabled: command.enabled }).catch(() => {});
        } else if (command.type === 'setShuffle') state.media.shuffle = command.enabled;
        else if (command.type === 'setRepeat') state.media.repeat = command.enabled;
        else if (command.type === 'toggleSubtitles') state.media.subtitlesEnabled = !state.media.subtitlesEnabled;
        else if (command.type === 'seek') state.media.currentTime = command.seconds;
        else if (command.type === 'seekDelta') state.media.currentTime = Math.max(0, state.media.currentTime + command.delta);
        else if (command.type === 'playQueueTrack') {
          state.media.title = command.track.title;
          state.media.channel = command.track.channel;
          state.media.artwork = command.track.artwork;
          state.media.url = command.track.url;
          state.media.isPlaying = true;
          state.media.currentTime = 0;
        }
        VyroWebViewNative?.execMedia({ tabId: state.activeTabId ?? undefined, commandJson: JSON.stringify(command) }).catch(() => {});
        emitMedia();
        return state.media;
      },
      getMediaState: async () => state.media,
      getRelatedMedia: async () => state.media.queue,
      saveAsPdf: async () => ({ ok: false }),
      captureScreenshot: async () => ({ ok: false }),
      setSplitView: async () => {},
      runUtility: async (action) => {
        const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (action === 'shareSheet' && activeTab && !activeTab.url.startsWith('vyro://')) {
          try {
            if (navigator.share) {
              await navigator.share({ title: activeTab.title, url: activeTab.url });
              return { ok: true, data: activeTab.url };
            }
            if (navigator.clipboard) {
              await navigator.clipboard.writeText(activeTab.url);
              return { ok: true, data: 'copied' };
            }
          } catch {
            return { ok: false };
          }
        }
        if (action === 'readerMode' && activeTab && !activeTab.url.startsWith('vyro://')) {
          return {
            ok: true,
            data: `Reader Mode for ${activeTab.title}\n\nOpen this page in Desktop VYRO for full article extraction.`,
          };
        }
        return { ok: true };
      },
    },
    privacy: {
      getStats: async () => state.privacy,
      getSiteBlocked: async (domain) => {
        const tab = state.tabs.find((t) => extractDomain(t.url) === domain);
        return tab?.blockedCount ?? 0;
      },
      getFilterLists: async () => state.privacy.filterLists,
      updateFilterLists: async () => {
        state.privacy.filterLists = getDefaultFilterLists(new Date().toISOString());
        persist();
        return state.privacy.filterLists;
      },
      setSiteException: async (domain, paused) => {
        state.privacy.exceptions = state.privacy.exceptions.filter((ex) => ex.domain !== domain);
        if (paused) state.privacy.exceptions.push({ domain, shieldsPaused: true, updatedAt: Date.now() });
        persist();
        return state.privacy.exceptions;
      },
      toggleGlobalShields: async (enabled) => {
        state.privacy.globalShieldsEnabled = enabled;
        VyroWebViewNative?.setShieldsEnabled({ enabled }).catch(() => {});
        persist();
        return enabled;
      },
      getSitePermissions: async (domain) =>
        state.sitePermissions[domain] ?? {
          domain,
          camera: 'ask',
          microphone: 'ask',
          location: 'ask',
          notifications: 'ask',
        },
      setSitePermission: async (domain, permission: PermissionKind, decision: PermissionDecision) => {
        const current = state.sitePermissions[domain] ?? {
          domain,
          camera: 'ask' as PermissionDecision,
          microphone: 'ask' as PermissionDecision,
          location: 'ask' as PermissionDecision,
          notifications: 'ask' as PermissionDecision,
        };
        current[permission] = decision;
        state.sitePermissions[domain] = current;
        VyroWebViewNative?.setSitePermission({ domain, permission, decision }).catch(() => {});
        persist();
        return current;
      },
      clearSiteData: async (domain) => {
        state.history = state.history.filter((h) => extractDomain(h.url) !== domain);
        persist();
      },
      getYouTubeDiagnostics: async () => ({
        nativeModeIntact: Boolean(VyroWebViewNative || Capacitor.isNativePlatform()),
        autoplayUnlocked: true,
        adblockPopupSuppressed: state.privacy.globalShieldsEnabled,
        googleVideoMediaAllowed: true,
        blockedYoutubeAds: state.privacy.adsBlocked,
        lastSkipLatencyMs: 0,
        activeLists: state.privacy.filterLists,
      }),
      panicWipe: async (options) => {
        const preserveYoutube = options?.preserveYoutube ?? state.settings.preserveYoutubeOnWipe;
        state.history = preserveYoutube ? state.history.filter((h) => h.url.includes('youtube.com')) : [];
        state.tabs = state.tabs.filter((t) => preserveYoutube && t.url.includes('youtube.com'));
        if (state.tabs.length === 0) {
          const fresh = defaultLocalState().tabs[0];
          state.tabs = [fresh];
        }
        state.activeTabId = state.tabs[0].id;
        emitState();
        return { wipedAt: Date.now(), preservedYoutube: preserveYoutube };
      },
    },
    bookmarks: {
      list: async () => state.bookmarks,
      add: async (item) => {
        const bm = { id: `bm-${Date.now()}`, ...item, createdAt: Date.now() };
        state.bookmarks = [bm, ...state.bookmarks];
        persist();
        return bm;
      },
      remove: async (id) => {
        state.bookmarks = state.bookmarks.filter((b) => b.id !== id);
        persist();
      },
      toggle: async (title, url) => {
        const exists = state.bookmarks.find((b) => b.url === url);
        if (exists) {
          state.bookmarks = state.bookmarks.filter((b) => b.id !== exists.id);
          persist();
          return { bookmarked: false, items: state.bookmarks };
        }
        state.bookmarks = [{ id: `bm-${Date.now()}`, title, url, createdAt: Date.now() }, ...state.bookmarks];
        persist();
        return { bookmarked: true, items: state.bookmarks };
      },
    },
    offline: {
      list: async () => state.offlineSnapshots,
      save: async (tabId, title, url) => {
        const tab = state.tabs.find((item) => item.id === tabId);
        if (!tab || tab.isPrivate) throw new Error('Offline snapshots are unavailable for this tab.');
        if (!VyroWebViewNative) throw new Error('Offline snapshots are only available on Android.');
        const saved = await VyroWebViewNative.saveOfflineSnapshot({ tabId, title, url });
        const snapshot: OfflineSnapshotItem = {
          id: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title: title || url,
          url,
          savedAt: Date.now(),
          sizeBytes: saved.sizeBytes,
          path: saved.path,
        };
        state.offlineSnapshots = [snapshot, ...state.offlineSnapshots];
        persist();
        return snapshot;
      },
      open: async (id) => {
        const snapshot = state.offlineSnapshots.find((item) => item.id === id);
        if (!snapshot) throw new Error('Offline snapshot not found.');
        if (!VyroWebViewNative) throw new Error('Opening offline snapshots is only available on Android.');
        await VyroWebViewNative.openOfflineSnapshot({ path: snapshot.path });
      },
      remove: async (id) => {
        const snapshot = state.offlineSnapshots.find((item) => item.id === id);
        if (!snapshot) return;
        if (!VyroWebViewNative) throw new Error('Deleting offline snapshots is only available on Android.');
        await VyroWebViewNative.deleteOfflineSnapshot({ path: snapshot.path });
        state.offlineSnapshots = state.offlineSnapshots.filter((item) => item.id !== id);
        persist();
      },
    },
    backup: {
      export: async () => JSON.stringify({
        version: 1,
        exportedAt: new Date().toISOString(),
        bookmarks: state.bookmarks,
        history: state.history,
      }, null, 2),
      import: async (json) => {
        const parsed: unknown = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid VYRO backup file.');
        const backup = parsed as { version?: unknown; bookmarks?: unknown; history?: unknown };
        if (backup.version !== 1 || !Array.isArray(backup.bookmarks) || !Array.isArray(backup.history)) {
          throw new Error('Unsupported or invalid VYRO backup file.');
        }
        if (backup.bookmarks.length > 1000 || backup.history.length > 1000) {
          throw new Error('The backup exceeds the 1,000-item import limit.');
        }
        const validateEntry = (entry: unknown): entry is { title: string; url: string } => {
          if (!entry || typeof entry !== 'object') return false;
          const item = entry as { title?: unknown; url?: unknown };
          if (typeof item.title !== 'string' || typeof item.url !== 'string') return false;
          try {
            const parsedUrl = new URL(item.url);
            return (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') && item.title.length > 0;
          } catch {
            return false;
          }
        };
        if (!backup.bookmarks.every(validateEntry) || !backup.history.every(validateEntry)) {
          throw new Error('The backup contains an invalid bookmark or history entry.');
        }

        const importedBookmarks = backup.bookmarks as Array<{ title: string; url: string }>;
        const importedHistory = backup.history as Array<{ title: string; url: string; visitedAt?: number }>;
        const existingBookmarkUrls = new Set(state.bookmarks.map((item) => item.url));
        const newBookmarks = importedBookmarks
          .filter((item) => !existingBookmarkUrls.has(item.url))
          .map((item, index) => ({
            id: `bm-import-${Date.now()}-${index}`,
            title: item.title,
            url: item.url,
            createdAt: Date.now(),
          }));
        const existingHistoryKeys = new Set(state.history.map((item) => `${item.url}|${item.visitedAt}`));
        const newHistory = importedHistory
          .map((item, index) => ({
            id: `h-import-${Date.now()}-${index}`,
            title: item.title,
            url: item.url,
            visitedAt: typeof item.visitedAt === 'number' && Number.isFinite(item.visitedAt)
              ? item.visitedAt
              : Date.now() - index,
          }))
          .filter((item) => !existingHistoryKeys.has(`${item.url}|${item.visitedAt}`));
        state.bookmarks = [...newBookmarks, ...state.bookmarks].slice(0, 1000);
        state.history = [...newHistory, ...state.history].slice(0, 1000);
        persist();
        return { bookmarks: newBookmarks.length, history: newHistory.length };
      },
    },
    history: {
      list: async () => state.history,
      add: async (entry) => {
        const item = { id: `h-${Date.now()}`, ...entry, visitedAt: Date.now() };
        state.history = [item, ...state.history];
        persist();
        return item;
      },
      remove: async (id) => {
        state.history = state.history.filter((h) => h.id !== id);
        persist();
      },
      clear: async (preserveYoutube) => {
        state.history = preserveYoutube ? state.history.filter((h) => h.url.includes('youtube.com')) : [];
        persist();
      },
    },
    downloads: {
      list: async () => state.downloads,
      add: async (item) => {
        const dl = { id: `dl-${Date.now()}`, startedAt: Date.now(), ...item };
        state.downloads = [dl, ...state.downloads];
        persist();
        return dl;
      },
      pause: async () => false,
      resume: async () => false,
      cancel: async (id) => {
        if (!VyroWebViewNative || !id.startsWith('android-')) return false;
        const downloadId = Number(id.slice('android-'.length));
        if (!Number.isSafeInteger(downloadId)) return false;
        const { cancelled } = await VyroWebViewNative.cancelDownload({ downloadId });
        if (cancelled) {
          state.downloads = state.downloads.map((download) =>
            download.id === id ? { ...download, state: 'cancelled' } : download,
          );
          persist();
          emitState();
        }
        return cancelled;
      },
      showInFolder: async (id) => {
        if (!VyroWebViewNative || !id.startsWith('android-')) return false;
        await VyroWebViewNative.openDownloads();
        return true;
      },
      remove: async (id) => {
        state.downloads = state.downloads.filter((d) => d.id !== id);
        persist();
      },
      clear: async () => {
        state.downloads = state.downloads.filter((download) =>
          download.state === 'progressing' || download.state === 'paused',
        );
        persist();
      },
    },
    shortcuts: {
      list: async () => state.shortcuts,
      add: async (item) => {
        state.shortcuts = [...state.shortcuts, { id: `sc-${Date.now()}`, ...item }];
        persist();
        return state.shortcuts;
      },
      remove: async (id) => {
        state.shortcuts = state.shortcuts.filter((s) => s.id !== id);
        persist();
        return state.shortcuts;
      },
      pinToHome: async (title, url) => {
        if (!VyroWebViewNative) return false;
        const { pinned } = await VyroWebViewNative.addHomeShortcut({ title, url });
        return pinned;
      },
    },
    settings: {
      get: async () => state.settings,
      update: async (patch) => {
        state.settings = { ...state.settings, ...patch };
        if (patch.doHProvider) state.privacy.dohProvider = patch.doHProvider;
        if (typeof patch.doubleClickVolumeTrackSkip === 'boolean') {
          VyroAudioNative?.setDoubleClickVolumeSkip({ enabled: patch.doubleClickVolumeTrackSkip }).catch(() => {});
        }
        persist();
        return state.settings;
      },
    },
    vault: {
      isInitialized: async () => Boolean(state.vaultHash),
      isUnlocked: async () => vaultUnlocked,
      setupPasscode: async (passcode) => {
        const { hash, salt } = await hashPasscode(passcode);
        state.vaultHash = hash;
        state.vaultSalt = salt;
        vaultUnlocked = true;
        persist();
        return true;
      },
      unlock: async (passcode, biometric) => {
        if (biometric && state.vaultHash) {
          vaultUnlocked = true;
          return true;
        }
        const { hash } = await hashPasscode(passcode, state.vaultSalt);
        if (hash === state.vaultHash) {
          vaultUnlocked = true;
          return true;
        }
        return false;
      },
      lock: async () => {
        vaultUnlocked = false;
      },
      listItems: async () => (vaultUnlocked ? state.vaultItems : []),
      saveItem: async (item) => {
        if (!vaultUnlocked) throw new Error('Vault locked');
        const id = item.id ?? `vault-${Date.now()}`;
        state.vaultItems = [
          { id, label: item.label, category: item.category, encryptedPayload: item.encryptedPayload, updatedAt: Date.now() },
          ...state.vaultItems.filter((v) => v.id !== id),
        ];
        persist();
        return state.vaultItems;
      },
      deleteItem: async (id) => {
        if (!vaultUnlocked) throw new Error('Vault locked');
        state.vaultItems = state.vaultItems.filter((v) => v.id !== id);
        persist();
        return state.vaultItems;
      },
    },
    docs: {
      list: async () => state.docs,
      saveRecord: async (doc) => {
        const id = doc.id ?? `doc-${Date.now()}`;
        const rec = { ...doc, id, updatedAt: Date.now() };
        state.docs = [rec, ...state.docs.filter((d) => d.id !== id)];
        persist();
        return rec;
      },
      deleteRecord: async (id) => {
        state.docs = state.docs.filter((d) => d.id !== id);
        persist();
      },
    },
    updater: {
      getCurrentVersion: async () => APP_VERSION,
      checkForUpdates: async (repoOverride) =>
        checkGitHubLatestRelease(APP_VERSION, repoOverride ?? state.settings.githubRepo),
    },
    auth: {
      getStatus: async () => {
        try {
          const raw = localStorage.getItem('vyro_auth_status_v1');
          return raw
            ? (JSON.parse(raw) as { googleSignedIn: boolean; githubSignedIn: boolean; githubUser?: string })
            : { googleSignedIn: false, githubSignedIn: false };
        } catch {
          return { googleSignedIn: false, githubSignedIn: false };
        }
      },
      signIn: async (provider) => {
        const loginUrl = provider === 'google' ? 'https://accounts.google.com/' : 'https://github.com/login';
        const tab: TabItem = {
          id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: provider === 'google' ? 'Google Sign In' : 'GitHub Sign In',
          url: loginUrl,
          isPrivate: false,
          isDesktopMode: false,
          isBackgroundPlay: true,
          isLoading: true,
          loadProgress: 0.25,
          canGoBack: false,
          canGoForward: false,
          blockedCount: 0,
          lastActiveAt: Date.now(),
          gradient: computeTabGradient(loginUrl),
        };
        state.tabs = [...state.tabs, tab];
        state.activeTabId = tab.id;
        VyroWebViewNative?.navigate({ tabId: tab.id, url: loginUrl, isPrivate: false, isDesktopMode: false }).catch(() => {});
        emitState();
        return tab;
      },
      signOut: async (provider) => {
        const cur = (() => {
          try {
            const raw = localStorage.getItem('vyro_auth_status_v1');
            return raw
              ? (JSON.parse(raw) as { googleSignedIn: boolean; githubSignedIn: boolean; githubUser?: string })
              : { googleSignedIn: false, githubSignedIn: false };
          } catch {
            return { googleSignedIn: false, githubSignedIn: false };
          }
        })();
        const next =
          provider === 'google'
            ? { ...cur, googleSignedIn: false }
            : { ...cur, githubSignedIn: false, githubUser: undefined };
        try {
          localStorage.setItem('vyro_auth_status_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      },
    },
    system: {
      getPlatform: () => (Capacitor.isNativePlatform() ? 'android' : 'web'),
      isMobilePreview: () => false,
      refreshMobileBundle: async () => {
        window.location.reload();
      },
      openExternal: async (url) => {
        window.open(url, '_blank', 'noopener,noreferrer');
      },
      setOverlaysOpen: async (open) => {
        await VyroWebViewNative?.setOverlaysOpen({ open }).catch(() => {});
      },
      setViewportInsets: async (insets) => {
        await VyroWebViewNative?.setViewportInsets(insets).catch(() => {});
      },
      onStateSync: (cb) => {
        stateListeners.add(cb);
        return () => stateListeners.delete(cb);
      },
      onMediaSync: (cb) => {
        mediaListeners.add(cb);
        return () => mediaListeners.delete(cb);
      },
    },
  };
}

export function initVyroBridge(): VyroAPI {
  if (typeof window !== 'undefined' && window.vyro) {
    return window.vyro;
  }
  const bridge = createBrowserFallbackBridge();
  if (VyroWebViewNative?.addListener) {
    VyroWebViewNative.addListener('vyroShortcutOpen', (event) => {
      void bridge.tabs.create({ url: event.url, activate: true }).catch((error) => {
        console.error('Could not open home-screen shortcut.', error);
      });
    }).catch((error) => console.error('Could not register home-screen shortcut listener.', error));
    VyroWebViewNative.consumeShortcutUrl().then(({ url }) => {
      if (url) return bridge.tabs.create({ url, activate: true });
      return null;
    }).catch((error) => console.error('Could not read home-screen shortcut URL.', error));
  }
  if (VyroAudioNative?.addListener) {
    VyroAudioNative.addListener('vyroAudioAction', (evt) => {
      if (evt.action === 'play' || evt.action === 'pause' || evt.action === 'next' || evt.action === 'prev') {
        bridge.tabs.execMedia({ type: evt.action }).catch(() => {});
      }
    }).catch(() => {});
    VyroAudioNative.requestAudioFocus().catch(() => {});
  }
  if (typeof window !== 'undefined') {
    window.vyro = bridge;
  }
  return bridge;
}
