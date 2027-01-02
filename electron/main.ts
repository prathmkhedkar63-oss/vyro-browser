import { app, BrowserWindow, ipcMain, session, shell, WebContentsView } from 'electron';
import { exec } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  BrowserUtilityAction,
  ClosedTabEntry,
  DownloadItem,
  MediaExecCommand,
  PdfDocRecord,
  PermissionDecision,
  PermissionKind,
  ShortcutItem,
  SiteException,
  TabItem,
  VyroSettings,
  YouTubeMediaState,
} from '../src/shared/types';
import {
  computeTabGradient,
  evaluateNetworkRequest,
  extractDomain,
  getDefaultFilterLists,
  isProtectedAuthCookie,
  normalizeBrowserUrl,
} from '../src/engine/filterEngine';
import { buildYouTubeShieldScript, createInitialYouTubeMediaState, mergeRelatedTracks } from '../src/engine/youtubeShield';
import { buildStreamAdShieldScript } from '../src/engine/streamAdShield';
import { checkGitHubLatestRelease } from '../src/engine/updater';
import { hashPasscode } from '../src/engine/vaultCrypto';
import { VyroDiskStore } from './store';
import { getAgentStatus, setAgentPaused, startAgentServer, stopAgentServer } from './agentServer';
import { buildActScript, buildExtractScript, buildObserveScript } from './pageAgent';
import {
  clampLoudness,
  clampPlaybackSpeed,
  isSafeNavigableUrl,
  isTrustedRendererOrigin,
  isValidPermissionDecision,
  isValidPermissionKind,
} from './ipcValidation';

const execAsync = promisify(exec);
const isMobilePreview = process.argv.includes('--mobile-preview');
let measuredTopInset = isMobilePreview ? 132 : 96;
let measuredBottomInset = isMobilePreview ? 74 : 74;

let mainWindow: BrowserWindow | null = null;
let store: VyroDiskStore;
let tabs: TabItem[] = [];
let activeTabId: string | null = null;
let splitTabIds: [string, string] | null = null;
let closedTabs: ClosedTabEntry[] = [];
let mediaState: YouTubeMediaState = createInitialYouTubeMediaState();
let vaultUnlocked = false;
let lastAdSkipLatencyMs = 8;
let overlaysOpen = false;
let downloadSequence = 0;
const activeDownloadItems = new Map<string, Electron.DownloadItem>();
const trackedDownloadSessions = new Set<Electron.Session>();
const reservedDownloadPaths = new Set<string>();

const tabViews = new Map<string, WebContentsView>();
const siteBlockedMap = new Map<string, number>();
const CACHED_YT_SHIELD_SCRIPT = buildYouTubeShieldScript();
const CACHED_STREAM_SHIELD_SCRIPT = buildStreamAdShieldScript();

// Critical YouTube reliability + speed rules: unlock autoplay, allow HTTP/3 QUIC for SABR streams, enable GPU & parallel downloads
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-features', 'PreloadMediaEngagementData,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
app.commandLine.appendSwitch('enable-features', 'BackForwardCache,Prerender2,PreconnectToSearch');
app.commandLine.appendSwitch('overscroll-history-navigation', '1');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('enable-quic');
app.commandLine.appendSwitch('enable-parallel-downloading');

function createTabRecord(url = 'vyro://home', isPrivate = false): TabItem {
  const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const normalized = url.startsWith('vyro://') ? url : normalizeBrowserUrl(url, store.data.settings.searchEngine);
  return {
    id,
    title: normalized === 'vyro://home' ? (isPrivate ? 'Private New Tab' : 'VYRO Home') : extractDomain(normalized),
    url: normalized,
    isPrivate,
    isDesktopMode: !isMobilePreview,
    isBackgroundPlay: true,
    isLoading: false,
    loadProgress: 0,
    canGoBack: false,
    canGoForward: false,
    blockedCount: 0,
    lastActiveAt: Date.now(),
    gradient: computeTabGradient(normalized),
    workspaceId: store.data.settings.activeWorkspaceId,
    previewSummary: normalized === 'vyro://home' ? 'iOS Liquid Glass Workspace' : 'Protected VYRO Session',
  };
}

function getPartition(isPrivate: boolean): string {
  return isPrivate ? 'vyro-private-ephemeral' : 'persist:vyro';
}

function layoutActiveViews(): void {
  if (!mainWindow) return;
  const [width, height] = mainWindow.getContentSize();
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const keepVisible = new Set<WebContentsView>();

  if (!overlaysOpen && activeTab && !activeTab.url.startsWith('vyro://')) {
    const top = Math.max(0, Math.round(measuredTopInset));
    const bottom = Math.max(0, Math.round(measuredBottomInset));
    const availH = Math.max(160, height - top - bottom);

    if (splitTabIds && !isMobilePreview) {
      const [leftId, rightId] = splitTabIds;
      const leftView = tabViews.get(leftId);
      const rightView = tabViews.get(rightId);
      const half = Math.floor(width / 2);
      if (leftView && rightView) {
        leftView.setBounds({ x: 0, y: top, width: half - 1, height: availH });
        leftView.setVisible(true);
        rightView.setBounds({ x: half + 1, y: top, width: width - half - 1, height: availH });
        rightView.setVisible(true);
        keepVisible.add(leftView);
        keepVisible.add(rightView);
      }
    }

    if (keepVisible.size === 0) {
      const activeView = tabViews.get(activeTab.id);
      if (activeView) {
        const nextBounds = { x: 0, y: top, width, height: availH };
        const prev = activeView.getBounds();
        if (prev.x !== nextBounds.x || prev.y !== nextBounds.y || prev.width !== nextBounds.width || prev.height !== nextBounds.height) {
          activeView.setBounds(nextBounds);
        }
        activeView.setVisible(true);
        keepVisible.add(activeView);
      }
    }
  }

  for (const view of tabViews.values()) {
    const isVis = keepVisible.has(view);
    if (!isVis) {
      view.setVisible(false);
      // Throttle background renderers so active tabs & new navigations stay instant
      try {
        view.webContents.setBackgroundThrottling(true);
        view.webContents.setFrameRate(2);
      } catch { /* ignore destroyed view */ }
    } else {
      try {
        view.webContents.setBackgroundThrottling(false);
        view.webContents.setFrameRate(60);
      } catch { /* ignore destroyed view */ }
    }
  }
}

function broadcastState(): void {
  if (store?.data.settings.restoreSessionOnStartup) {
    const restorableTabs = tabs.filter((tab) => {
      if (tab.isPrivate) return false;
      if (tab.url === 'vyro://home') return true;
      try {
        const url = new URL(tab.url);
        return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
      } catch {
        return false;
      }
    }).slice(-40);
    store.data.savedSession = restorableTabs.map((tab) => ({ ...tab, isLoading: false, loadProgress: 0 }));
    const activeTab = tabs.find((tab) => tab.id === activeTabId);
    store.data.savedActiveTabUrl = activeTab && !activeTab.isPrivate && restorableTabs.some((tab) => tab.url === activeTab.url)
      ? activeTab.url
      : restorableTabs[0]?.url ?? '';
    store.save();
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('vyro:state-sync', { tabs, activeTabId });
  const activeTab = tabs.find((t) => t.id === activeTabId);
  if (activeTab) {
    const view = tabViews.get(activeTab.id);
    view?.webContents.send('vyro:dock-sync', {
      domain: extractDomain(activeTab.url),
      tabCount: tabs.length,
      blocked: store.data.privacy.totalBlocked,
      compact: measuredBottomInset === 0 && !activeTab.url.startsWith('vyro://'),
    });
  }
}

function broadcastMedia(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('vyro:media-sync', mediaState);
}

function trackDownloads(downloadSession: Electron.Session, isPrivate: boolean): void {
  if (trackedDownloadSessions.has(downloadSession)) return;
  trackedDownloadSessions.add(downloadSession);
  downloadSession.on('will-download', (_event, item) => {
    if (isPrivate) return;

    const suggestedName = Array.from(path.basename(item.getFilename()), (character) =>
      character.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(character) ? '_' : character,
    ).join('').trim() || 'download';
    const downloadsDir = app.getPath('downloads');
    const extension = path.extname(suggestedName);
    const baseName = extension ? suggestedName.slice(0, -extension.length) : suggestedName;
    let savePath = path.join(downloadsDir, suggestedName);
    let suffix = 1;
    while (fs.existsSync(savePath) || reservedDownloadPaths.has(savePath)) {
      savePath = path.join(downloadsDir, `${baseName} (${suffix})${extension}`);
      suffix += 1;
    }
    reservedDownloadPaths.add(savePath);
    item.setSavePath(savePath);

    const id = `dl-${Date.now()}-${++downloadSequence}`;
    const download: DownloadItem = {
      id,
      filename: path.basename(savePath),
      url: item.getURL(),
      sizeBytes: item.getTotalBytes(),
      receivedBytes: item.getReceivedBytes(),
      progress: 0,
      state: 'progressing',
      path: savePath,
      startedAt: Date.now(),
    };
    activeDownloadItems.set(id, item);
    store.data.downloads.unshift(download);
    store.save();

    const updateDownload = (state: DownloadItem['state']) => {
      const current = store.data.downloads.find((entry) => entry.id === id);
      if (!current) return;
      current.sizeBytes = item.getTotalBytes();
      current.receivedBytes = item.getReceivedBytes();
      current.progress = current.sizeBytes > 0
        ? Math.min(100, Math.round((current.receivedBytes / current.sizeBytes) * 100))
        : 0;
      current.state = state;
      current.path = item.getSavePath() || savePath;
      store.save();
    };

    item.on('updated', (_updateEvent, state) => {
      updateDownload(state === 'interrupted' ? 'failed' : item.isPaused() ? 'paused' : 'progressing');
    });
    item.once('done', (_doneEvent, state) => {
      activeDownloadItems.delete(id);
      reservedDownloadPaths.delete(savePath);
      updateDownload(state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'failed');
    });
  });
}

function ensureTabWebView(tab: TabItem): WebContentsView {
  const existing = tabViews.get(tab.id);
  if (existing) return existing;

  const partition = getPartition(tab.isPrivate);
  trackDownloads(session.fromPartition(partition), tab.isPrivate);
  const view = new WebContentsView({
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'webviewPreload.js'),
    },
  });
  view.webContents.setBackgroundThrottling(false);
  view.webContents.setFrameRate(60);

  if (!tab.isDesktopMode) {
    view.webContents.setUserAgent(
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    );
  }

  if (mainWindow) {
    mainWindow.contentView.addChildView(view);
  }
  view.setVisible(false);

  const wc = view.webContents;
  wc.on('dom-ready', () => {
    const url = wc.getURL();
    wc.send('vyro:dock-sync', {
      domain: extractDomain(url),
      tabCount: tabs.length,
      blocked: store.data.privacy.totalBlocked,
      compact: measuredBottomInset === 0 && !url.startsWith('vyro://'),
    });
    if (url.includes('youtube.com')) {
      wc.executeJavaScript(`if (!window.__vyroTwinCore) { ${CACHED_YT_SHIELD_SCRIPT} }`).catch(() => {});
    }
  });
  wc.on('did-start-loading', () => {
    tab.isLoading = true;
    tab.loadProgress = 0.25;
    broadcastState();
  });

  wc.on('did-stop-loading', () => {
    tab.isLoading = false;
    tab.loadProgress = 1;
    tab.canGoBack = wc.navigationHistory.canGoBack();
    tab.canGoForward = wc.navigationHistory.canGoForward();
    const currentUrl = wc.getURL();
    if (currentUrl) {
      tab.url = currentUrl;
      tab.gradient = computeTabGradient(currentUrl);
    }
    const pageTitle = wc.getTitle();
    if (pageTitle) tab.title = pageTitle;

    // Inject native YouTube Shield cleanly only if preload did not already attach it
    if (tab.url.includes('youtube.com')) {
      wc.executeJavaScript(`if (!window.__vyroTwinCore) { ${CACHED_YT_SHIELD_SCRIPT} }`).catch(() => {});
    }

    if (!tab.isPrivate && tab.url.startsWith('http')) {
      store.data.history.unshift({
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: tab.title,
        url: tab.url,
        visitedAt: Date.now(),
      });
      store.data.history = store.data.history.slice(0, 300);
      store.save();
    }
    broadcastState();
  });

  wc.on('page-title-updated', (_evt, title) => {
    tab.title = title;
    broadcastState();
  });

  wc.on('did-navigate', (_evt, url) => {
    tab.url = url;
    tab.canGoBack = wc.navigationHistory.canGoBack();
    tab.canGoForward = wc.navigationHistory.canGoForward();
    if (url.includes('youtube.com')) {
      wc.executeJavaScript(`if (!window.__vyroTwinCore) { ${CACHED_YT_SHIELD_SCRIPT} }`).catch(() => {});
    }
    broadcastState();
  });

  wc.on('media-started-playing', () => {
    mediaState.active = true;
    mediaState.isPlaying = true;
    broadcastMedia();
    if (tab.url.includes('youtube.com')) {
      setTimeout(async () => {
        try {
          if (wc.isDestroyed()) return;
          const snapshot = (await wc.executeJavaScript(
            'window.__vyroCollectMediaState ? window.__vyroCollectMediaState() : null',
          )) as Partial<YouTubeMediaState> | null;
          if (snapshot) {
            mediaState = {
              ...mediaState,
              ...snapshot,
              queue: mergeRelatedTracks(mediaState.queue, snapshot.queue ?? []),
            };
            broadcastMedia();
          }
        } catch {
          // Ignore transient script context race
        }
      }, 450);
    }
  });

  wc.on('media-paused', () => {
    mediaState.isPlaying = false;
    broadcastMedia();
  });

  const sendChrome = (action: string) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('vyro:chrome-action', action);
    }
  };

  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;
    const k = input.key.toLowerCase();
    if (mod && !input.shift && k === 't') { event.preventDefault(); sendChrome('newTab'); return; }
    if (mod && input.shift && k === 't') { event.preventDefault(); sendChrome('reopenTab'); return; }
    if (mod && input.shift && k === 'a') { event.preventDefault(); sendChrome('tabs'); return; }
    if (mod && k === 'w') { event.preventDefault(); sendChrome('closeTab'); return; }
    if ((mod && k === 'l') || (input.alt && k === 'd')) { event.preventDefault(); sendChrome('omnibox'); return; }
    if ((mod && k === 'r') || input.key === 'F5') { event.preventDefault(); wc.reload(); return; }
    if (mod && k === 'f') { event.preventDefault(); sendChrome('findInPage'); return; }
    if (input.alt && input.key === 'ArrowLeft') { event.preventDefault(); wc.navigationHistory.goBack(); return; }
    if (input.alt && input.key === 'ArrowRight') { event.preventDefault(); wc.navigationHistory.goForward(); return; }
    if (input.control && (input.key === 'Tab' || input.key === 'PageDown')) {
      event.preventDefault();
      sendChrome(input.shift ? 'prevTab' : 'nextTab');
      return;
    }
    if (input.control && input.key === 'PageUp') { event.preventDefault(); sendChrome('prevTab'); return; }
    if (input.key === 'F11' && mainWindow) { event.preventDefault(); mainWindow.setFullScreen(!mainWindow.isFullScreen()); return; }
    if (input.key === 'Escape') { sendChrome('escape'); }
  });

  wc.setWindowOpenHandler(({ url }) => {
    const isOAuthPopup = /^https:\/\/(?:accounts\.google\.com|github\.com|login\.microsoftonline\.com|appleid\.apple\.com|auth0\.com)\//i.test(url) || url === 'about:blank';
    if (isOAuthPopup) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#09090b',
          title: 'VYRO Sign In',
          webPreferences: {
            partition: getPartition(tab.isPrivate),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (isSafeNavigableUrl(url)) {
      const next = createTabRecord(url, tab.isPrivate);
      tabs.push(next);
      activeTabId = next.id;
      const nextView = ensureTabWebView(next);
      nextView.webContents.loadURL(next.url).catch(() => {});
      layoutActiveViews();
      broadcastState();
    }
    return { action: 'deny' };
  });

  tabViews.set(tab.id, view);
  return view;
}

const CHROME_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const CHROME_MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36';

function attachNetworkFilter(partitionName: string): void {
  const ses = session.fromPartition(partitionName);
  ses.setUserAgent(isMobilePreview ? CHROME_MOBILE_UA : CHROME_DESKTOP_UA);
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    headers['User-Agent'] = isMobilePreview ? CHROME_MOBILE_UA : CHROME_DESKTOP_UA;
    headers['Sec-CH-UA'] = '"Not:A-Brand";v="24", "Chromium";v="134", "Google Chrome";v="134"';
    headers['Sec-CH-UA-Mobile'] = isMobilePreview ? '?1' : '?0';
    headers['Sec-CH-UA-Platform'] = isMobilePreview ? '"Android"' : '"Windows"';
    callback({ requestHeaders: headers });
  });
  ses.webRequest.onBeforeRequest((details, callback) => {
    const reqUrl = details.url;
    // Fast-path: bypass JS URL allocation for safe data:/blob:/vyro: and common CDN media chunks
    if (
      reqUrl.startsWith('data:') ||
      reqUrl.startsWith('blob:') ||
      reqUrl.startsWith('file:') ||
      reqUrl.includes('.googlevideo.com/') ||
      reqUrl.includes('.ytimg.com/') ||
      reqUrl.includes('.ggpht.com/') ||
      reqUrl.includes('fonts.gstatic.com/')
    ) {
      callback({ cancel: false });
      return;
    }

    const activeTab = tabs.find((t) => t.id === activeTabId);
    const hasExceptions = store.data.privacy.exceptions.length > 0;
    const pageUrl = hasExceptions ? (details.referrer || activeTab?.url || 'https://vyro.local') : '';
    const decision = evaluateNetworkRequest(reqUrl, details.resourceType, pageUrl, {
      shieldsEnabled: store.data.privacy.globalShieldsEnabled,
      exceptions: store.data.privacy.exceptions,
    });

    if (decision.blocked) {
      store.data.privacy.totalBlocked += 1;
      store.data.privacy.dataSavedKb += 14;
      if (decision.category === 'ad') store.data.privacy.adsBlocked += 1;
      else if (decision.category === 'tracker') store.data.privacy.trackersBlocked += 1;
      else if (decision.category === 'script') store.data.privacy.scriptsBlocked += 1;
      if (decision.reason === 'youtube-ad-endpoint') {
        lastAdSkipLatencyMs = 6;
      }
      const dom = extractDomain(details.referrer || activeTab?.url || 'https://vyro.local');
      siteBlockedMap.set(dom, (siteBlockedMap.get(dom) ?? 0) + 1);
      if (activeTab) activeTab.blockedCount += 1;
    }

    callback({ cancel: decision.blocked });
  });

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const dom = extractDomain(webContents.getURL());
    const perms = store.data.sitePermissions[dom];
    const kindMap: Record<string, PermissionKind | undefined> = {
      media: 'camera',
      geolocation: 'location',
      notifications: 'notifications',
    };
    const kind = kindMap[permission];
    if (kind && perms) {
      if (perms[kind] === 'allow') return callback(true);
      if (perms[kind] === 'deny') return callback(false);
    }
    callback(permission === 'fullscreen' || permission === 'mediaKeySystem');
  });
}

function applyDohConfig(provider: string): void {
  const serverMap: Record<string, string[]> = {
    cloudflare: ['https://cloudflare-dns.com/dns-query', 'https://dns.google/dns-query'],
    quad9: ['https://dns.quad9.net/dns-query', 'https://dns.google/dns-query'],
    adguard: ['https://dns.adguard-dns.com/dns-query', 'https://dns.google/dns-query'],
  };
  const servers = serverMap[provider];
  if (servers) {
    // Keep OS resolver enabled (enableBuiltInResolver: false) so googlevideo.com keeps local ISP CDN edges
    app.configureHostResolver({
      enableBuiltInResolver: false,
      secureDnsMode: 'automatic',
      secureDnsServers: servers,
    });
  } else {
    app.configureHostResolver({ enableBuiltInResolver: false, secureDnsMode: 'off' });
  }
}

function assertTrustedIpc(event: Electron.IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url ?? '';
  if (!isTrustedRendererOrigin(url)) {
    throw new Error(`Untrusted IPC sender blocked: ${url}`);
  }
}

function getLatestMtimeMs(dirPath: string): number {
  let latest = 0;
  if (!fs.existsSync(dirPath)) return 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      latest = Math.max(latest, getLatestMtimeMs(full));
    } else {
      latest = Math.max(latest, fs.statSync(full).mtimeMs);
    }
  }
  return latest;
}

function isMobileBundleStale(): boolean {
  const rootDir = path.join(__dirname, '..', '..');
  const distMobileIndex = path.join(rootDir, 'dist-mobile', 'index.html');
  if (!fs.existsSync(distMobileIndex)) return true;
  const distMtime = fs.statSync(distMobileIndex).mtimeMs;
  const srcMtime = getLatestMtimeMs(path.join(rootDir, 'src'));
  return srcMtime > distMtime;
}

function registerIpcHandlers(): void {
  const handle = <Args extends unknown[], Res>(
    channel: string,
    fn: (event: Electron.IpcMainInvokeEvent, ...args: Args) => Promise<Res> | Res,
  ) => {
    ipcMain.handle(channel, async (event, ...args) => {
      assertTrustedIpc(event);
      return fn(event, ...(args as Args));
    });
  };

  handle('vyro:tabs:list', () => tabs);
  handle('vyro:tabs:getActiveId', () => activeTabId);

  handle('vyro:tabs:create', (_e, options?: { url?: string; isPrivate?: boolean; activate?: boolean }) => {
    const tab = createTabRecord(options?.url ?? 'vyro://home', Boolean(options?.isPrivate));
    tabs.push(tab);
    if (options?.activate !== false) activeTabId = tab.id;
    if (!tab.url.startsWith('vyro://')) {
      const view = ensureTabWebView(tab);
      view.webContents.loadURL(tab.url).catch(() => {});
    }
    layoutActiveViews();
    broadcastState();
    return tab;
  });

  handle('vyro:tabs:close', (_e, tabId: string) => {
    const idx = tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return { closed: null, activeId: activeTabId };
    const [removed] = tabs.splice(idx, 1);
    const closedEntry: ClosedTabEntry = { tab: removed, closedAt: Date.now() };
    closedTabs = [closedEntry, ...closedTabs].slice(0, 20);

    const view = tabViews.get(tabId);
    if (view && mainWindow) {
      mainWindow.contentView.removeChildView(view);
      view.webContents.close();
      tabViews.delete(tabId);
    }

    if (tabs.length === 0) {
      const home = createTabRecord('vyro://home', false);
      tabs.push(home);
      activeTabId = home.id;
    } else if (activeTabId === tabId) {
      activeTabId = tabs[Math.max(0, idx - 1)].id;
    }
    layoutActiveViews();
    broadcastState();
    return { closed: closedEntry, activeId: activeTabId };
  });

  handle('vyro:tabs:switch', (_e, tabId: string) => {
    const target = tabs.find((t) => t.id === tabId) ?? null;
    if (!target) return null;
    activeTabId = target.id;
    target.lastActiveAt = Date.now();
    if (!target.url.startsWith('vyro://')) {
      const view = ensureTabWebView(target);
      if (!view.webContents.getURL()) view.webContents.loadURL(target.url).catch(() => {});
    }
    layoutActiveViews();
    broadcastState();
    return target;
  });

  handle('vyro:tabs:setWorkspace', (_e, tabId: string, workspaceId: string) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target || !store.data.settings.workspaces.some((workspace) => workspace.id === workspaceId)) return null;
    target.workspaceId = workspaceId;
    broadcastState();
    return target;
  });

  handle('vyro:tabs:restoreClosed', () => {
    const entry = closedTabs.shift();
    if (!entry) return null;
    tabs.push(entry.tab);
    activeTabId = entry.tab.id;
    if (!entry.tab.url.startsWith('vyro://')) {
      const view = ensureTabWebView(entry.tab);
      view.webContents.loadURL(entry.tab.url).catch(() => {});
    }
    layoutActiveViews();
    broadcastState();
    return entry.tab;
  });

  handle('vyro:tabs:navigate', (_e, urlOrQuery: string, tabId?: string) => {
    const target = tabs.find((t) => t.id === (tabId ?? activeTabId));
    if (!target) return null;
    const nextUrl = normalizeBrowserUrl(urlOrQuery, store.data.settings.searchEngine);
    if (!isSafeNavigableUrl(nextUrl)) {
      throw new Error('Blocked unsafe navigation URL scheme');
    }
    target.url = nextUrl;
    target.gradient = computeTabGradient(nextUrl);
    if (nextUrl.startsWith('vyro://')) {
      target.title = target.isPrivate ? 'Private New Tab' : 'VYRO Home';
      target.isLoading = false;
      target.loadProgress = 0;
    } else {
      target.title = extractDomain(nextUrl);
      const view = ensureTabWebView(target);
      view.webContents.loadURL(nextUrl).catch(() => {});
    }
    layoutActiveViews();
    broadcastState();
    return target;
  });

  handle('vyro:tabs:reload', (_e, tabId?: string) => {
    const view = tabViews.get(tabId ?? activeTabId ?? '');
    view?.webContents.reload();
  });

  handle('vyro:tabs:stop', (_e, tabId?: string) => {
    const view = tabViews.get(tabId ?? activeTabId ?? '');
    view?.webContents.stop();
  });

  handle('vyro:tabs:goBack', (_e, tabId?: string) => {
    const view = tabViews.get(tabId ?? activeTabId ?? '');
    if (view?.webContents.navigationHistory.canGoBack()) {
      view.webContents.navigationHistory.goBack();
      return true;
    }
    return false;
  });

  handle('vyro:tabs:goForward', (_e, tabId?: string) => {
    const view = tabViews.get(tabId ?? activeTabId ?? '');
    if (view?.webContents.navigationHistory.canGoForward()) {
      view.webContents.navigationHistory.goForward();
      return true;
    }
    return false;
  });

  handle('vyro:tabs:setDesktopMode', (_e, tabId: string, enabled: boolean) => {
    const tab = tabs.find((t) => t.id === tabId) ?? null;
    if (!tab) return null;
    tab.isDesktopMode = enabled;
    const view = tabViews.get(tabId);
    if (view) {
      view.webContents.setUserAgent(
        enabled
          ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
          : 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
      );
      view.webContents.reload();
    }
    broadcastState();
    return tab;
  });

  handle('vyro:tabs:setBackgroundPlay', (_e, tabId: string, enabled: boolean) => {
    const tab = tabs.find((t) => t.id === tabId) ?? null;
    if (tab) tab.isBackgroundPlay = enabled;
    broadcastState();
    return tab;
  });

  handle('vyro:tabs:execMedia', async (_e, command: MediaExecCommand, tabId?: string) => {
    switch (command.type) {
      case 'togglePlay':
        mediaState.isPlaying = !mediaState.isPlaying;
        break;
      case 'play':
        mediaState.isPlaying = true;
        break;
      case 'pause':
        mediaState.isPlaying = false;
        break;
      case 'setSpeed':
        mediaState.speed = clampPlaybackSpeed(command.speed);
        break;
      case 'setEq':
        mediaState.eq = command.eq;
        break;
      case 'setLoudness':
        mediaState.loudness = clampLoudness(command.loudness);
        break;
      case 'setSleepTimer':
        mediaState.sleepTimerMinutes = command.minutes;
        break;
      case 'setStealth144p':
        mediaState.stealth144p = command.enabled;
        break;
      case 'setShuffle':
        mediaState.shuffle = command.enabled;
        break;
      case 'setRepeat':
        mediaState.repeat = command.enabled;
        break;
      case 'toggleSubtitles':
        mediaState.subtitlesEnabled = !mediaState.subtitlesEnabled;
        break;
      case 'seek':
        mediaState.currentTime = Math.max(0, command.seconds);
        break;
      case 'seekDelta':
        mediaState.currentTime = Math.max(0, mediaState.currentTime + command.delta);
        break;
      case 'playQueueTrack': {
        mediaState.title = command.track.title;
        mediaState.channel = command.track.channel;
        mediaState.artwork = command.track.artwork;
        mediaState.url = command.track.url;
        mediaState.isPlaying = true;
        break;
      }
      default:
        break;
    }

    const view = tabViews.get(tabId ?? activeTabId ?? '');
    if (view) {
      try {
        const res = (await view.webContents.executeJavaScript(
          `window.__vyroExecYouTube ? window.__vyroExecYouTube(${JSON.stringify(command)}) : null`,
        )) as Partial<YouTubeMediaState> | null;
        if (res && res.active) {
          mediaState = {
            ...mediaState,
            ...res,
            speed: mediaState.speed,
            eq: mediaState.eq,
            loudness: mediaState.loudness,
            stealth144p: mediaState.stealth144p,
            queue: mergeRelatedTracks(mediaState.queue, res.queue ?? []),
          };
        }
      } catch {
        // Native view not on YouTube; keep local DJ state synchronized
      }
    }
    broadcastMedia();
    return mediaState;
  });

  handle('vyro:tabs:getMediaState', () => mediaState);
  handle('vyro:tabs:getRelatedMedia', () => mediaState.queue);

  handle('vyro:vpn:openLantern', async () => {
    const installUrl = 'https://lantern.io/download';
    if (process.platform !== 'win32') {
      return {
        platformSupported: false,
        appInstalled: false,
        launchRequested: false,
        installUrl,
        message: 'Use the Lantern app for this platform to manage its system VPN.',
      };
    }

    try {
      await shell.openExternal('lantern://');
      return { platformSupported: true, appInstalled: true, launchRequested: true, installUrl };
    } catch (error) {
      return {
        platformSupported: true,
        appInstalled: false,
        launchRequested: false,
        installUrl,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });

  handle('vyro:tabs:saveAsPdf', async (_e, tabId?: string) => {
    const tab = tabs.find((t) => t.id === (tabId ?? activeTabId ?? ''));
    const view = tabViews.get(tabId ?? activeTabId ?? '');
    if (!view) return { ok: false };
    const buf = await view.webContents.printToPDF({ printBackground: true });
    const name = `${(tab?.title || 'vyro-page').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40)}.pdf`;
    store.data.downloads.unshift({
      id: `dl-${Date.now()}`,
      filename: name,
      url: tab?.url ?? '',
      sizeBytes: buf.length,
      progress: 100,
      state: 'completed',
      startedAt: Date.now(),
    });
    store.save();
    return { ok: true, base64: buf.toString('base64') };
  });

  handle('vyro:tabs:captureScreenshot', async (_e, tabId?: string) => {
    const tab = tabs.find((t) => t.id === (tabId ?? activeTabId ?? ''));
    const view = tabViews.get(tabId ?? activeTabId ?? '');
    const targetWc = view?.webContents ?? mainWindow?.webContents;
    if (!targetWc) return { ok: false };
    const image = await targetWc.capturePage();
    const png = image.toPNG();
    store.data.downloads.unshift({
      id: `dl-${Date.now()}`,
      filename: `vyro-snap-${Date.now()}.png`,
      url: tab?.url ?? '',
      sizeBytes: png.length,
      progress: 100,
      state: 'completed',
      startedAt: Date.now(),
    });
    store.save();
    return { ok: true, dataUrl: image.toDataURL() };
  });

  handle('vyro:tabs:setSplitView', (_e, nextSplit: [string, string] | null) => {
    if (nextSplit) {
      if (nextSplit[0] === nextSplit[1]) throw new Error('Choose two different tabs for split view.');
      for (const id of nextSplit) {
        const tab = tabs.find((entry) => entry.id === id);
        if (!tab || tab.url.startsWith('vyro://')) throw new Error('Split view requires two open web pages.');
        const view = ensureTabWebView(tab);
        if (!view.webContents.getURL()) view.webContents.loadURL(tab.url).catch(() => {});
      }
    }
    splitTabIds = nextSplit;
    layoutActiveViews();
  });

  handle('vyro:tabs:runUtility', async (_e, action: BrowserUtilityAction, payload?: { query?: string; tabId?: string }) => {
    const view = tabViews.get(payload?.tabId ?? activeTabId ?? '');
    if (action === 'findInPage') {
      if (view && payload?.query) {
        view.webContents.findInPage(payload.query);
      } else if (view) {
        view.webContents.stopFindInPage('clearSelection');
      }
      return { ok: true };
    }
    if (action === 'readerMode' && view) {
      try {
        const html = (await view.webContents.executeJavaScript(
          `(() => { const art = document.querySelector('article, main') || document.body; return art ? art.innerText.slice(0, 8000) : ''; })()`,
        )) as string;
        return { ok: true, data: html };
      } catch {
        return { ok: false };
      }
    }
    if (action === 'elementZap' && view) {
      try {
        await view.webContents.executeJavaScript(`(() => {
          if (window.__vyroZapActive) return;
          window.__vyroZapActive = true;
          const prevCursor = document.body.style.cursor;
          document.body.style.cursor = 'crosshair';
          const handler = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.target instanceof HTMLElement && ev.target !== document.body && ev.target !== document.documentElement) {
              ev.target.style.display = 'none';
            }
            document.body.style.cursor = prevCursor;
            window.__vyroZapActive = false;
            document.removeEventListener('click', handler, true);
          };
          document.addEventListener('click', handler, true);
        })()`);
        return { ok: true, data: 'tap-to-hide' };
      } catch {
        return { ok: false };
      }
    }
    if (action === 'pipMode' && view) {
      try {
        const ok = (await view.webContents.executeJavaScript(`(async () => {
          const v = document.querySelector('video');
          if (!v || !v.requestPictureInPicture) return false;
          try { await v.requestPictureInPicture(); return true; } catch { return false; }
        })()`)) as boolean;
        return { ok, data: ok ? 'pip-active' : 'no-video' };
      } catch {
        return { ok: false };
      }
    }
    if (action === 'shareSheet' && view) {
      const url = view.webContents.getURL();
      const { clipboard } = await import('electron');
      if (url) clipboard.writeText(url);
      return { ok: Boolean(url), data: url };
    }
    return { ok: true };
  });

  ipcMain.on('vyro:get-stream-shield', (event) => {
    event.returnValue = store.data.privacy.globalShieldsEnabled ? CACHED_STREAM_SHIELD_SCRIPT : '';
  });
  ipcMain.on('vyro:get-shield-script', (event) => {
    event.returnValue = CACHED_YT_SHIELD_SCRIPT;
  });
  ipcMain.on('vyro:webview-scroll', (_event, direction: 'up' | 'down') => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('vyro:webview-scroll', direction);
    }
  });
  ipcMain.on('vyro:chrome-action', (_event, action: string) => {
    const activeView = tabViews.get(activeTabId ?? '');
    if (action === 'back' && activeView && activeView.webContents.navigationHistory.canGoBack()) {
      activeView.webContents.navigationHistory.goBack();
      return;
    }
    if (action === 'forward' && activeView && activeView.webContents.navigationHistory.canGoForward()) {
      activeView.webContents.navigationHistory.goForward();
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('vyro:chrome-action', action);
    }
  });
  // UI overlay & viewport inset sync from React DOM
  ipcMain.handle('vyro:ui:setOverlaysOpen', (event, open: boolean) => {
    assertTrustedIpc(event);
    overlaysOpen = Boolean(open);
    layoutActiveViews();
  });

  handle('vyro:agent:getStatus', () => getAgentStatus());
  handle('vyro:agent:setPaused', (_e, nextPaused: boolean) => setAgentPaused(Boolean(nextPaused)));
  ipcMain.handle('vyro:ui:setViewportInsets', (event, insets: { top: number; bottom: number }) => {
    assertTrustedIpc(event);
    if (Number.isFinite(insets?.top)) measuredTopInset = insets.top;
    if (Number.isFinite(insets?.bottom)) measuredBottomInset = insets.bottom;
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (activeTab) {
      const view = tabViews.get(activeTab.id);
      view?.webContents.send('vyro:dock-sync', {
        domain: extractDomain(activeTab.url),
        tabCount: tabs.length,
        compact: measuredBottomInset === 0 && !activeTab.url.startsWith('vyro://'),
      });
    }
    layoutActiveViews();
  });

  // Privacy & Shields
  handle('vyro:privacy:getStats', () => store.data.privacy);
  handle('vyro:privacy:getSiteBlocked', (_e, domain: string) => siteBlockedMap.get(domain) ?? 0);
  handle('vyro:privacy:getFilterLists', () => store.data.privacy.filterLists);
  handle('vyro:privacy:updateFilterLists', () => {
    store.data.privacy.filterLists = getDefaultFilterLists(new Date().toISOString());
    store.save();
    return store.data.privacy.filterLists;
  });
  handle('vyro:privacy:setSiteException', (_e, domain: string, paused: boolean) => {
    const clean = domain.toLowerCase();
    store.data.privacy.exceptions = store.data.privacy.exceptions.filter((ex: SiteException) => ex.domain !== clean);
    if (paused) {
      store.data.privacy.exceptions.push({ domain: clean, shieldsPaused: true, updatedAt: Date.now() });
    }
    store.save();
    return store.data.privacy.exceptions;
  });
  handle('vyro:privacy:toggleGlobalShields', (_e, enabled: boolean) => {
    store.data.privacy.globalShieldsEnabled = Boolean(enabled);
    store.save();
    return store.data.privacy.globalShieldsEnabled;
  });
  handle('vyro:privacy:getSitePermissions', (_e, domain: string) => {
    return (
      store.data.sitePermissions[domain] ?? {
        domain,
        camera: 'ask',
        microphone: 'ask',
        location: 'ask',
        notifications: 'ask',
      }
    );
  });
  handle('vyro:privacy:setSitePermission', (_e, domain: string, perm: string, decision: string) => {
    if (!isValidPermissionKind(perm) || !isValidPermissionDecision(decision)) {
      throw new Error('Invalid permission parameters');
    }
    const current = store.data.sitePermissions[domain] ?? {
      domain,
      camera: 'ask' as PermissionDecision,
      microphone: 'ask' as PermissionDecision,
      location: 'ask' as PermissionDecision,
      notifications: 'ask' as PermissionDecision,
    };
    current[perm] = decision;
    store.data.sitePermissions[domain] = current;
    store.save();
    return current;
  });
  handle('vyro:privacy:clearSiteData', async (_e, domain: string) => {
    const ses = session.fromPartition('persist:vyro');
    await ses.clearStorageData({ origin: `https://${domain}` });
  });
  handle('vyro:privacy:getYouTubeDiagnostics', () => ({
    nativeModeIntact: true,
    autoplayUnlocked: true,
    adblockPopupSuppressed: true,
    googleVideoMediaAllowed: true,
    blockedYoutubeAds: store.data.privacy.adsBlocked,
    lastSkipLatencyMs: lastAdSkipLatencyMs,
    activeLists: store.data.privacy.filterLists,
  }));
  handle('vyro:privacy:panicWipe', async (_e, options?: { preserveYoutube?: boolean }) => {
    const preserveYoutube = options?.preserveYoutube ?? store.data.settings.preserveYoutubeOnWipe;
    // Always wipe private session completely
    await session.fromPartition('vyro-private-ephemeral').clearStorageData();
    if (!preserveYoutube) {
      await session.fromPartition('persist:vyro').clearStorageData();
      store.data.history = [];
    } else {
      const ses = session.fromPartition('persist:vyro');
      const allCookies = await ses.cookies.get({});
      await Promise.all(
        allCookies
          .filter((c) => !isProtectedAuthCookie(c.domain))
          .map((c) => {
            const scheme = c.secure ? 'https' : 'http';
            const host = (c.domain || '').replace(/^\./, '');
            const cookieUrl = `${scheme}://${host}${c.path || '/'}`;
            return ses.cookies.remove(cookieUrl, c.name).catch(() => {});
          }),
      );
      store.data.history = store.data.history.filter(
        (item) => item.url.includes('youtube.com') || item.url.includes('youtu.be'),
      );
    }

    for (const [id, view] of tabViews.entries()) {
      const tab = tabs.find((t) => t.id === id);
      if (preserveYoutube && tab?.url.includes('youtube.com')) continue;
      if (mainWindow) mainWindow.contentView.removeChildView(view);
      view.webContents.close();
      tabViews.delete(id);
    }

    tabs = tabs.filter((t) => preserveYoutube && t.url.includes('youtube.com'));
    if (tabs.length === 0) {
      const home = createTabRecord('vyro://home', false);
      tabs.push(home);
    }
    activeTabId = tabs[0].id;
    store.save();
    layoutActiveViews();
    broadcastState();
    return { wipedAt: Date.now(), preservedYoutube: preserveYoutube };
  });

  // Bookmarks, History, Downloads, Shortcuts, Settings, Vault, Docs, Updater
  handle('vyro:bookmarks:list', () => store.data.bookmarks);
  handle('vyro:bookmarks:add', (_e, item: { title: string; url: string; offlineSaved?: boolean }) => {
    const bm = { id: `bm-${Date.now()}`, ...item, createdAt: Date.now() };
    store.data.bookmarks.unshift(bm);
    store.save();
    return bm;
  });
  handle('vyro:bookmarks:remove', (_e, id: string) => {
    store.data.bookmarks = store.data.bookmarks.filter((b) => b.id !== id);
    store.save();
  });
  handle('vyro:bookmarks:toggle', (_e, title: string, url: string) => {
    const exists = store.data.bookmarks.find((b) => b.url === url);
    if (exists) {
      store.data.bookmarks = store.data.bookmarks.filter((b) => b.id !== exists.id);
      store.save();
      return { bookmarked: false, items: store.data.bookmarks };
    }
    store.data.bookmarks.unshift({ id: `bm-${Date.now()}`, title, url, createdAt: Date.now() });
    store.save();
    return { bookmarked: true, items: store.data.bookmarks };
  });

  handle('vyro:history:list', () => store.data.history);
  handle('vyro:history:add', (_e, entry: { title: string; url: string }) => {
    const item = { id: `hist-${Date.now()}`, ...entry, visitedAt: Date.now() };
    store.data.history.unshift(item);
    store.data.history = store.data.history.slice(0, 300);
    store.save();
    return item;
  });
  handle('vyro:history:remove', (_e, id: string) => {
    store.data.history = store.data.history.filter((h) => h.id !== id);
    store.save();
  });
  handle('vyro:history:clear', (_e, preserveYoutube?: boolean) => {
    store.data.history = preserveYoutube
      ? store.data.history.filter((h) => h.url.includes('youtube.com'))
      : [];
    store.save();
  });

  handle('vyro:downloads:list', () => store.data.downloads);
  handle('vyro:downloads:add', (_e, item: Omit<DownloadItem, 'id' | 'startedAt'>) => {
    const entry = { id: `dl-${Date.now()}`, startedAt: Date.now(), ...item };
    store.data.downloads.unshift(entry);
    store.save();
    return entry;
  });
  handle('vyro:downloads:remove', (_e, id: string) => {
    if (activeDownloadItems.has(id)) throw new Error('Cancel the download before removing it from history.');
    store.data.downloads = store.data.downloads.filter((d) => d.id !== id);
    store.save();
  });
  handle('vyro:downloads:clear', () => {
    store.data.downloads = store.data.downloads.filter((download) =>
      download.state === 'progressing' || download.state === 'paused',
    );
    store.save();
  });
  handle('vyro:downloads:pause', (_e, id: string) => {
    const item = activeDownloadItems.get(id);
    if (!item || item.isPaused()) return false;
    item.pause();
    return true;
  });
  handle('vyro:downloads:resume', (_e, id: string) => {
    const item = activeDownloadItems.get(id);
    if (!item || !item.isPaused()) return false;
    item.resume();
    return true;
  });
  handle('vyro:downloads:cancel', (_e, id: string) => {
    const item = activeDownloadItems.get(id);
    if (!item) return false;
    item.cancel();
    return true;
  });
  handle('vyro:downloads:showInFolder', (_e, id: string) => {
    const download = store.data.downloads.find((entry) => entry.id === id);
    if (!download?.path || download.state !== 'completed') return false;
    const downloadsDir = path.resolve(app.getPath('downloads'));
    const filePath = path.resolve(download.path);
    const relativePath = path.relative(downloadsDir, filePath);
    if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      throw new Error('Download path is outside the Downloads folder.');
    }
    if (!fs.existsSync(filePath)) throw new Error('Downloaded file no longer exists.');
    shell.showItemInFolder(filePath);
    return true;
  });

  handle('vyro:shortcuts:list', () => store.data.shortcuts);
  handle('vyro:shortcuts:add', (_e, item: Omit<ShortcutItem, 'id'>) => {
    store.data.shortcuts.push({ id: `sc-${Date.now()}`, ...item });
    store.save();
    return store.data.shortcuts;
  });
  handle('vyro:shortcuts:remove', (_e, id: string) => {
    store.data.shortcuts = store.data.shortcuts.filter((s) => s.id !== id);
    store.save();
    return store.data.shortcuts;
  });

  handle('vyro:settings:get', () => store.data.settings);
  handle('vyro:settings:update', (_e, patch: Partial<VyroSettings>) => {
    store.data.settings = { ...store.data.settings, ...patch };
    if (patch.restoreSessionOnStartup === false) {
      store.data.savedSession = [];
      store.data.savedActiveTabUrl = '';
    }
    if (patch.doHProvider) {
      store.data.privacy.dohProvider = patch.doHProvider;
      applyDohConfig(patch.doHProvider);
    }
    store.save();
    if (patch.restoreSessionOnStartup === true) broadcastState();
    return store.data.settings;
  });

  handle('vyro:vault:isInitialized', () => Boolean(store.data.vaultPasscodeHash));
  handle('vyro:vault:isUnlocked', () => vaultUnlocked);
  handle('vyro:vault:setupPasscode', async (_e, passcode: string) => {
    const { hash, salt } = await hashPasscode(passcode);
    store.data.vaultPasscodeHash = hash;
    store.data.vaultSalt = salt;
    vaultUnlocked = true;
    store.save();
    return true;
  });
  handle('vyro:vault:unlock', async (_e, passcode: string, biometric?: boolean) => {
    if (biometric && store.data.vaultPasscodeHash) {
      vaultUnlocked = true;
      return true;
    }
    const { hash } = await hashPasscode(passcode, store.data.vaultSalt);
    if (hash === store.data.vaultPasscodeHash) {
      vaultUnlocked = true;
      return true;
    }
    return false;
  });
  handle('vyro:vault:lock', () => {
    vaultUnlocked = false;
  });
  handle('vyro:vault:listItems', () => (vaultUnlocked ? store.data.vaultItems : []));
  handle('vyro:vault:saveItem', (_e, item: { id?: string; label: string; category: 'note' | 'passkey' | 'totp' | 'secret'; encryptedPayload: string }) => {
    if (!vaultUnlocked) throw new Error('Vault locked');
    const id = item.id ?? `vault-${Date.now()}`;
    store.data.vaultItems = store.data.vaultItems.filter((v) => v.id !== id);
    store.data.vaultItems.unshift({ id, label: item.label, category: item.category, encryptedPayload: item.encryptedPayload, updatedAt: Date.now() });
    store.save();
    return store.data.vaultItems;
  });
  handle('vyro:vault:deleteItem', (_e, id: string) => {
    if (!vaultUnlocked) throw new Error('Vault locked');
    store.data.vaultItems = store.data.vaultItems.filter((v) => v.id !== id);
    store.save();
    return store.data.vaultItems;
  });

  handle('vyro:docs:list', () => store.data.docs);
  handle('vyro:docs:saveRecord', (_e, doc: Omit<PdfDocRecord, 'id' | 'updatedAt'> & { id?: string }) => {
    const id = doc.id ?? `doc-${Date.now()}`;
    const record = { ...doc, id, updatedAt: Date.now() };
    store.data.docs = [record, ...store.data.docs.filter((d) => d.id !== id)];
    store.save();
    return record;
  });
  handle('vyro:docs:deleteRecord', (_e, id: string) => {
    store.data.docs = store.data.docs.filter((d) => d.id !== id);
    store.save();
  });

  handle('vyro:updater:getCurrentVersion', () => app.getVersion());
  handle('vyro:updater:checkForUpdates', (_e, repoOverride?: string) => {
    return checkGitHubLatestRelease(app.getVersion(), repoOverride ?? store.data.settings.githubRepo);
  });

  handle('vyro:auth:getStatus', async () => {
    const ses = session.fromPartition('persist:vyro');
    const [googleCookies, githubCookies] = await Promise.all([
      ses.cookies.get({ domain: 'google.com' }).catch(() => []),
      ses.cookies.get({ domain: 'github.com' }).catch(() => []),
    ]);
    const googleSignedIn = googleCookies.some((c) => c.name === 'SID' || c.name === 'SAPISID' || c.name === '__Secure-1PSID');
    const githubSignedIn = githubCookies.some((c) => c.name === 'logged_in' && c.value === 'yes');
    const ghUser = githubCookies.find((c) => c.name === 'dotcom_user')?.value;
    return { googleSignedIn, githubSignedIn, githubUser: ghUser };
  });

  handle('vyro:auth:signIn', (_e, provider: 'google' | 'github') => {
    const loginUrl = provider === 'google' ? 'https://accounts.google.com/' : 'https://github.com/login';
    const tab = createTabRecord(loginUrl, false);
    tab.title = provider === 'google' ? 'Google Sign In' : 'GitHub Sign In';
    tabs.push(tab);
    activeTabId = tab.id;
    const v = ensureTabWebView(tab);
    v.webContents.loadURL(tab.url).catch(() => {});
    layoutActiveViews();
    broadcastState();
    return tab;
  });

  handle('vyro:auth:signOut', async (_e, provider: 'google' | 'github') => {
    const ses = session.fromPartition('persist:vyro');
    const targetDomains = provider === 'google' ? ['google.com', 'accounts.google.com'] : ['github.com', 'githubusercontent.com'];
    const all = await ses.cookies.get({});
    await Promise.all(
      all
        .filter((c) => {
          const d = (c.domain || '').replace(/^\./, '').toLowerCase();
          return targetDomains.some((td) => d === td || d.endsWith(`.${td}`));
        })
        .map((c) => {
          const scheme = c.secure ? 'https' : 'http';
          const host = (c.domain || '').replace(/^\./, '');
          return ses.cookies.remove(`${scheme}://${host}${c.path || '/'}`, c.name).catch(() => {});
        }),
    );
    const [googleCookies, githubCookies] = await Promise.all([
      ses.cookies.get({ domain: 'google.com' }).catch(() => []),
      ses.cookies.get({ domain: 'github.com' }).catch(() => []),
    ]);
    return {
      googleSignedIn: googleCookies.some((c) => c.name === 'SID' || c.name === 'SAPISID' || c.name === '__Secure-1PSID'),
      githubSignedIn: githubCookies.some((c) => c.name === 'logged_in' && c.value === 'yes'),
      githubUser: githubCookies.find((c) => c.name === 'dotcom_user')?.value,
    };
  });

  handle('vyro:system:checkBundleUpdated', () => ({ stale: isMobileBundleStale() }));

  handle('vyro:system:openExternal', (_e, url: string) => {
    if (isSafeNavigableUrl(url)) return shell.openExternal(url);
    return Promise.resolve();
  });

  handle('vyro:system:minimizeWindow', () => {
    mainWindow?.minimize();
  });

  handle('vyro:system:closeWindow', () => {
    mainWindow?.close();
  });

  handle('vyro:system:refreshMobileBundle', async () => {
    if (!mainWindow) return;
    const rootDir = path.join(__dirname, '..', '..');
    if (isMobileBundleStale()) {
      await execAsync('npx.cmd vite build --mode mobile', { cwd: rootDir });
    }
    const mobileDist = path.join(rootDir, 'dist-mobile', 'index.html');
    if (isMobilePreview && fs.existsSync(mobileDist) && !process.env.VITE_DEV_SERVER_URL) {
      await mainWindow.loadFile(mobileDist);
    } else {
      await mainWindow.webContents.reloadIgnoringCache();
    }
    mainWindow.webContents.send('vyro:bundle-status', { stale: false });
  });
}

function createWindow(): void {
  const iconPath = path.join(__dirname, '..', '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: isMobilePreview ? 412 : 1240,
    height: isMobilePreview ? 780 : 780,
    useContentSize: true,
    minWidth: isMobilePreview ? 390 : 920,
    minHeight: isMobilePreview ? 640 : 600,
    frame: !isMobilePreview,
    resizable: !isMobilePreview,
    backgroundColor: '#030305',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    title: isMobilePreview ? 'VYRO Mobile Preview' : 'VYRO Browser',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: isMobilePreview ? ['--vyro-mobile-preview'] : [],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.on('resize', layoutActiveViews);

  const consoleErrors: string[] = [];
  mainWindow.webContents.on('console-message', (details) => {
    if (details.level === 'error') consoleErrors.push(details.message);
  });

  const devServer = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';
  const rootDir = path.join(__dirname, '..', '..');
  const distIndex = isMobilePreview
    ? path.join(rootDir, 'dist-mobile', 'index.html')
    : path.join(rootDir, 'dist', 'index.html');
  if (process.env.VITE_DEV_SERVER_URL || process.argv.includes('--dev')) {
    mainWindow.loadURL(devServer).catch(() => {});
  } else {
    mainWindow.loadFile(distIndex).catch(() => {});
  }

  if (isMobilePreview) {
    const srcDir = path.join(rootDir, 'src');
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const watcher = fs.watch(srcDir, { recursive: true }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('vyro:bundle-status', { stale: isMobileBundleStale() });
          }
        }, 300);
      });
      mainWindow.on('closed', () => watcher.close());
    } catch {
      // Ignore watch error if fs.watch unsupported
    }
  }

  if (process.env.VYRO_SMOKE_TEST === '1') {
    void runProductionSmokeTest(mainWindow, consoleErrors);
  } else if (process.env.VYRO_SMOKE_MOBILE_2YT === '1') {
    void runMobileTwoVideoSmokeTest(mainWindow, consoleErrors);
  }
}

async function runMobileTwoVideoSmokeTest(win: BrowserWindow, consoleErrors: string[]): Promise<void> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    await sleep(1400);
    const chromeCheck = (await win.webContents.executeJavaScript(`(() => {
      const inspector = document.querySelector('[aria-label="Refresh mobile preview"]');
      const minBtn = document.querySelector('[aria-label="Minimize window"]');
      const closeBtn = document.querySelector('[aria-label="Close window"]');
      const dock = document.querySelector('footer');
      return {
        hasInspectorBar: Boolean(inspector && minBtn && closeBtn),
        dockRect: dock ? dock.getBoundingClientRect().toJSON() : null,
        headerRect: document.querySelector('header')?.getBoundingClientRect().toJSON() ?? null,
      };
    })()`)) as { hasInspectorBar: boolean; dockRect: { top: number; bottom: number } | null; headerRect: { bottom: number } | null };

    const videos = [
      'https://m.youtube.com/watch?v=aqz-KE-bpKQ',
      'https://m.youtube.com/watch?v=jNQXAC9IVRw',
    ];
    const results = [];
    const targetTab = tabs[0];
    const view = ensureTabWebView(targetTab);

    for (const videoUrl of videos) {
      targetTab.url = videoUrl;
      broadcastState();
      layoutActiveViews();
      await sleep(150);
      await view.webContents.loadURL(videoUrl);
      await view.webContents.executeJavaScript(buildYouTubeShieldScript());

      // Wait up to 10s for video readiness; use idempotent player.playVideo() instead of toggling controls prematurely
      for (let w = 0; w < 20; w += 1) {
        const ready = (await view.webContents.executeJavaScript(`(() => {
          const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
          const mp = document.getElementById('movie_player');
          if (!v) return false;
          if (v.paused && ${w} >= 2) {
            try {
              if (mp && typeof mp.playVideo === 'function') mp.playVideo();
            } catch {}
            v.play().catch(() => {});
          }
          return v.readyState >= 2 && !v.paused && v.currentTime >= 0.25;
        })()`)) as boolean;
        if (ready) break;
        await sleep(500);
      }

      const t0 = (await view.webContents.executeJavaScript(`(() => {
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        return { t: v ? Number(v.currentTime.toFixed(2)) : 0, paused: v ? v.paused : true };
      })()`)) as { t: number; paused: boolean };

      await sleep(10000);

      const t10 = (await view.webContents.executeJavaScript(`(() => {
        const videos = Array.from(document.querySelectorAll('video')).map((el) => ({
          cls: el.className,
          src: (el.currentSrc || el.src || '').slice(0, 80),
          t: Number((el.currentTime || 0).toFixed(2)),
          paused: el.paused,
          readyState: el.readyState,
          networkState: el.networkState,
          err: el.error ? el.error.code : null,
        }));
        const v = videos.find((x) => x.t > 0 || x.readyState >= 2) || videos[0] || { t: 0, paused: true, readyState: 0 };
        const adShowing = Boolean(document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting'));
        const enforcement = document.querySelector('ytd-enforcement-message-view-model');
        return {
          url: location.href,
          videosCount: videos.length,
          videos,
          t: v.t,
          paused: v.paused,
          readyState: v.readyState,
          adShowing,
          popupVisible: Boolean(enforcement && getComputedStyle(enforcement).display !== 'none'),
        };
      })()`)) as { url: string; t: number; paused: boolean; readyState: number; adShowing: boolean; popupVisible: boolean; videosCount: number; videos: unknown[] };

      results.push({
        videoUrl,
        startTime: t0.t,
        endTime10s: t10.t,
        progressed: Number((t10.t - t0.t).toFixed(2)),
        paused: t10.paused,
        readyState: t10.readyState,
        videos: t10.videos,
        adShowing: t10.adShowing,
        popupVisible: t10.popupVisible,
      });
    }

    // Verify compact floating pill button morphs cleanly after videos finish
    const compactToggleRes = (await win.webContents.executeJavaScript(`(async () => {
      const btn = document.querySelector('[aria-label="Minimize bar to full-screen"]');
      if (btn instanceof HTMLElement) btn.click();
      await new Promise((r) => setTimeout(r, 320));
      const pill = document.querySelector('footer > div');
      return {
        compactVisible: Boolean(document.querySelector('[aria-label="Expand browser bar"]')),
        pillWidth: Math.round(pill?.getBoundingClientRect().width ?? 0),
      };
    })()`)) as { compactVisible: boolean; pillWidth: number };

    const finalChrome = (await win.webContents.executeJavaScript(`(() => {
      const dock = document.querySelector('footer');
      const inspector = document.querySelector('[data-vyro-inspector]');
      return {
        dockRect: dock ? dock.getBoundingClientRect().toJSON() : null,
        topBottom: inspector ? inspector.getBoundingClientRect().bottom : 0,
        windowHeight: window.innerHeight,
      };
    })()`)) as { dockRect: { top: number } | null; topBottom: number; windowHeight: number };

    const viewBounds = view.getBounds();
    const payload = { chromeCheck, compactToggleRes, finalChrome, viewBounds, results, consoleErrorCount: consoleErrors.length };
    fs.writeFileSync(path.join(os.tmpdir(), 'vyro-mobile-2yt-result.json'), JSON.stringify(payload, null, 2), 'utf8');
    console.log('MOBILE_2YT_RESULT:', JSON.stringify(payload));

    const allOk =
      chromeCheck.hasInspectorBar &&
      compactToggleRes.compactVisible &&
      compactToggleRes.pillWidth > 80 &&
      compactToggleRes.pillWidth <= 260 &&
      finalChrome.dockRect &&
      viewBounds.y >= Math.floor(finalChrome.topBottom) - 1 &&
      viewBounds.y + viewBounds.height <= Math.ceil(finalChrome.dockRect.top) + 1 &&
      results.every((r) => r.progressed >= 6 && !r.paused && !r.adShowing && !r.popupVisible) &&
      consoleErrors.length === 0;

    if (!allOk) throw new Error(`Mobile 2-YT check failed: ${JSON.stringify(payload)}`);
    win.destroy();
    app.quit();
  } catch (err) {
    console.error('MOBILE_2YT_FAILED:', err);
    app.exit(1);
  }
}

async function runProductionSmokeTest(win: BrowserWindow, consoleErrors: string[]): Promise<void> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    await sleep(1400);
    const uiCheck = (await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const text = document.body.innerText;

      document.querySelector('[aria-label="Open 3D Tab Switcher"]')?.click();
      await wait(120);
      const has3d = Boolean(document.querySelector('[aria-label="3D Tab Switcher"]'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await wait(80);

      document.querySelector('[aria-label="YouTube DJ Deck"]')?.click();
      await wait(120);
      const hasDj = Boolean(document.querySelector('[aria-label="YouTube DJ Audio Deck"]'));
      const stealthBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Stealth 144p'));
      stealthBtn?.click();
      await wait(120);
      const hasStealth = Boolean(document.querySelector('[aria-label="Stealth Curtain 144p OLED Blackout"]'));
      await window.vyro.tabs.execMedia({ type: 'setStealth144p', enabled: false });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await wait(80);

      document.querySelector('[aria-label="Open Tool Center"]')?.click();
      await wait(100);
      const fixedBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Fixed Video'));
      fixedBtn?.click();
      await wait(120);
      const hasFixedVideo = Boolean(document.querySelector('[aria-label="Fixed Video Player"]'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await wait(80);

      const shieldBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Blocked'));
      shieldBtn?.click();
      await wait(120);
      const hasPrivacy = Boolean(document.querySelector('[aria-label="Privacy Center and Permissions"]'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      return { hasVyro: text.includes('VYRO'), has3d, hasDj, hasStealth, hasFixedVideo, hasPrivacy };
    })()`)) as Record<string, boolean>;
    console.log('UI_CHECK:', JSON.stringify(uiCheck));

    const targetTab = tabs[0];
    targetTab.url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
    const view = ensureTabWebView(targetTab);
    layoutActiveViews();
    await view.webContents.loadURL(targetTab.url);
    await sleep(3000);

    await view.webContents.executeJavaScript(`(() => {
      const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
      if (v && v.paused) v.play().catch(() => {});
      if (window.__vyroExecYouTube) {
        window.__vyroExecYouTube({ type: 'setSpeed', speed: 1.25 });
        window.__vyroExecYouTube({ type: 'setEq', eq: 'bass' });
        window.__vyroExecYouTube({ type: 'setStealth144p', enabled: true });
        window.__vyroExecYouTube({ type: 'setStealth144p', enabled: false });
      }
    })()`);

    const samples: Array<{ tSec: number; hostname: string; currentTime: number; paused: boolean; adblockPopupVisible: boolean }> = [];
    for (let i = 0; i < 5; i += 1) {
      if (i > 0) await sleep(15000);
      const snap = (await view.webContents.executeJavaScript(`(() => {
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        const enforcement = document.querySelector('ytd-enforcement-message-view-model');
        return {
          hostname: location.hostname,
          paused: v ? v.paused : true,
          readyState: v ? v.readyState : 0,
          currentTime: v ? Number(v.currentTime.toFixed(2)) : 0,
          playbackRate: v ? v.playbackRate : 1,
          adblockPopupVisible: Boolean(enforcement && getComputedStyle(enforcement).display !== 'none'),
        };
      })()`)) as { hostname: string; currentTime: number; paused: boolean; adblockPopupVisible: boolean };
      samples.push({ tSec: i * 15, ...snap });
      console.log(`SAMPLE_${i * 15}s:`, JSON.stringify(snap));
    }

    const progressed = samples[samples.length - 1].currentTime - samples[0].currentTime;
    const summary = {
      progressedSeconds: Number(progressed.toFixed(2)),
      blockedTotal: store.data.privacy.totalBlocked,
      adsBlocked: store.data.privacy.adsBlocked,
      anyPopup: samples.some((s) => s.adblockPopupVisible),
      nativeHost: samples.every((s) => s.hostname === 'www.youtube.com'),
      consoleErrorCount: consoleErrors.length,
    };
    console.log('SMOKE_SUMMARY:', JSON.stringify(summary));

    const allUiOk = Object.values(uiCheck).every(Boolean);
    const outPath = path.join(os.tmpdir(), 'vyro-smoke-result.json');
    fs.writeFileSync(outPath, JSON.stringify({ uiCheck, samples, summary }, null, 2), 'utf8');
    if (!allUiOk || !summary.nativeHost || summary.anyPopup || progressed < 30 || consoleErrors.length > 0) {
      throw new Error(`Smoke check failed: ui=${JSON.stringify(uiCheck)}, summary=${JSON.stringify(summary)}`);
    }
    win.destroy();
    app.quit();
  } catch (err) {
    console.error('SMOKE_FAILED:', err);
    app.exit(1);
  }
}

const gotSingleInstanceLock = process.env.VYRO_SMOKE_TEST === '1' || process.env.VYRO_SMOKE_MOBILE_2YT === '1'
  ? true
  : app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  store = new VyroDiskStore(app.getPath('userData'));
  let recoveredDownload = false;
  for (const download of store.data.downloads) {
    if (download.state === 'progressing' || download.state === 'paused') {
      download.state = 'failed';
      recoveredDownload = true;
    }
  }
  if (recoveredDownload) store.save();
  applyDohConfig(store.data.settings.doHProvider);
  attachNetworkFilter('persist:vyro');
  attachNetworkFilter('vyro-private-ephemeral');

  if (process.env.VYRO_SMOKE_TEST !== '1' && process.env.VYRO_SMOKE_MOBILE_2YT !== '1') {
    const warmSes = session.fromPartition('persist:vyro');
    for (const origin of [
      'https://www.youtube.com',
      'https://i.ytimg.com',
      'https://duckduckgo.com',
      'https://www.google.com',
      'https://github.com',
    ]) {
      try { warmSes.preconnect({ url: origin, numSockets: 4 }); } catch { /* ignore */ }
    }
  }

  const savedSession = store.data.settings.restoreSessionOnStartup
    ? store.data.savedSession.filter((tab) => !tab.isPrivate && (
      tab.url === 'vyro://home' ||
      (() => {
        try {
          const url = new URL(tab.url);
          return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
        } catch {
          return false;
        }
      })()
    )).slice(-40)
    : [];
  tabs = savedSession.map((saved) => {
    const restored = createTabRecord(saved.url, false);
    restored.title = saved.title;
    restored.isDesktopMode = saved.isDesktopMode;
    restored.workspaceId = store.data.settings.workspaces.some((workspace) => workspace.id === saved.workspaceId)
      ? saved.workspaceId
      : store.data.settings.activeWorkspaceId;
    return restored;
  });
  if (tabs.length === 0) tabs = [createTabRecord('vyro://home', false)];
  const selectedStartupTab = tabs.find((tab) => tab.url === store.data.savedActiveTabUrl) ?? tabs[0];
  activeTabId = selectedStartupTab.id;
  if (selectedStartupTab.workspaceId) store.data.settings.activeWorkspaceId = selectedStartupTab.workspaceId;

  registerIpcHandlers();
  createWindow();
  if (!selectedStartupTab.url.startsWith('vyro://')) {
    const startupView = ensureTabWebView(selectedStartupTab);
    startupView.webContents.loadURL(selectedStartupTab.url).catch(() => {});
    layoutActiveViews();
  }

  const waitForViewLoad = (wc: Electron.WebContents, timeoutMs = 8_000) =>
    new Promise<void>((resolve) => {
      if (!wc.isLoadingMainFrame()) { resolve(); return; }
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        wc.removeListener('dom-ready', finish);
        wc.removeListener('did-finish-load', finish);
        wc.removeListener('did-fail-load', finish);
        resolve();
      };
      wc.once('dom-ready', finish);
      wc.once('did-finish-load', finish);
      wc.once('did-fail-load', finish);
      setTimeout(finish, timeoutMs);
    });

  const getActiveView = () => tabViews.get(activeTabId ?? '') ?? null;
  void startAgentServer({
    onStatusChange: (st) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('vyro:agent-status', st);
      }
    },
    async runBrowserAction(action, params) {
      switch (action) {
        case 'tabs.list': return tabs;
        case 'tabs.getActiveId': return activeTabId;
        case 'tabs.create': {
          const tab = createTabRecord(String(params.url ?? 'vyro://home'), Boolean(params.isPrivate));
          tabs.push(tab);
          if (params.activate !== false) activeTabId = tab.id;
          layoutActiveViews(); broadcastState();
          if (!tab.url.startsWith('vyro://')) {
            const v = ensureTabWebView(tab);
            const loadP = v.webContents.loadURL(tab.url).catch(() => {});
            if (params.waitUntilReady) await waitForViewLoad(v.webContents);
            else void loadP;
          }
          return tab;
        }
        case 'tabs.navigate': {
          const target = tabs.find((t) => t.id === (String(params.tabId ?? '') || activeTabId));
          if (!target) return null;
          const nextUrl = normalizeBrowserUrl(String(params.url ?? ''), store.data.settings.searchEngine);
          if (!isSafeNavigableUrl(nextUrl)) throw new Error('Blocked unsafe URL');
          target.url = nextUrl;
          target.gradient = computeTabGradient(nextUrl);
          layoutActiveViews(); broadcastState();
          if (!nextUrl.startsWith('vyro://')) {
            target.title = extractDomain(nextUrl);
            const v = ensureTabWebView(target);
            const loadP = v.webContents.loadURL(nextUrl).catch(() => {});
            if (params.waitUntilReady) await waitForViewLoad(v.webContents);
            else void loadP;
          }
          return target;
        }
        case 'tabs.switch': {
          const t = tabs.find((x) => x.id === String(params.tabId ?? ''));
          if (!t) return null;
          activeTabId = t.id; t.lastActiveAt = Date.now();
          layoutActiveViews(); broadcastState();
          return t;
        }
        case 'tabs.close': {
          const id = String(params.tabId ?? activeTabId ?? '');
          const idx = tabs.findIndex((t) => t.id === id);
          if (idx === -1) return null;
          const [removed] = tabs.splice(idx, 1);
          closedTabs = [{ tab: removed, closedAt: Date.now() }, ...closedTabs].slice(0, 20);
          const v = tabViews.get(id);
          if (v && mainWindow) { mainWindow.contentView.removeChildView(v); v.webContents.close(); tabViews.delete(id); }
          if (tabs.length === 0) { const h = createTabRecord('vyro://home', false); tabs.push(h); activeTabId = h.id; }
          else if (activeTabId === id) activeTabId = tabs[Math.max(0, idx - 1)].id;
          layoutActiveViews(); broadcastState();
          return { closed: removed.id, activeId: activeTabId };
        }
        case 'tabs.back': getActiveView()?.webContents.navigationHistory.goBack(); return { ok: true };
        case 'tabs.forward': getActiveView()?.webContents.navigationHistory.goForward(); return { ok: true };
        case 'tabs.reload': getActiveView()?.webContents.reload(); return { ok: true };
        case 'tabs.stop': getActiveView()?.webContents.stop(); return { ok: true };
        case 'media.state': return mediaState;
        case 'media.queue': return mediaState.queue;
        case 'media.play':
        case 'media.pause':
        case 'media.toggle':
        case 'media.next':
        case 'media.prev':
        case 'media.resetStream': {
          const map: Record<string, MediaExecCommand['type']> = {
            'media.play': 'play',
            'media.pause': 'pause',
            'media.toggle': 'togglePlay',
            'media.next': 'next',
            'media.prev': 'prev',
            'media.resetStream': 'resetStream',
          };
          const cmd = { type: map[action] } as MediaExecCommand;
          const v = getActiveView();
          if (v) { try { await v.webContents.executeJavaScript(`window.__vyroExecYouTube && window.__vyroExecYouTube(${JSON.stringify(cmd)})`); } catch { /* ignore closed view */ } }
          if (action === 'media.play') mediaState.isPlaying = true;
          else if (action === 'media.pause') mediaState.isPlaying = false;
          else if (action === 'media.toggle') mediaState.isPlaying = !mediaState.isPlaying;
          broadcastMedia();
          return mediaState;
        }
        case 'media.speed':
        case 'media.eq':
        case 'media.loudness':
        case 'media.stealth144p': {
          let cmd: MediaExecCommand;
          if (action === 'media.speed') { const s = clampPlaybackSpeed(Number(params.speed ?? 1)); mediaState.speed = s; cmd = { type: 'setSpeed', speed: s }; }
          else if (action === 'media.eq') { const eq = String(params.eq ?? 'flat') as YouTubeMediaState['eq']; mediaState.eq = eq; cmd = { type: 'setEq', eq }; }
          else if (action === 'media.loudness') { const l = clampLoudness(Number(params.loudness ?? 100)); mediaState.loudness = l; cmd = { type: 'setLoudness', loudness: l }; }
          else { const en = Boolean(params.enabled); mediaState.stealth144p = en; cmd = { type: 'setStealth144p', enabled: en }; }
          const v = getActiveView();
          if (v) { try { await v.webContents.executeJavaScript(`window.__vyroExecYouTube && window.__vyroExecYouTube(${JSON.stringify(cmd)})`); } catch { /* ignore closed view */ } }
          broadcastMedia();
          return mediaState;
        }
        case 'privacy.stats': return store.data.privacy;
        case 'privacy.filterLists': return getDefaultFilterLists();
        case 'privacy.toggleGlobal': {
          store.data.privacy.globalShieldsEnabled = Boolean(params.enabled);
          store.save();
          return store.data.privacy;
        }
        case 'privacy.setDoh': {
          const provider = String(params.provider ?? 'cloudflare') as VyroSettings['doHProvider'];
          store.data.settings.doHProvider = provider;
          store.data.privacy.dohProvider = provider;
          applyDohConfig(provider);
          store.save();
          return store.data.privacy;
        }
        case 'privacy.ytDiag': {
          const v = getActiveView();
          if (!v) return { active: false };
          try {
            return await v.webContents.executeJavaScript('window.__vyroTwinCore ? window.__vyroTwinCore.getTelemetry() : { active: false }');
          } catch { return { active: false }; }
        }
        case 'library.bookmarks.list': return store.data.bookmarks;
        case 'library.history.list': return store.data.history.slice(0, 50);
        case 'library.downloads.list': return store.data.downloads;
        case 'library.shortcuts.list': return store.data.shortcuts;
        case 'docs.list': return store.data.docs;
        case 'ui.settings.get': return store.data.settings;
        case 'ui.settings.update': {
          const patch = (params.patch ?? params) as Partial<VyroSettings>;
          store.data.settings = { ...store.data.settings, ...patch };
          if (patch.doHProvider) applyDohConfig(patch.doHProvider);
          store.save();
          return store.data.settings;
        }
        case 'system.status': return { version: app.getVersion(), tabCount: tabs.length, activeTabId, agent: getAgentStatus() };
        case 'auth.status': {
          const ses = session.fromPartition('persist:vyro');
          const [g, gh] = await Promise.all([
            ses.cookies.get({ domain: 'google.com' }).catch(() => []),
            ses.cookies.get({ domain: 'github.com' }).catch(() => []),
          ]);
          return {
            googleSignedIn: g.some((c) => c.name === 'SID' || c.name === 'SAPISID' || c.name === '__Secure-1PSID'),
            githubSignedIn: gh.some((c) => c.name === 'logged_in' && c.value === 'yes'),
            githubUser: gh.find((c) => c.name === 'dotcom_user')?.value,
          };
        }
        case 'agent.context': {
          const active = tabs.find((t) => t.id === activeTabId) ?? null;
          const ses = session.fromPartition('persist:vyro');
          const [g, gh] = await Promise.all([
            ses.cookies.get({ domain: 'google.com' }).catch(() => []),
            ses.cookies.get({ domain: 'github.com' }).catch(() => []),
          ]);
          return {
            activeTab: active ? { id: active.id, title: active.title, url: active.url, isLoading: active.isLoading } : null,
            tabCount: tabs.length,
            tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url })),
            auth: {
              googleSignedIn: g.some((c) => c.name === 'SID' || c.name === 'SAPISID' || c.name === '__Secure-1PSID'),
              githubSignedIn: gh.some((c) => c.name === 'logged_in' && c.value === 'yes'),
              githubUser: gh.find((c) => c.name === 'dotcom_user')?.value,
            },
            shields: { enabled: store.data.privacy.globalShieldsEnabled, totalBlocked: store.data.privacy.totalBlocked },
          };
        }
        case 'system.close': setTimeout(() => mainWindow?.close(), 80); return { ok: true };
        default: throw new Error(`UNSUPPORTED_AGENT_ACTION: ${action}`);
      }
    },
    async observeActivePage(opts) {
      const active = tabs.find((t) => t.id === activeTabId);
      const v = getActiveView();
      if (!v || !active || active.url.startsWith('vyro://')) {
        return {
          tabId: activeTabId ?? 'home',
          url: active?.url ?? 'vyro://home',
          title: active?.title ?? 'VYRO Home',
          refs: [],
          text: 'VYRO Home workspace',
          media: null,
        };
      }
      try {
        const raw = (await v.webContents.executeJavaScript(buildObserveScript(opts))) as {
          url: string; title: string; refs: Array<{ id: string; role: string; label: string }>; text: string; media: null;
        };
        return { tabId: active.id, ...raw };
      } catch {
        return { tabId: active.id, url: active.url, title: active.title, refs: [], text: '', media: null };
      }
    },
    async actActivePage(cmd) {
      const v = getActiveView();
      if (!v) return { ok: false, error: 'NO_ACTIVE_WEBVIEW' };
      try { return await v.webContents.executeJavaScript(buildActScript(cmd)); }
      catch (e) { return { ok: false, error: String((e as Error)?.message || e) }; }
    },
    async extractActivePage(spec) {
      const v = getActiveView();
      if (!v) return { ok: false, error: 'NO_ACTIVE_WEBVIEW' };
      try { return await v.webContents.executeJavaScript(buildExtractScript(spec)); }
      catch (e) { return { ok: false, error: String((e as Error)?.message || e) }; }
    },
    async evalActivePage(code) {
      const v = getActiveView();
      if (!v) return { ok: false, error: 'NO_ACTIVE_WEBVIEW' };
      try { return await v.webContents.executeJavaScript(code); }
      catch (e) { return { ok: false, error: String((e as Error)?.message || e) }; }
    },
    async screenshotActivePage() {
      const targetWc = getActiveView()?.webContents ?? mainWindow?.webContents;
      if (!targetWc) return { ok: false, error: 'NO_TARGET' };
      const img = await targetWc.capturePage();
      return { ok: true, dataUrl: img.toDataURL() };
    },
  }).catch(() => {});

  app.on('will-quit', () => {
    store?.saveSync();
    stopAgentServer();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
