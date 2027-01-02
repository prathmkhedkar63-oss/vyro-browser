export type SearchEngineId = 'duckduckgo' | 'startpage' | 'brave' | 'google' | 'youtube';
export type DohProvider = 'cloudflare' | 'quad9' | 'adguard' | 'system';
export type EqPreset = 'flat' | 'warm' | 'bass' | 'vocal';
export type SleepTimerMinutes = 0 | 15 | 30 | 60;
export type PermissionDecision = 'allow' | 'deny' | 'ask';
export type PermissionKind = 'camera' | 'microphone' | 'location' | 'notifications';
export type AccentPreset = 'mint' | 'blue' | 'violet' | 'amber';
export type UiDensity = 'comfortable' | 'compact';

export interface WorkspaceItem {
  id: string;
  name: string;
}

export interface TabGradient {
  from: string;
  via: string;
  to: string;
}

export interface TabItem {
  id: string;
  workspaceId?: string;
  title: string;
  url: string;
  favicon?: string;
  isPrivate: boolean;
  isDesktopMode: boolean;
  isBackgroundPlay: boolean;
  isLoading: boolean;
  loadProgress: number;
  canGoBack: boolean;
  canGoForward: boolean;
  blockedCount: number;
  lastActiveAt: number;
  gradient: TabGradient;
  previewSummary?: string;
  readerMode?: boolean;
  scrollY?: number;
}

export interface ClosedTabEntry {
  tab: TabItem;
  closedAt: number;
}

export interface RelatedTrack {
  id: string;
  title: string;
  channel: string;
  duration: string;
  artwork: string;
  url: string;
}

export interface YouTubeMediaState {
  active: boolean;
  videoId: string;
  title: string;
  channel: string;
  artwork: string;
  url: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  eq: EqPreset;
  loudness: number;
  sleepTimerMinutes: SleepTimerMinutes;
  stealth144p: boolean;
  pocketGuard: boolean;
  shuffle: boolean;
  repeat: boolean;
  subtitlesEnabled: boolean;
  queue: RelatedTrack[];
}

export type MediaExecCommand =
  | { type: 'togglePlay' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'seek'; seconds: number }
  | { type: 'seekDelta'; delta: number }
  | { type: 'setSpeed'; speed: number }
  | { type: 'setEq'; eq: EqPreset }
  | { type: 'setLoudness'; loudness: number }
  | { type: 'setSleepTimer'; minutes: SleepTimerMinutes }
  | { type: 'setStealth144p'; enabled: boolean }
  | { type: 'setShuffle'; enabled: boolean }
  | { type: 'setRepeat'; enabled: boolean }
  | { type: 'toggleSubtitles' }
  | { type: 'resetStream' }
  | { type: 'playQueueTrack'; track: RelatedTrack };

export interface FilterListStatus {
  id: string;
  name: string;
  ruleCount: number;
  enabled: boolean;
  lastUpdated: string;
  errors: number;
}

export interface YouTubeShieldDiagnostics {
  nativeModeIntact: boolean;
  autoplayUnlocked: boolean;
  adblockPopupSuppressed: boolean;
  googleVideoMediaAllowed: boolean;
  blockedYoutubeAds: number;
  lastSkipLatencyMs: number;
  activeLists: FilterListStatus[];
}

export interface SiteException {
  domain: string;
  shieldsPaused: boolean;
  updatedAt: number;
}

export interface SitePermissions {
  domain: string;
  camera: PermissionDecision;
  microphone: PermissionDecision;
  location: PermissionDecision;
  notifications: PermissionDecision;
}

export interface PrivacyStats {
  globalShieldsEnabled: boolean;
  adsBlocked: number;
  trackersBlocked: number;
  scriptsBlocked: number;
  totalBlocked: number;
  dataSavedKb: number;
  dohProvider: DohProvider;
  exceptions: SiteException[];
  filterLists: FilterListStatus[];
}

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  createdAt: number;
  offlineSaved?: boolean;
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  visitedAt: number;
}

export interface DownloadItem {
  id: string;
  filename: string;
  url: string;
  sizeBytes: number;
  receivedBytes?: number;
  progress: number;
  state: 'progressing' | 'paused' | 'completed' | 'failed' | 'cancelled';
  path?: string;
  canPause?: boolean;
  startedAt: number;
}

export interface OfflineSnapshotItem {
  id: string;
  title: string;
  url: string;
  savedAt: number;
  sizeBytes: number;
  path: string;
}

export interface ShortcutItem {
  id: string;
  title: string;
  url: string;
  icon: string;
}

export interface VaultItem {
  id: string;
  label: string;
  category: 'note' | 'passkey' | 'totp' | 'secret';
  encryptedPayload: string;
  updatedAt: number;
}

export interface PdfDocRecord {
  id: string;
  name: string;
  pageCount: number;
  sizeBytes: number;
  locked: boolean;
  darkMode: boolean;
  updatedAt: number;
  base64Data: string;
}

export interface VyroSettings {
  searchEngine: SearchEngineId;
  doHProvider: DohProvider;
  preserveYoutubeOnWipe: boolean;
  doubleClickVolumeTrackSkip: boolean;
  backgroundAudioEnabled: boolean;
  defaultSpeed: number;
  defaultEq: EqPreset;
  reducedMotionOverride: 'system' | 'reduce' | 'motion';
  githubRepo: string;
  onboardingComplete: boolean;
  showFloatingHeadphones: boolean;
  showFloatingTabBubble: boolean;
  accentPreset: AccentPreset;
  uiDensity: UiDensity;
  highContrast: boolean;
  restoreSessionOnStartup: boolean;
  workspaces: WorkspaceItem[];
  activeWorkspaceId: string;
}

export interface ReleaseUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  tagName: string;
  publishedAt: string;
  releaseNotes: string;
  downloadUrl: string;
  assetName: string;
  sha256: string;
}

export interface AuthAccountStatus {
  googleSignedIn: boolean;
  githubSignedIn: boolean;
  githubUser?: string;
}

export interface HeliosStatsSummary {
  tokensSaved: number;
  deltaHits: number;
  memoryPages: number;
  macroCount: number;
  vpn: {
    connected: boolean;
    server: string;
    dataUsedMb: number;
    latencyMs: number;
  };
}

export interface LanternLaunchResult {
  platformSupported: boolean;
  appInstalled: boolean;
  launchRequested: boolean;
  installUrl: string;
  message?: string;
}

export type BrowserUtilityAction =
  | 'readerMode'
  | 'translate'
  | 'findInPage'
  | 'desktopMode'
  | 'elementZap'
  | 'tiltVeil'
  | 'privacyVeil'
  | 'pipMode'
  | 'qrShare'
  | 'screenshot'
  | 'saveOffline'
  | 'addToHome'
  | 'shareSheet';

export interface VyroAPI {
  vpn: {
    openLantern: () => Promise<LanternLaunchResult>;
  };
  tabs: {
    list: () => Promise<TabItem[]>;
    getActiveId: () => Promise<string | null>;
    create: (options?: { url?: string; isPrivate?: boolean; activate?: boolean }) => Promise<TabItem>;
    close: (tabId: string) => Promise<{ closed: ClosedTabEntry | null; activeId: string | null }>;
    switch: (tabId: string) => Promise<TabItem | null>;
    setWorkspace: (tabId: string, workspaceId: string) => Promise<TabItem | null>;
    restoreClosed: () => Promise<TabItem | null>;
    reload: (tabId?: string) => Promise<void>;
    stop: (tabId?: string) => Promise<void>;
    goBack: (tabId?: string) => Promise<boolean>;
    goForward: (tabId?: string) => Promise<boolean>;
    navigate: (urlOrQuery: string, tabId?: string) => Promise<TabItem | null>;
    setDesktopMode: (tabId: string, enabled: boolean) => Promise<TabItem | null>;
    setBackgroundPlay: (tabId: string, enabled: boolean) => Promise<TabItem | null>;
    execMedia: (command: MediaExecCommand, tabId?: string) => Promise<YouTubeMediaState>;
    getMediaState: (tabId?: string) => Promise<YouTubeMediaState>;
    getRelatedMedia: (tabId?: string) => Promise<RelatedTrack[]>;
    saveAsPdf: (tabId?: string) => Promise<{ ok: boolean; path?: string; base64?: string }>;
    captureScreenshot: (tabId?: string) => Promise<{ ok: boolean; dataUrl?: string }>;
    setSplitView: (tabIds: [string, string] | null) => Promise<void>;
    runUtility: (action: BrowserUtilityAction, payload?: { query?: string; tabId?: string }) => Promise<{ ok: boolean; data?: string }>;
  };
  privacy: {
    getStats: () => Promise<PrivacyStats>;
    getSiteBlocked: (domain: string) => Promise<number>;
    getFilterLists: () => Promise<FilterListStatus[]>;
    updateFilterLists: () => Promise<FilterListStatus[]>;
    setSiteException: (domain: string, paused: boolean) => Promise<SiteException[]>;
    toggleGlobalShields: (enabled: boolean) => Promise<boolean>;
    getSitePermissions: (domain: string) => Promise<SitePermissions>;
    setSitePermission: (domain: string, permission: PermissionKind, decision: PermissionDecision) => Promise<SitePermissions>;
    clearSiteData: (domain: string) => Promise<void>;
    getYouTubeDiagnostics: () => Promise<YouTubeShieldDiagnostics>;
    panicWipe: (options?: { preserveYoutube?: boolean }) => Promise<{ wipedAt: number; preservedYoutube: boolean }>;
  };
  bookmarks: {
    list: () => Promise<BookmarkItem[]>;
    add: (item: { title: string; url: string; offlineSaved?: boolean }) => Promise<BookmarkItem>;
    remove: (id: string) => Promise<void>;
    toggle: (title: string, url: string) => Promise<{ bookmarked: boolean; items: BookmarkItem[] }>;
  };
  offline: {
    list: () => Promise<OfflineSnapshotItem[]>;
    save: (tabId: string, title: string, url: string) => Promise<OfflineSnapshotItem>;
    open: (id: string) => Promise<void>;
    remove: (id: string) => Promise<void>;
  };
  backup: {
    export: () => Promise<string>;
    import: (json: string) => Promise<{ bookmarks: number; history: number }>;
  };
  history: {
    list: () => Promise<HistoryEntry[]>;
    add: (entry: { title: string; url: string }) => Promise<HistoryEntry>;
    remove: (id: string) => Promise<void>;
    clear: (preserveYoutube?: boolean) => Promise<void>;
  };
  downloads: {
    list: () => Promise<DownloadItem[]>;
    add: (item: Omit<DownloadItem, 'id' | 'startedAt'>) => Promise<DownloadItem>;
    pause: (id: string) => Promise<boolean>;
    resume: (id: string) => Promise<boolean>;
    cancel: (id: string) => Promise<boolean>;
    showInFolder: (id: string) => Promise<boolean>;
    remove: (id: string) => Promise<void>;
    clear: () => Promise<void>;
  };
  shortcuts: {
    list: () => Promise<ShortcutItem[]>;
    add: (item: Omit<ShortcutItem, 'id'>) => Promise<ShortcutItem[]>;
    remove: (id: string) => Promise<ShortcutItem[]>;
    pinToHome: (title: string, url: string) => Promise<boolean>;
  };
  settings: {
    get: () => Promise<VyroSettings>;
    update: (patch: Partial<VyroSettings>) => Promise<VyroSettings>;
  };
  vault: {
    isInitialized: () => Promise<boolean>;
    isUnlocked: () => Promise<boolean>;
    setupPasscode: (passcode: string) => Promise<boolean>;
    unlock: (passcode: string, biometric?: boolean) => Promise<boolean>;
    lock: () => Promise<void>;
    listItems: () => Promise<VaultItem[]>;
    saveItem: (item: { id?: string; label: string; category: VaultItem['category']; encryptedPayload: string }) => Promise<VaultItem[]>;
    deleteItem: (id: string) => Promise<VaultItem[]>;
  };
  docs: {
    list: () => Promise<PdfDocRecord[]>;
    saveRecord: (doc: Omit<PdfDocRecord, 'id' | 'updatedAt'> & { id?: string }) => Promise<PdfDocRecord>;
    deleteRecord: (id: string) => Promise<void>;
  };
  updater: {
    getCurrentVersion: () => Promise<string>;
    checkForUpdates: (repoOverride?: string) => Promise<ReleaseUpdateInfo>;
  };
  auth?: {
    getStatus: () => Promise<AuthAccountStatus>;
    signIn: (provider: 'google' | 'github') => Promise<TabItem | null>;
    signOut: (provider: 'google' | 'github') => Promise<AuthAccountStatus>;
  };
  system: {
    getPlatform: () => 'electron' | 'android' | 'web';
    isMobilePreview: () => boolean;
    refreshMobileBundle: () => Promise<void>;
    checkBundleUpdated?: () => Promise<{ stale: boolean }>;
    minimizeWindow?: () => Promise<void>;
    closeWindow?: () => Promise<void>;
    openExternal?: (url: string) => Promise<void>;
    setOverlaysOpen?: (open: boolean) => Promise<void>;
    setViewportInsets?: (insets: { top: number; bottom: number; viewportHeight?: number }) => Promise<void>;
    getAgentStatus?: () => Promise<{ enabled: boolean; paused: boolean; recentCount: number; lastActionLabel: string }>;
    setAgentPaused?: (paused: boolean) => Promise<{ enabled: boolean; paused: boolean; recentCount: number; lastActionLabel: string }>;
    onAgentStatus?: (callback: (status: { enabled: boolean; paused: boolean; recentCount: number; lastActionLabel: string }) => void) => () => void;
    onBundleUpdated?: (callback: (payload: { stale: boolean }) => void) => () => void;
    onWebviewScroll?: (callback: (direction: 'up' | 'down') => void) => () => void;
    onChromeAction?: (callback: (action: string) => void) => () => void;
    onStateSync?: (callback: (payload: { tabs: TabItem[]; activeTabId: string | null }) => void) => () => void;
    onMediaSync?: (callback: (state: YouTubeMediaState) => void) => () => void;
  };
}
