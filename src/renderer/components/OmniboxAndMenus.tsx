import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Camera,
  Download,
  EyeOff,
  FileText,
  Flame,
  History,
  Lock,
  Monitor,
  PictureInPicture2,
  QrCode,
  Search,
  Settings as SettingsIcon,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  SplitSquareVertical,
  Video,
  Volume2,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type {
  BookmarkItem,
  BrowserUtilityAction,
  HistoryEntry,
  ReleaseUpdateInfo,
  SearchEngineId,
  VyroSettings,
} from '../../shared/types';
import { PlasmaOrb3D } from './VyroLogo';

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

const ENGINES: Array<{ id: SearchEngineId; label: string }> = [
  { id: 'duckduckgo', label: 'DuckDuckGo' },
  { id: 'startpage', label: 'Startpage' },
  { id: 'brave', label: 'Brave' },
  { id: 'google', label: 'Google' },
  { id: 'youtube', label: 'YouTube' },
];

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
  const suggestions = [
    ...bookmarks.map((b) => ({ title: b.title, url: b.url, kind: 'Bookmark' })),
    ...history.map((h) => ({ title: h.title, url: h.url, kind: 'History' })),
  ]
    .filter((item) => !q || item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q))
    .slice(0, 6);

  return (
    <div
      className="fixed inset-0 z-40 bg-[#000000]/96 backdrop-blur-3xl px-4 pt-4 pb-6 flex flex-col gap-3"
      role="dialog"
      aria-label="Expanded Omnibox"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) {
            onSubmit(text.trim());
            onClose();
          }
        }}
        className="chrome-glass chrome-glass-prism rounded-full px-4 py-2.5 flex items-center gap-2.5"
      >
        <Search className="w-4 h-4 text-cyan-200 shrink-0" />
        <input
          type="text"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search privately or enter URL..."
          className="flex-1 bg-transparent text-[14px] text-white placeholder-[#8E8E93] focus:outline-none"
        />
        <button type="submit" aria-label="Go" className="chrome-pill-button w-7 h-7 rounded-full flex items-center justify-center">
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel search"
          className="text-zinc-400 hover:text-white ml-1"
        >
          <X className="w-4 h-4" />
        </button>
      </form>

      {/* Search Engine Selector */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        {ENGINES.map((eng) => (
          <button
            key={eng.id}
            type="button"
            onClick={() => onChangeEngine(eng.id)}
            className={`st-action-3d px-3 py-1.5 rounded-full text-[12px] font-medium shrink-0 ${
              activeEngine === eng.id ? 'chrome-pill-button font-semibold' : 'chrome-glass text-zinc-300'
            }`}
          >
            {eng.label}
          </button>
        ))}
      </div>

      {/* Suggestions */}
      <div className="flex-1 overflow-y-auto no-scrollbar flex flex-col gap-1.5">
        {text.trim() && (
          <button
            type="button"
            onClick={() => {
              onSubmit(text.trim());
              onClose();
            }}
            className="st-action-3d chrome-glass rounded-xl px-3.5 py-2.5 flex items-center justify-between text-left"
          >
            <span className="text-[13px] text-white truncate">Search &ldquo;{text.trim()}&rdquo;</span>
            <span className="text-[11px] text-cyan-200 uppercase">{activeEngine}</span>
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
            className="st-action-3d chrome-glass rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-left"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-white truncate">{sug.title}</p>
              <p className="text-[11px] text-[#8E8E93] truncate">{sug.url}</p>
            </div>
            <span className="text-[10px] uppercase tracking-wider text-zinc-400 shrink-0">{sug.kind}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

/* =========================================================
   2. Browser Menu / Tool Center + Quick Utilities
========================================================= */
interface BrowserMenuProps {
  open: boolean;
  isDesktopMode: boolean;
  onOpenSection: (section: 'privacy' | 'bookmarks' | 'history' | 'downloads' | 'vault' | 'pdf' | 'video' | 'dj' | 'split' | 'settings' | 'privateTab') => void;
  onUtility: (action: BrowserUtilityAction) => void;
  onPanicWipe: () => void;
  onClose: () => void;
}

export const BrowserMenuSheet: React.FC<BrowserMenuProps> = ({
  open,
  isDesktopMode,
  onOpenSection,
  onUtility,
  onPanicWipe,
  onClose,
}) => {
  if (!open) return null;

  const primaryTools = [
    { label: 'Privacy Center', icon: Shield, action: () => onOpenSection('privacy') },
    { label: 'PDF Studio', icon: FileText, action: () => onOpenSection('pdf') },
    { label: 'Biometric Vault', icon: Lock, action: () => onOpenSection('vault') },
    { label: 'YouTube DJ', icon: Sparkles, action: () => onOpenSection('dj') },
    { label: 'Fixed Video', icon: Video, action: () => onOpenSection('video') },
    { label: 'Bookmarks', icon: Bookmark, action: () => onOpenSection('bookmarks') },
    { label: 'History', icon: History, action: () => onOpenSection('history') },
    { label: 'Downloads', icon: Download, action: () => onOpenSection('downloads') },
    { label: 'Split Screen', icon: SplitSquareVertical, action: () => onOpenSection('split') },
    { label: 'Private Tab', icon: EyeOff, action: () => onOpenSection('privateTab') },
    { label: 'Settings', icon: SettingsIcon, action: () => onOpenSection('settings') },
    { label: 'Panic Wipe', icon: Flame, action: onPanicWipe },
  ];

  const utilities: Array<{ label: string; id: BrowserUtilityAction; icon: React.ComponentType<{ className?: string }> }> = [
    { label: 'Reader Mode', id: 'readerMode', icon: BookOpen },
    { label: 'Find in Page', id: 'findInPage', icon: Search },
    { label: isDesktopMode ? 'Mobile Site' : 'Desktop Mode', id: 'desktopMode', icon: Monitor },
    { label: 'Element Zap', id: 'elementZap', icon: Zap },
    { label: 'Tilt Veil', id: 'tiltVeil', icon: Smartphone },
    { label: 'Privacy Veil', id: 'privacyVeil', icon: EyeOff },
    { label: 'PiP Mode', id: 'pipMode', icon: PictureInPicture2 },
    { label: 'QR Share', id: 'qrShare', icon: QrCode },
    { label: 'Screenshot', id: 'screenshot', icon: Camera },
    { label: 'Share Sheet', id: 'shareSheet', icon: Share2 },
  ];

  return (
    <div
      className="fixed inset-0 z-40 bg-black/70 backdrop-blur-md flex items-end justify-center p-3"
      onClick={onClose}
      role="dialog"
      aria-label="Browser Menu and Quick Utilities"
    >
      <div
        className="w-full max-w-lg chrome-glass chrome-glass-prism rounded-[26px] p-4 max-h-[84vh] overflow-y-auto no-scrollbar flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <span className="font-display text-[14px] font-bold tracking-[0.2em] text-white">VYRO TOOL CENTER</span>
          <button type="button" onClick={onClose} aria-label="Close menu" className="text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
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
                className="st-action-3d bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 rounded-2xl py-3 px-2 flex flex-col items-center gap-1.5"
              >
                <Icon className="w-4 h-4 text-zinc-200" />
                <span className="text-[11px] font-medium text-zinc-200 text-center">{tool.label}</span>
              </button>
            );
          })}
        </div>

        <div>
          <span className="text-[11px] uppercase tracking-wider text-[#8E8E93] block mb-2">Quick Utilities</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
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
                  className="st-action-3d bg-white/[0.03] border border-white/10 rounded-xl px-3 py-2 flex items-center gap-2 text-left"
                >
                  <Icon className="w-3.5 h-3.5 text-cyan-200 shrink-0" />
                  <span className="text-[12px] text-zinc-200 truncate">{util.label}</span>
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

  return (
    <div
      className="fixed inset-0 z-40 bg-[#000000]/96 backdrop-blur-3xl overflow-y-auto no-scrollbar px-4 pt-4 pb-8"
      role="region"
      aria-label="Settings"
    >
      <div className="max-w-lg mx-auto flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="font-display text-[17px] font-bold tracking-[0.2em] text-white">SETTINGS</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="st-action-3d chrome-glass w-9 h-9 rounded-full flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Media & Hardware Controls */}
        <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-3">
          <span className="text-[11px] uppercase tracking-wider text-[#8E8E93]">Media & Hardware</span>
          <label className="flex items-center justify-between text-[13px] text-zinc-200 cursor-pointer">
            <span className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-cyan-200" />
              <span>Double-Click Volume Next/Prev Track</span>
            </span>
            <input
              type="checkbox"
              checked={settings.doubleClickVolumeTrackSkip}
              onChange={(e) => onUpdate({ doubleClickVolumeTrackSkip: e.target.checked })}
              className="accent-cyan-200 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between text-[13px] text-zinc-200 cursor-pointer">
            <span>Preserve YouTube Session on Panic Wipe</span>
            <input
              type="checkbox"
              checked={settings.preserveYoutubeOnWipe}
              onChange={(e) => onUpdate({ preserveYoutubeOnWipe: e.target.checked })}
              className="accent-cyan-200 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between text-[13px] text-zinc-200 cursor-pointer">
            <span>Show Floating Headphones Pill</span>
            <input
              type="checkbox"
              checked={settings.showFloatingHeadphones}
              onChange={(e) => onUpdate({ showFloatingHeadphones: e.target.checked })}
              className="accent-cyan-200 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between text-[13px] text-zinc-200 cursor-pointer">
            <span>Show Floating Tab Bubble</span>
            <input
              type="checkbox"
              checked={settings.showFloatingTabBubble}
              onChange={(e) => onUpdate({ showFloatingTabBubble: e.target.checked })}
              className="accent-cyan-200 w-4 h-4"
            />
          </label>
        </div>

        {/* Appearance & Reduced Motion */}
        <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-2.5">
          <span className="text-[11px] uppercase tracking-wider text-[#8E8E93]">Appearance Â· Apple iOS Liquid Glass</span>
          <div className="grid grid-cols-3 gap-2">
            {(['system', 'motion', 'reduce'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onUpdate({ reducedMotionOverride: opt })}
                className={`st-action-3d py-2 rounded-xl text-[12px] capitalize ${
                  settings.reducedMotionOverride === opt ? 'chrome-pill-button font-semibold' : 'bg-white/5 text-zinc-300'
                }`}
              >
                {opt === 'reduce' ? 'Reduced Motion' : opt === 'motion' ? 'Full 3D' : 'System Motion'}
              </button>
            ))}
          </div>
        </div>

        {/* In-App Updates via GitHub Releases */}
        <div className="chrome-glass chrome-glass-prism rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[13px] font-semibold text-white">In-App Updates</span>
              <p className="text-[11px] text-[#8E8E93]">GitHub Releases API Â· Semantic Checksum</p>
            </div>
            <button
              type="button"
              onClick={checkUpdates}
              className="st-action-3d chrome-pill-button px-3 py-1.5 rounded-full text-[12px] font-semibold"
            >
              {checking ? 'Checking...' : 'Check Releases'}
            </button>
          </div>
          <input
            type="text"
            value={settings.githubRepo}
            onChange={(e) => onUpdate({ githubRepo: e.target.value })}
            aria-label="GitHub Repository Slug"
            className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-[12px] text-zinc-200"
          />
          {updateInfo && (
            <div className="bg-white/[0.04] rounded-xl p-3 text-[12px] flex flex-col gap-1">
              <div className="flex justify-between">
                <span className="text-white font-semibold">Latest: {updateInfo.tagName}</span>
                <span className={updateInfo.hasUpdate ? 'text-cyan-200' : 'text-emerald-300'}>
                  {updateInfo.hasUpdate ? 'Update Available' : 'Up to Date'}
                </span>
              </div>
              <p className="text-[#8E8E93] line-clamp-3">{updateInfo.releaseNotes}</p>
              {updateInfo.sha256 && <p className="text-[10px] text-zinc-400 break-all">SHA-256: {updateInfo.sha256}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* =========================================================
   4. QR Modal + Onboarding / Error / Offline States
========================================================= */
export const QrShareDialog: React.FC<{ url: string; open: boolean; onClose: () => void }> = ({ url, open, onClose }) => {
  const [svgMarkup, setSvgMarkup] = useState('');
  useEffect(() => {
    if (!open) return;
    QRCode.toDataURL(url, { width: 220, margin: 1 }).then(setSvgMarkup).catch(() => {});
  }, [open, url]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="chrome-glass chrome-glass-prism rounded-[24px] p-5 max-w-xs w-full flex flex-col items-center gap-3 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="font-display text-[15px] font-semibold text-white">QR Share</span>
        {svgMarkup && <img src={svgMarkup} alt="Page QR Code" className="w-44 h-44 rounded-xl bg-white p-2" />}
        <p className="text-[11px] text-[#8E8E93] break-all line-clamp-2">{url}</p>
        <button type="button" onClick={onClose} className="st-action-3d chrome-pill-button w-full py-2 rounded-full text-[12px] font-semibold">
          Done
        </button>
      </div>
    </div>
  );
};

export const OnboardingModal: React.FC<{ open: boolean; onComplete: () => void }> = ({ open, onComplete }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col items-center justify-center p-6 text-center">
      <PlasmaOrb3D size={96} />
      <h1 className="font-display text-[26px] font-bold tracking-[0.22em] text-white mt-6">VYRO</h1>
      <p className="text-[14px] text-[#D4D4D8] max-w-xs mt-2">
        Apple iOS Liquid Glass privacy engine. Ad-free native YouTube Music Deck, AES-256 Vault, and encrypted DoH browsing.
      </p>
      <div className="w-24 h-[2px] pastel-rgb-bar rounded-full my-5" />
      <button
        type="button"
        onClick={onComplete}
        className="st-action-3d chrome-pill-button px-8 py-3 rounded-full text-[14px] font-semibold"
      >
        Start Browsing Privately
      </button>
    </div>
  );
};

export const OfflineStateCard: React.FC<{ onRetry: () => void }> = ({ onRetry }) => (
  <div className="chrome-glass rounded-2xl p-6 text-center max-w-sm mx-auto my-8">
    <WifiOff className="w-8 h-8 text-zinc-400 mx-auto mb-2" />
    <h3 className="font-display text-[16px] font-semibold text-white">You Are Offline</h3>
    <p className="text-[12px] text-[#8E8E93] mt-1">Check your network or open saved items from Offline Archive.</p>
    <button
      type="button"
      onClick={onRetry}
      className="st-action-3d chrome-pill-button mt-4 px-5 py-2 rounded-full text-[12px] font-semibold"
    >
      Retry Connection
    </button>
  </div>
);
