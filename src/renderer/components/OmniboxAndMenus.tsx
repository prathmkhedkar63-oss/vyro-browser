import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Bot,
  Camera,
  CheckCircle2,
  Download,
  EyeOff,
  History,
  Languages,
  Lock,
  LogOut,
  Monitor,
  Plus,
  QrCode,
  Search,
  Settings as SettingsIcon,
  Share2,
  Shield,
  Trash2,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AuthAccountStatus,
  BookmarkItem,
  BrowserUtilityAction,
  HistoryEntry,
  ReleaseUpdateInfo,
  SearchEngineId,
  VyroSettings,
  LanternLaunchResult,
} from '../../shared/types';
import { ShieldBadge } from './VyroLogo';
import { SiteFavicon } from './SiteFavicon';
import { SearchEngineSlider } from './SearchEngineSlider';

/* =========================================================
   1. Expanded Omnibox + Search Engine Selector
========================================================= */
interface OmniboxOverlayProps {
  open: boolean;
  initialValue: string;
  activeEngine: SearchEngineId;
  bookmarks: BookmarkItem[];
  history: HistoryEntry[];
  onChangeEngine: (engine: SearchEngineId) => void;
  onSubmit: (queryOrUrl: string) => void;
  onClose: () => void;
}

export const OmniboxOverlay: React.FC<OmniboxOverlayProps> = ({
  open,
  initialValue,
  activeEngine,
  bookmarks,
  history,
  onChangeEngine,
  onSubmit,
  onClose,
}) => {
  const [text, setText] = useState(initialValue);

  useEffect(() => {
    if (open) setText(initialValue === 'vyro://home' ? '' : initialValue);
  }, [open, initialValue]);

  if (!open) return null;

  const q = text.trim().toLowerCase();
  const isCommand = q.startsWith('>');
  const suggestions = isCommand
    ? []
    : [
        ...bookmarks.map((b) => ({ title: b.title, url: b.url, kind: 'Bookmark' })),
        ...history.map((h) => ({ title: h.title, url: h.url, kind: 'History' })),
      ]
        .filter((item) => !q || item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q))
        .slice(0, 8);

  return (
    <div
      className="fixed inset-0 z-40 bg-[#09090b] px-4 pt-4 pb-6 flex flex-col"
      role="dialog"
      aria-label="Expanded Omnibox"
    >
      <div className="max-w-2xl w-full mx-auto flex flex-col gap-3 flex-1 min-h-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) {
              onSubmit(text.trim());
              onClose();
            }
          }}
          className="vx-panel rounded-lg px-3.5 py-2.5 flex items-center gap-2.5 focus-within:border-white/30"
        >
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search, URL, or >command..."
            className="flex-1 bg-transparent text-[13.5px] text-zinc-100 placeholder-zinc-500 focus:outline-none vx-mono"
          />
          <button
            type="submit"
            aria-label="Go"
            className="vx-btn-primary w-7 h-7 rounded-md flex items-center justify-center shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancel search"
            className="text-zinc-500 hover:text-zinc-100 ml-0.5"
          >
            <X className="w-4 h-4" />
          </button>
        </form>

        <SearchEngineSlider value={activeEngine} onChange={onChangeEngine} compact />

        <div className="flex-1 overflow-y-auto no-scrollbar flex flex-col gap-1">
          {text.trim() && (
            <button
              type="button"
              onClick={() => {
                onSubmit(text.trim());
                onClose();
              }}
              className="vx-panel rounded-lg px-3 py-2.5 flex items-center justify-between text-left hover:border-white/25"
            >
              <span className="text-[12.5px] text-zinc-100 truncate vx-mono">
                {isCommand ? `Run ${text.trim()}` : `Search "${text.trim()}"`}
              </span>
              <span className="vx-mono text-[10px] text-[var(--vyro-accent)] uppercase shrink-0 ml-2">
                {isCommand ? 'CMD' : activeEngine}
              </span>
            </button>
          )}
          {suggestions.map((sug, i) => (
            <button
              key={`${sug.url}-${i}`}
              type="button"
              onClick={() => {
                onSubmit(sug.url);
                onClose();
              }}
              className="vx-panel rounded-lg px-3 py-2 flex items-center justify-between gap-3 text-left hover:border-white/25"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <SiteFavicon url={sug.url} title={sug.title} size={22} />
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-zinc-100 truncate">{sug.title}</p>
                  <p className="vx-mono text-[10.5px] text-zinc-500 truncate">{sug.url}</p>
                </div>
              </div>
              <span className="vx-mono text-[10px] uppercase text-zinc-500 shrink-0">{sug.kind}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* =========================================================
   2. Trimmed Browser Menu + Essential Utilities
========================================================= */
export type MenuSection =
  | 'privacy'
  | 'bookmarks'
  | 'history'
  | 'downloads'
  | 'offline'
  | 'vault'
  | 'accounts'
  | 'agent'
  | 'settings'
  | 'privateTab';

interface BrowserMenuProps {
  open: boolean;
  isDesktopMode: boolean;
  isAndroid: boolean;
  onOpenSection: (section: MenuSection) => void;
  onUtility: (action: BrowserUtilityAction) => void;
  onPanicWipe: () => void;
  onClose: () => void;
}

export const BrowserMenuSheet: React.FC<BrowserMenuProps> = ({
  open,
  isDesktopMode,
  isAndroid,
  onOpenSection,
  onUtility,
  onPanicWipe,
  onClose,
}) => {
  if (!open) return null;

  const primaryTools: Array<{ label: string; icon: React.ComponentType<{ className?: string }>; action: () => void }> = [
    { label: 'Accounts', icon: UserCheck, action: () => onOpenSection('accounts') },
    { label: 'Privacy', icon: Shield, action: () => onOpenSection('privacy') },
    { label: 'Bookmarks', icon: Bookmark, action: () => onOpenSection('bookmarks') },
    { label: 'History', icon: History, action: () => onOpenSection('history') },
    { label: 'Downloads', icon: Download, action: () => onOpenSection('downloads') },
    ...(isAndroid ? [{ label: 'Offline', icon: WifiOff, action: () => onOpenSection('offline') }] : []),
    { label: 'Vault', icon: Lock, action: () => onOpenSection('vault') },
    { label: 'AI / Agent', icon: Bot, action: () => onOpenSection('agent') },
    { label: 'Private Tab', icon: EyeOff, action: () => onOpenSection('privateTab') },
    { label: 'Settings', icon: SettingsIcon, action: () => onOpenSection('settings') },
    { label: 'Clear Data', icon: Trash2, action: onPanicWipe },
  ];

  const utilities: Array<{ label: string; id: BrowserUtilityAction; icon: React.ComponentType<{ className?: string }> }> = [
    { label: 'Reader Mode', id: 'readerMode', icon: BookOpen },
    { label: 'Translate with Google', id: 'translate', icon: Languages },
    { label: 'Find in Page', id: 'findInPage', icon: Search },
    { label: isDesktopMode ? 'Mobile Mode' : 'Desktop Mode', id: 'desktopMode', icon: Monitor },
    { label: 'QR Share', id: 'qrShare', icon: QrCode },
    { label: 'Screenshot', id: 'screenshot', icon: Camera },
    ...(isAndroid ? [{ label: 'Save Offline', id: 'saveOffline' as const, icon: WifiOff }] : []),
    ...(isAndroid ? [{ label: 'Add to Home', id: 'addToHome' as const, icon: Plus }] : []),
    { label: 'Share', id: 'shareSheet', icon: Share2 },
  ];

  return (
    <div
      className="fixed inset-0 z-40 bg-black/75 flex items-end sm:items-center justify-center p-3"
      onClick={onClose}
      role="dialog"
      aria-label="Browser Menu"
    >
      <div
        className="w-full max-w-md vx-panel rounded-xl p-4 max-h-[82vh] overflow-y-auto no-scrollbar flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="vx-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-zinc-100">Menu</span>
          <button type="button" onClick={onClose} aria-label="Close menu" className="text-zinc-500 hover:text-zinc-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {primaryTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.label}
                type="button"
                onClick={() => {
                  onClose();
                  tool.action();
                }}
                className="vx-panel-2 hover:border-white/25 rounded-lg py-2.5 px-2 flex flex-col items-center gap-1.5"
              >
                <Icon className="w-4 h-4 text-zinc-300" />
                <span className="text-[11px] font-medium text-zinc-200 text-center">{tool.label}</span>
              </button>
            );
          })}
        </div>

        <div>
          <span className="vx-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500 block mb-1.5">Utilities</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {utilities.map((util) => {
              const Icon = util.icon;
              return (
                <button
                  key={util.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onUtility(util.id);
                  }}
                  className="vx-panel-2 hover:border-white/25 rounded-lg px-2.5 py-2 flex items-center gap-2 text-left"
                >
                  <Icon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span className="text-[11.5px] text-zinc-200 truncate">{util.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

/* =========================================================
   3. Settings & In-App Updates (GitHub Releases)
========================================================= */
interface SettingsSheetProps {
  open: boolean;
  settings: VyroSettings;
  onUpdate: (patch: Partial<VyroSettings>) => void;
  onClose: () => void;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({ open, settings, onUpdate, onClose }) => {
  const [updateInfo, setUpdateInfo] = useState<ReleaseUpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [lanternResult, setLanternResult] = useState<LanternLaunchResult | null>(null);
  const [lanternBusy, setLanternBusy] = useState(false);
  const [lanternError, setLanternError] = useState('');

  if (!open) return null;

  const checkUpdates = async () => {
    setChecking(true);
    try {
      const res = await window.vyro.updater.checkForUpdates(settings.githubRepo);
      setUpdateInfo(res);
    } finally {
      setChecking(false);
    }
  };

  const openLantern = async () => {
    setLanternBusy(true);
    setLanternError('');
    try {
      const result = await window.vyro.vpn.openLantern();
      setLanternResult(result);
      if (!result.platformSupported) {
        setLanternError('Open Lantern separately on this platform to manage its system VPN.');
      } else if (!result.appInstalled) {
        await window.vyro.system.openExternal?.(result.installUrl);
      }
    } catch (error) {
      setLanternError(error instanceof Error ? error.message : String(error));
    } finally {
      setLanternBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#09090b] overflow-y-auto no-scrollbar px-4 pt-4 pb-8"
      role="region"
      aria-label="Settings"
    >
      <div className="max-w-lg mx-auto flex flex-col gap-3">
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="vx-mono text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-100">Settings</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="vx-panel w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2">
          <span className="vx-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">Default Search Engine</span>
          <SearchEngineSlider value={settings.searchEngine} onChange={(searchEngine) => onUpdate({ searchEngine })} compact />
        </div>

        <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[12.5px] font-medium text-zinc-100">Lantern VPN</span>
              <p className="vx-mono text-[10.5px] text-zinc-500">Companion app · system-wide tunnel</p>
            </div>
            <span className="vx-mono text-[10px] uppercase text-zinc-500">
              {lanternResult?.launchRequested ? 'Launch requested' : 'Not connected'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            Lantern Free has a daily data allowance. Unlimited bandwidth is paid Pro; self-hosting also costs for server
            hosting and bandwidth. When Lantern is connected, it routes device traffic, not only browser tabs.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void openLantern()}
              disabled={lanternBusy}
              className="vx-btn-primary rounded-md px-2.5 py-2 text-[11.5px] font-medium disabled:opacity-40"
            >
              {lanternBusy ? 'Opening...' : 'Open / Install Lantern'}
            </button>
            <button
              type="button"
              onClick={() => void window.vyro.system.openExternal?.('https://lantern.io/pricing')}
              className="vx-panel-2 rounded-md px-2.5 py-2 text-[11.5px] text-zinc-200"
            >
              Lantern plans
            </button>
          </div>
          <p className="text-[10.5px] text-zinc-500">
            VYRO cannot verify Lantern's connection status. Android permits one active VPN app at a time.
          </p>
          {lanternResult?.message && <p className="text-[11px] text-zinc-400">{lanternResult.message}</p>}
          {lanternError && <p role="alert" className="text-[11px] text-red-300 break-words">{lanternError}</p>}
          {!lanternResult?.appInstalled && (
            <button
              type="button"
              onClick={() => void window.vyro.system.openExternal?.('https://lantern.io/download')}
              className="text-left text-[11px] text-[var(--vyro-accent)] hover:underline"
            >
              Get Lantern from the official site
            </button>
          )}
        </div>

        <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2.5">
          <span className="vx-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">Behavior</span>
          <label className="flex items-center justify-between text-[12.5px] text-zinc-200 cursor-pointer gap-3">
            <span>Preserve YouTube session when clearing data</span>
            <input
              type="checkbox"
              checked={settings.preserveYoutubeOnWipe}
              onChange={(e) => onUpdate({ preserveYoutubeOnWipe: e.target.checked })}
              className="accent-[var(--vyro-accent)] w-4 h-4 shrink-0"
            />
          </label>
          <label className="flex items-center justify-between text-[12.5px] text-zinc-200 cursor-pointer gap-3">
            <span>Background audio playback</span>
            <input
              type="checkbox"
              checked={settings.backgroundAudioEnabled}
              onChange={(e) => onUpdate({ backgroundAudioEnabled: e.target.checked })}
              className="accent-[var(--vyro-accent)] w-4 h-4 shrink-0"
            />
          </label>
          <label className="flex items-center justify-between text-[12.5px] text-zinc-200 cursor-pointer gap-3">
            <span>Restore non-private tabs on startup</span>
            <input
              type="checkbox"
              checked={settings.restoreSessionOnStartup}
              onChange={(event) => onUpdate({ restoreSessionOnStartup: event.target.checked })}
              className="accent-[var(--vyro-accent)] h-4 w-4 shrink-0"
            />
          </label>
          <p className="text-[10.5px] text-zinc-500">
            When enabled, non-private page URLs are saved locally so tabs can be restored.
          </p>
        </div>

        <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2">
          <span className="vx-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">Motion</span>
          <div className="grid grid-cols-3 gap-1.5">
            {(['system', 'motion', 'reduce'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onUpdate({ reducedMotionOverride: opt })}
                className={`py-1.5 rounded-md text-[11.5px] font-medium ${
                  settings.reducedMotionOverride === opt ? 'vx-btn-primary' : 'vx-panel-2 text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {opt === 'reduce' ? 'Reduced' : opt === 'motion' ? 'Normal' : 'System'}
              </button>
            ))}
          </div>
        </div>

        <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2.5">
          <span className="vx-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">Appearance & Accessibility</span>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-zinc-200">Accent color</span>
            <div className="flex items-center gap-2">
              {([
                ['mint', '#3ee6c1', 'Mint'],
                ['blue', '#60a5fa', 'Blue'],
                ['violet', '#a78bfa', 'Violet'],
                ['amber', '#fbbf24', 'Amber'],
              ] as const).map(([preset, color, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onUpdate({ accentPreset: preset })}
                  aria-label={`${label} accent`}
                  aria-pressed={settings.accentPreset === preset}
                  className={`h-6 w-6 rounded-full border-2 ${settings.accentPreset === preset ? 'border-white' : 'border-transparent'}`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(['comfortable', 'compact'] as const).map((density) => (
              <button
                key={density}
                type="button"
                onClick={() => onUpdate({ uiDensity: density })}
                aria-pressed={settings.uiDensity === density}
                className={`rounded-md py-1.5 text-[11.5px] capitalize ${
                  settings.uiDensity === density ? 'vx-btn-primary' : 'vx-panel-2 text-zinc-400'
                }`}
              >
                {density}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between gap-3 text-[12px] text-zinc-200">
            <span>High-contrast surfaces</span>
            <input
              type="checkbox"
              checked={settings.highContrast}
              onChange={(event) => onUpdate({ highContrast: event.target.checked })}
              className="accent-[var(--vyro-accent)] h-4 w-4"
            />
          </label>
        </div>

        <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-1">
          <span className="vx-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">Keyboard shortcuts</span>
          <p className="text-[11px] text-zinc-400">Ctrl/⌘+L address bar · Ctrl/⌘+T new tab · Ctrl/⌘+W close tab</p>
          <p className="text-[11px] text-zinc-400">Ctrl/⌘+Shift+T reopen closed tab · Ctrl/⌘+Shift+A tab switcher</p>
        </div>

        <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[12.5px] font-medium text-zinc-100">Updates</span>
              <p className="vx-mono text-[10.5px] text-zinc-500">GitHub Releases API</p>
            </div>
            <button
              type="button"
              onClick={checkUpdates}
              className="vx-btn-primary px-3 py-1.5 rounded-md text-[11.5px] font-medium"
            >
              {checking ? 'Checking...' : 'Check'}
            </button>
          </div>
          <input
            type="text"
            value={settings.githubRepo}
            onChange={(e) => onUpdate({ githubRepo: e.target.value })}
            aria-label="GitHub Repository Slug"
            className="bg-[#09090b] border border-white/10 rounded-md px-2.5 py-1.5 vx-mono text-[11.5px] text-zinc-200 focus:outline-none focus:border-white/25"
          />
          {updateInfo && (
            <div className="vx-panel-2 rounded-md p-2.5 text-[11.5px] flex flex-col gap-1">
              <div className="flex justify-between">
                <span className="text-zinc-100 font-medium vx-mono">{updateInfo.tagName}</span>
                <span className={updateInfo.hasUpdate ? 'text-amber-300' : 'text-[var(--vyro-accent)]'}>
                  {updateInfo.hasUpdate ? 'Update available' : 'Up to date'}
                </span>
              </div>
              <p className="text-zinc-400 line-clamp-3">{updateInfo.releaseNotes}</p>
              {updateInfo.sha256 && <p className="vx-mono text-[10px] text-zinc-500 break-all">SHA-256: {updateInfo.sha256}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* =========================================================
   4. QR Modal, Onboarding, Offline Card
========================================================= */
export const QrShareDialog: React.FC<{ url: string; open: boolean; onClose: () => void }> = ({ url, open, onClose }) => {
  const [svgMarkup, setSvgMarkup] = useState('');
  useEffect(() => {
    if (!open) return;
    QRCode.toDataURL(url, { width: 220, margin: 1 }).then(setSvgMarkup).catch(() => {});
  }, [open, url]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="vx-panel rounded-xl p-5 max-w-xs w-full flex flex-col items-center gap-3 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="vx-mono text-[12px] font-semibold uppercase tracking-wider text-zinc-100">QR Share</span>
        {svgMarkup && <img src={svgMarkup} alt="Page QR Code" className="w-44 h-44 rounded-lg bg-white p-2" />}
        <p className="vx-mono text-[10.5px] text-zinc-500 break-all line-clamp-2">{url}</p>
        <button type="button" onClick={onClose} className="vx-btn-primary w-full py-2 rounded-lg text-[12px] font-medium">
          Done
        </button>
      </div>
    </div>
  );
};

export const OnboardingModal: React.FC<{ open: boolean; onComplete: () => void }> = ({ open, onComplete }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-[#09090b] flex flex-col items-center justify-center p-6 text-center gap-4">
      <ShieldBadge size={52} />
      <h1 className="text-[22px] font-semibold tracking-[0.2em] text-zinc-100">VYRO</h1>
      <p className="text-[13px] text-zinc-400 max-w-xs">
        Minimal precision browser with native ad-free YouTube, Fast-Lane CLI/MCP agent plane, and local encrypted Vault.
      </p>
      <button type="button" onClick={onComplete} className="vx-btn-primary px-6 py-2.5 rounded-lg text-[13px] font-medium">
        Start
      </button>
    </div>
  );
};

export const OfflineStateCard: React.FC<{ onRetry: () => void }> = ({ onRetry }) => (
  <div className="vx-panel rounded-lg p-5 text-center max-w-sm mx-auto my-6">
    <WifiOff className="w-6 h-6 text-zinc-500 mx-auto mb-2" />
    <h3 className="text-[14px] font-medium text-zinc-100">Offline</h3>
    <p className="text-[12px] text-zinc-500 mt-1">No network connection detected.</p>
    <button type="button" onClick={onRetry} className="vx-btn-primary mt-3 px-4 py-1.5 rounded-md text-[12px] font-medium">
      Retry
    </button>
  </div>
);

/* =========================================================
   5. Google & GitHub Account Sign-In Sheet
========================================================= */
interface AccountsSheetProps {
  open: boolean;
  auth: AuthAccountStatus;
  onSignIn: (provider: 'google' | 'github') => Promise<void>;
  onSignOut: (provider: 'google' | 'github') => Promise<void>;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

export const AccountsSheet: React.FC<AccountsSheetProps> = ({
  open,
  auth,
  onSignIn,
  onSignOut,
  onRefresh,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-3"
      role="dialog"
      aria-label="Accounts & Sign In"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm vx-panel rounded-xl p-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="vx-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-zinc-100">
            Accounts
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              className="vx-panel-2 px-2 py-1 rounded-md vx-mono text-[10px] text-zinc-300 hover:text-zinc-100"
            >
              Sync
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Accounts"
              className="vx-panel-2 w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Google Account */}
        <div className="vx-panel-2 rounded-lg p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-medium text-zinc-100">Google</span>
              {auth.googleSignedIn && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--vyro-accent)]" />}
            </div>
            <p className="vx-mono text-[10.5px] text-zinc-400 truncate">
              {auth.googleSignedIn ? 'Session active (YouTube / Google)' : 'Not signed in'}
            </p>
          </div>
          {auth.googleSignedIn ? (
            <button
              type="button"
              onClick={() => onSignOut('google')}
              className="vx-panel px-2.5 py-1.5 rounded-md text-[11px] text-zinc-300 hover:text-rose-300 flex items-center gap-1 shrink-0"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                void onSignIn('google');
              }}
              className="vx-btn-primary px-3 py-1.5 rounded-md text-[11.5px] font-medium shrink-0"
            >
              Sign in
            </button>
          )}
        </div>

        {/* GitHub Account */}
        <div className="vx-panel-2 rounded-lg p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-medium text-zinc-100">GitHub</span>
              {auth.githubSignedIn && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--vyro-accent)]" />}
            </div>
            <p className="vx-mono text-[10.5px] text-zinc-400 truncate">
              {auth.githubSignedIn ? `Signed in${auth.githubUser ? ` as @${auth.githubUser}` : ''}` : 'Not signed in'}
            </p>
          </div>
          {auth.githubSignedIn ? (
            <button
              type="button"
              onClick={() => onSignOut('github')}
              className="vx-panel px-2.5 py-1.5 rounded-md text-[11px] text-zinc-300 hover:text-rose-300 flex items-center gap-1 shrink-0"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                void onSignIn('github');
              }}
              className="vx-btn-primary px-3 py-1.5 rounded-md text-[11.5px] font-medium shrink-0"
            >
              Sign in
            </button>
          )}
        </div>

        <p className="vx-mono text-[10px] text-zinc-500">
          OAuth popups & cookies stay preserved. If Google flags an embedded session, open in your system browser:
        </p>
        <button
          type="button"
          onClick={() => window.vyro?.system?.openExternal?.('https://accounts.google.com/')}
          className="vx-panel-2 hover:border-white/25 w-full py-1.5 rounded-md vx-mono text-[10.5px] text-zinc-300"
        >
          Open Google Sign-In in System Browser
        </button>
      </div>
    </div>
  );
};
