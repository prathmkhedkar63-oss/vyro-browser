import { contextBridge, ipcRenderer } from 'electron';
import type { TabItem, VyroAPI, YouTubeMediaState } from '../src/shared/types';

const vyroApi: VyroAPI = {
  vpn: {
    openLantern: () => ipcRenderer.invoke('vyro:vpn:openLantern'),
  },
  tabs: {
    list: () => ipcRenderer.invoke('vyro:tabs:list'),
    getActiveId: () => ipcRenderer.invoke('vyro:tabs:getActiveId'),
    create: (options) => ipcRenderer.invoke('vyro:tabs:create', options),
    close: (tabId) => ipcRenderer.invoke('vyro:tabs:close', tabId),
    switch: (tabId) => ipcRenderer.invoke('vyro:tabs:switch', tabId),
    setWorkspace: (tabId, workspaceId) => ipcRenderer.invoke('vyro:tabs:setWorkspace', tabId, workspaceId),
    restoreClosed: () => ipcRenderer.invoke('vyro:tabs:restoreClosed'),
    reload: (tabId) => ipcRenderer.invoke('vyro:tabs:reload', tabId),
    stop: (tabId) => ipcRenderer.invoke('vyro:tabs:stop', tabId),
    goBack: (tabId) => ipcRenderer.invoke('vyro:tabs:goBack', tabId),
    goForward: (tabId) => ipcRenderer.invoke('vyro:tabs:goForward', tabId),
    navigate: (urlOrQuery, tabId) => ipcRenderer.invoke('vyro:tabs:navigate', urlOrQuery, tabId),
    setDesktopMode: (tabId, enabled) => ipcRenderer.invoke('vyro:tabs:setDesktopMode', tabId, enabled),
    setBackgroundPlay: (tabId, enabled) => ipcRenderer.invoke('vyro:tabs:setBackgroundPlay', tabId, enabled),
    execMedia: (command, tabId) => ipcRenderer.invoke('vyro:tabs:execMedia', command, tabId),
    getMediaState: (tabId) => ipcRenderer.invoke('vyro:tabs:getMediaState', tabId),
    getRelatedMedia: (tabId) => ipcRenderer.invoke('vyro:tabs:getRelatedMedia', tabId),
    saveAsPdf: (tabId) => ipcRenderer.invoke('vyro:tabs:saveAsPdf', tabId),
    captureScreenshot: (tabId) => ipcRenderer.invoke('vyro:tabs:captureScreenshot', tabId),
    setSplitView: (tabIds) => ipcRenderer.invoke('vyro:tabs:setSplitView', tabIds),
    runUtility: (action, payload) => ipcRenderer.invoke('vyro:tabs:runUtility', action, payload),
  },
  privacy: {
    getStats: () => ipcRenderer.invoke('vyro:privacy:getStats'),
    getSiteBlocked: (domain) => ipcRenderer.invoke('vyro:privacy:getSiteBlocked', domain),
    getFilterLists: () => ipcRenderer.invoke('vyro:privacy:getFilterLists'),
    updateFilterLists: () => ipcRenderer.invoke('vyro:privacy:updateFilterLists'),
    setSiteException: (domain, paused) => ipcRenderer.invoke('vyro:privacy:setSiteException', domain, paused),
    toggleGlobalShields: (enabled) => ipcRenderer.invoke('vyro:privacy:toggleGlobalShields', enabled),
    getSitePermissions: (domain) => ipcRenderer.invoke('vyro:privacy:getSitePermissions', domain),
    setSitePermission: (domain, permission, decision) =>
      ipcRenderer.invoke('vyro:privacy:setSitePermission', domain, permission, decision),
    clearSiteData: (domain) => ipcRenderer.invoke('vyro:privacy:clearSiteData', domain),
    getYouTubeDiagnostics: () => ipcRenderer.invoke('vyro:privacy:getYouTubeDiagnostics'),
    panicWipe: (options) => ipcRenderer.invoke('vyro:privacy:panicWipe', options),
  },
  bookmarks: {
    list: () => ipcRenderer.invoke('vyro:bookmarks:list'),
    add: (item) => ipcRenderer.invoke('vyro:bookmarks:add', item),
    remove: (id) => ipcRenderer.invoke('vyro:bookmarks:remove', id),
    toggle: (title, url) => ipcRenderer.invoke('vyro:bookmarks:toggle', title, url),
  },
  offline: {
    list: async () => [],
    save: async () => { throw new Error('Offline snapshots are not available in the desktop app.'); },
    open: async () => { throw new Error('Offline snapshots are not available in the desktop app.'); },
    remove: async () => { throw new Error('Offline snapshots are not available in the desktop app.'); },
  },
  backup: {
    export: async () => JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      bookmarks: await ipcRenderer.invoke('vyro:bookmarks:list'),
      history: await ipcRenderer.invoke('vyro:history:list'),
    }, null, 2),
    import: async (json) => {
      const parsed: unknown = JSON.parse(json);
      if (!parsed || typeof parsed !== 'object') throw new Error('Invalid VYRO backup file.');
      const backup = parsed as { version?: unknown; bookmarks?: unknown; history?: unknown };
      if (backup.version !== 1 || !Array.isArray(backup.bookmarks) || !Array.isArray(backup.history)) {
        throw new Error('Unsupported or invalid VYRO backup file.');
      }
      const entries = [...backup.bookmarks, ...backup.history];
      if (entries.length > 2000 || entries.some((entry) => {
        if (!entry || typeof entry !== 'object') return true;
        const item = entry as { title?: unknown; url?: unknown };
        if (typeof item.title !== 'string' || typeof item.url !== 'string') return true;
        try {
          const url = new URL(item.url);
          return url.protocol !== 'http:' && url.protocol !== 'https:';
        } catch {
          return true;
        }
      })) {
        throw new Error('The backup contains invalid entries or exceeds the import limit.');
      }
      for (const item of backup.bookmarks as Array<{ title: string; url: string }>) {
        await ipcRenderer.invoke('vyro:bookmarks:add', item);
      }
      for (const item of backup.history as Array<{ title: string; url: string }>) {
        await ipcRenderer.invoke('vyro:history:add', item);
      }
      return { bookmarks: backup.bookmarks.length, history: backup.history.length };
    },
  },
  history: {
    list: () => ipcRenderer.invoke('vyro:history:list'),
    add: (entry) => ipcRenderer.invoke('vyro:history:add', entry),
    remove: (id) => ipcRenderer.invoke('vyro:history:remove', id),
    clear: (preserveYoutube) => ipcRenderer.invoke('vyro:history:clear', preserveYoutube),
  },
  downloads: {
    list: () => ipcRenderer.invoke('vyro:downloads:list'),
    add: (item) => ipcRenderer.invoke('vyro:downloads:add', item),
    pause: (id) => ipcRenderer.invoke('vyro:downloads:pause', id),
    resume: (id) => ipcRenderer.invoke('vyro:downloads:resume', id),
    cancel: (id) => ipcRenderer.invoke('vyro:downloads:cancel', id),
    showInFolder: (id) => ipcRenderer.invoke('vyro:downloads:showInFolder', id),
    remove: (id) => ipcRenderer.invoke('vyro:downloads:remove', id),
    clear: () => ipcRenderer.invoke('vyro:downloads:clear'),
  },
  shortcuts: {
    list: () => ipcRenderer.invoke('vyro:shortcuts:list'),
    add: (item) => ipcRenderer.invoke('vyro:shortcuts:add', item),
    remove: (id) => ipcRenderer.invoke('vyro:shortcuts:remove', id),
    pinToHome: async () => false,
  },
  settings: {
    get: () => ipcRenderer.invoke('vyro:settings:get'),
    update: (patch) => ipcRenderer.invoke('vyro:settings:update', patch),
  },
  vault: {
    isInitialized: () => ipcRenderer.invoke('vyro:vault:isInitialized'),
    isUnlocked: () => ipcRenderer.invoke('vyro:vault:isUnlocked'),
    setupPasscode: (passcode) => ipcRenderer.invoke('vyro:vault:setupPasscode', passcode),
    unlock: (passcode, biometric) => ipcRenderer.invoke('vyro:vault:unlock', passcode, biometric),
    lock: () => ipcRenderer.invoke('vyro:vault:lock'),
    listItems: () => ipcRenderer.invoke('vyro:vault:listItems'),
    saveItem: (item) => ipcRenderer.invoke('vyro:vault:saveItem', item),
    deleteItem: (id) => ipcRenderer.invoke('vyro:vault:deleteItem', id),
  },
  docs: {
    list: () => ipcRenderer.invoke('vyro:docs:list'),
    saveRecord: (doc) => ipcRenderer.invoke('vyro:docs:saveRecord', doc),
    deleteRecord: (id) => ipcRenderer.invoke('vyro:docs:deleteRecord', id),
  },
  updater: {
    getCurrentVersion: () => ipcRenderer.invoke('vyro:updater:getCurrentVersion'),
    checkForUpdates: (repoOverride) => ipcRenderer.invoke('vyro:updater:checkForUpdates', repoOverride),
  },
  auth: {
    getStatus: () => ipcRenderer.invoke('vyro:auth:getStatus'),
    signIn: (provider) => ipcRenderer.invoke('vyro:auth:signIn', provider),
    signOut: (provider) => ipcRenderer.invoke('vyro:auth:signOut', provider),
  },
  system: {
    getPlatform: () => 'electron',
    isMobilePreview: () =>
      process.argv.includes('--vyro-mobile-preview') || process.argv.includes('--mobile-preview'),
    refreshMobileBundle: () => ipcRenderer.invoke('vyro:system:refreshMobileBundle'),
    checkBundleUpdated: () => ipcRenderer.invoke('vyro:system:checkBundleUpdated'),
    minimizeWindow: () => ipcRenderer.invoke('vyro:system:minimizeWindow'),
    closeWindow: () => ipcRenderer.invoke('vyro:system:closeWindow'),
    openExternal: (url: string) => ipcRenderer.invoke('vyro:system:openExternal', url),
    setOverlaysOpen: (open: boolean) => ipcRenderer.invoke('vyro:ui:setOverlaysOpen', open),
    setViewportInsets: (insets: { top: number; bottom: number }) =>
      ipcRenderer.invoke('vyro:ui:setViewportInsets', insets),
    getAgentStatus: () => ipcRenderer.invoke('vyro:agent:getStatus'),
    setAgentPaused: (paused: boolean) => ipcRenderer.invoke('vyro:agent:setPaused', paused),
    onAgentStatus: (callback) => {
      const listener = (_evt: Electron.IpcRendererEvent, status: { enabled: boolean; paused: boolean; recentCount: number; lastActionLabel: string }) => {
        callback(status);
      };
      ipcRenderer.on('vyro:agent-status', listener);
      return () => ipcRenderer.removeListener('vyro:agent-status', listener);
    },
    onBundleUpdated: (callback) => {
      const listener = (_evt: Electron.IpcRendererEvent, payload: { stale: boolean }) => {
        callback(payload);
      };
      ipcRenderer.on('vyro:bundle-status', listener);
      return () => ipcRenderer.removeListener('vyro:bundle-status', listener);
    },
    onWebviewScroll: (callback) => {
      const listener = (_evt: Electron.IpcRendererEvent, direction: 'up' | 'down') => {
        callback(direction);
      };
      ipcRenderer.on('vyro:webview-scroll', listener);
      return () => ipcRenderer.removeListener('vyro:webview-scroll', listener);
    },
    onChromeAction: (callback) => {
      const listener = (_evt: Electron.IpcRendererEvent, action: string) => {
        callback(action);
      };
      ipcRenderer.on('vyro:chrome-action', listener);
      return () => ipcRenderer.removeListener('vyro:chrome-action', listener);
    },
    onStateSync: (callback) => {
      const listener = (_evt: Electron.IpcRendererEvent, payload: { tabs: TabItem[]; activeTabId: string | null }) => {
        callback(payload);
      };
      ipcRenderer.on('vyro:state-sync', listener);
      return () => ipcRenderer.removeListener('vyro:state-sync', listener);
    },
    onMediaSync: (callback) => {
      const listener = (_evt: Electron.IpcRendererEvent, state: YouTubeMediaState) => {
        callback(state);
      };
      ipcRenderer.on('vyro:media-sync', listener);
      return () => ipcRenderer.removeListener('vyro:media-sync', listener);
    },
  },
};

contextBridge.exposeInMainWorld('vyro', vyroApi);
