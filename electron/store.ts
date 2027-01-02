import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  BookmarkItem,
  DownloadItem,
  HistoryEntry,
  PdfDocRecord,
  PrivacyStats,
  ShortcutItem,
  SitePermissions,
  TabItem,
  VaultItem,
  VyroSettings,
} from '../src/shared/types';
import { getDefaultFilterLists } from '../src/engine/filterEngine';

export interface PersistedStoreData {
  settings: VyroSettings;
  privacy: PrivacyStats;
  sitePermissions: Record<string, SitePermissions>;
  bookmarks: BookmarkItem[];
  history: HistoryEntry[];
  downloads: DownloadItem[];
  shortcuts: ShortcutItem[];
  vaultPasscodeHash: string;
  vaultSalt: string;
  vaultItems: VaultItem[];
  docs: PdfDocRecord[];
  savedSession: TabItem[];
  savedActiveTabUrl: string;
}

export function createDefaultStoreData(): PersistedStoreData {
  return {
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
      onboardingComplete: false,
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
      { id: 'bm-yt', title: 'YouTube', url: 'https://www.youtube.com', createdAt: Date.now() },
      { id: 'bm-wiki', title: 'Wikipedia', url: 'https://en.wikipedia.org', createdAt: Date.now() },
      { id: 'bm-gh', title: 'GitHub', url: 'https://github.com', createdAt: Date.now() },
    ],
    history: [],
    downloads: [],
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
    vaultPasscodeHash: '',
    vaultSalt: '',
    vaultItems: [],
    docs: [],
    savedSession: [],
    savedActiveTabUrl: '',
  };
}

export class VyroDiskStore {
  private readonly filePath: string;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  public data: PersistedStoreData;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'vyro-store.json');
    this.data = this.load();
  }

  private load(): PersistedStoreData {
    const defaults = createDefaultStoreData();
    try {
      if (!fs.existsSync(this.filePath)) return defaults;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStoreData>;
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

  save(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const payload = JSON.stringify(this.data);
      fsp
        .mkdir(path.dirname(this.filePath), { recursive: true })
        .then(() => fsp.writeFile(this.filePath, payload, 'utf8'))
        .catch(() => {});
    }, 250);
    if (typeof this.saveTimer.unref === 'function') this.saveTimer.unref();
  }

  saveSync(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data), 'utf8');
    } catch {
      // Ignore disk write failure on read-only paths
    }
  }
}
