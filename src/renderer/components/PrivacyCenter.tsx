import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Camera,
  CheckCircle2,
  GlobeLock,
  MapPin,
  Mic,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DohProvider,
  PermissionDecision,
  PermissionKind,
  PrivacyStats,
  SitePermissions,
  YouTubeShieldDiagnostics,
} from '../../shared/types';
import { ShieldBadge } from './VyroLogo';
import { SiteFavicon } from './SiteFavicon';

interface PrivacyCenterProps {
  open: boolean;
  currentDomain: string;
  stats: PrivacyStats;
  diagnostics: YouTubeShieldDiagnostics | null;
  onToggleGlobal: (enabled: boolean) => void;
  onSetException: (domain: string, paused: boolean) => void;
  onChangeDoh: (provider: DohProvider) => void;
  onUpdateLists: () => Promise<void>;
  onPanicWipe: () => void;
  onClose: () => void;
}

const DOH_OPTIONS: Array<{ id: DohProvider; label: string }> = [
  { id: 'cloudflare', label: 'Cloudflare' },
  { id: 'quad9', label: 'Quad9' },
  { id: 'adguard', label: 'AdGuard' },
  { id: 'system', label: 'System DNS' },
];

export const PrivacyCenter: React.FC<PrivacyCenterProps> = ({
  open,
  currentDomain,
  stats,
  diagnostics,
  onToggleGlobal,
  onSetException,
  onChangeDoh,
  onUpdateLists,
  onPanicWipe,
  onClose,
}) => {
  const [tab, setTab] = useState<'shields' | 'permissions'>('shields');
  const [updatingLists, setUpdatingLists] = useState(false);
  const [clearedNote, setClearedNote] = useState(false);
  const [perms, setPerms] = useState<SitePermissions>({
    domain: currentDomain,
    camera: 'ask',
    microphone: 'ask',
    location: 'ask',
    notifications: 'ask',
  });

  useEffect(() => {
    if (!open || !window.vyro) return;
    window.vyro.privacy.getSitePermissions(currentDomain).then(setPerms).catch(() => {});
  }, [open, currentDomain]);

  if (!open) return null;

  const sitePaused = stats.exceptions.some((e) => e.domain === currentDomain && e.shieldsPaused);
  const shieldPaused = !stats.globalShieldsEnabled || sitePaused;
  const filterErrorCount = (diagnostics?.activeLists ?? stats.filterLists).reduce((sum, l) => sum + (l.errors ?? 0), 0);
  const isAndroid = window.vyro.system.getPlatform() === 'android';

  const handlePermissionChange = async (kind: PermissionKind, decision: PermissionDecision) => {
    const next = await window.vyro.privacy.setSitePermission(currentDomain, kind, decision);
    setPerms(next);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#09090b] overflow-y-auto no-scrollbar px-4 pt-4 pb-8"
      role="region"
      aria-label="Privacy Center and Permissions"
    >
      <div className="max-w-lg mx-auto flex flex-col gap-3">
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="vx-mono text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-100">Privacy</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Privacy Center"
            className="vx-panel w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="vx-panel rounded-lg p-0.5 grid grid-cols-2">
          <button
            type="button"
            onClick={() => setTab('shields')}
            className={`py-1.5 rounded-md text-[12px] font-medium ${
              tab === 'shields' ? 'bg-zinc-100 text-[#09090b]' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Shield & YouTube
          </button>
          <button
            type="button"
            onClick={() => setTab('permissions')}
            className={`py-1.5 rounded-md text-[12px] font-medium ${
              tab === 'permissions' ? 'bg-zinc-100 text-[#09090b]' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Site Permissions
          </button>
        </div>

        {tab === 'shields' ? (
          <>
            <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <ShieldBadge size={44} paused={shieldPaused} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="vx-mono text-[10px] uppercase tracking-[0.1em] text-zinc-500">Global Shield</span>
                    <button
                      type="button"
                      aria-label="Toggle Global Shield"
                      onClick={() => onToggleGlobal(!stats.globalShieldsEnabled)}
                      className={`px-2.5 py-0.5 rounded-md border vx-mono text-[10.5px] font-medium ${
                        stats.globalShieldsEnabled
                          ? 'bg-[var(--vyro-accent)]/10 border-[var(--vyro-accent)]/35 text-[var(--vyro-accent)]'
                          : 'bg-amber-500/10 border-amber-400/35 text-amber-300'
                      }`}
                    >
                      {stats.globalShieldsEnabled ? 'ON' : 'PAUSED'}
                    </button>
                  </div>
                  <p className="text-[19px] font-semibold text-zinc-100 vx-mono mt-0.5">
                    {stats.totalBlocked.toLocaleString()} Blocked
                  </p>
                  <p className="vx-mono text-[10.5px] text-zinc-500">
                    {(stats.dataSavedKb / 1024).toFixed(1)} MB saved
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-2.5 text-center vx-mono">
                <div>
                  <span className="block text-[14px] font-semibold text-zinc-100">{stats.adsBlocked}</span>
                  <span className="text-[10px] text-zinc-500">ADS</span>
                </div>
                <div>
                  <span className="block text-[14px] font-semibold text-zinc-100">{stats.trackersBlocked}</span>
                  <span className="text-[10px] text-zinc-500">TRACKERS</span>
                </div>
                <div>
                  <span className="block text-[14px] font-semibold text-zinc-100">{stats.scriptsBlocked}</span>
                  <span className="text-[10px] text-zinc-500">SCRIPTS</span>
                </div>
              </div>

              {currentDomain !== 'vyro.local' && (
                <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
                  <span className="vx-mono text-[11.5px] text-zinc-300 truncate">{currentDomain}</span>
                  <button
                    type="button"
                    onClick={() => onSetException(currentDomain, !sitePaused)}
                    className={`px-2.5 py-1 rounded-md border vx-mono text-[10.5px] ${
                      sitePaused
                        ? 'bg-amber-500/10 border-amber-400/35 text-amber-300'
                        : 'bg-[#18181b] border-white/15 text-[var(--vyro-accent)]'
                    }`}
                  >
                    {sitePaused ? 'Paused' : 'Protected'}
                  </button>
                </div>
              )}
            </div>

            <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-zinc-100 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[var(--vyro-accent)]" />
                  <span>YouTube Shield Diagnostics</span>
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    setUpdatingLists(true);
                    await onUpdateLists();
                    setUpdatingLists(false);
                  }}
                  className="vx-mono text-[10.5px] text-zinc-300 hover:text-zinc-100 flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${updatingLists ? 'animate-spin' : ''}`} />
                  <span>Update</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11.5px] vx-mono">
                <div className="vx-panel-2 rounded-md p-2">
                  <span className="text-zinc-500 block text-[10px]">PLAYER</span>
                  <span className="text-zinc-100">{diagnostics?.nativeModeIntact ? 'Native YT' : 'Standby'}</span>
                </div>
                <div className="vx-panel-2 rounded-md p-2">
                  <span className="text-zinc-500 block text-[10px]">MEDIA</span>
                  <span className={diagnostics?.googleVideoMediaAllowed === false ? 'text-amber-300' : 'text-[var(--vyro-accent)]'}>
                    {diagnostics?.googleVideoMediaAllowed === false ? 'Check Rules' : 'Allowed'}
                  </span>
                </div>
                <div className="vx-panel-2 rounded-md p-2">
                  <span className="text-zinc-500 block text-[10px]">YT ADS</span>
                  <span className="text-zinc-100">
                    {diagnostics?.blockedYoutubeAds ?? 0} · {diagnostics?.lastSkipLatencyMs ?? 0}ms
                  </span>
                </div>
                <div className="vx-panel-2 rounded-md p-2">
                  <span className="text-zinc-500 block text-[10px]">FILTER ERRORS</span>
                  <span className={filterErrorCount > 0 ? 'text-amber-300' : 'text-zinc-100'}>
                    {filterErrorCount}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1 border-t border-white/10 pt-2">
                {stats.filterLists.map((list) => (
                  <div key={list.id} className="flex items-center justify-between text-[11px] vx-mono">
                    <span className="text-zinc-300 flex items-center gap-1.5 truncate">
                      <CheckCircle2 className="w-3 h-3 text-[var(--vyro-accent)] shrink-0" />
                      <span className="truncate">{list.name}</span>
                    </span>
                    <span className="text-zinc-500 shrink-0">{list.ruleCount.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-2.5">
              <span className="text-[12.5px] font-medium text-zinc-100 flex items-center gap-1.5">
                <GlobeLock className="w-3.5 h-3.5 text-zinc-400" />
                <span>DNS-over-HTTPS</span>
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {DOH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeDoh(opt.id)}
                    className={`py-1.5 px-2 rounded-md text-[11.5px] font-medium ${
                      stats.dohProvider === opt.id ? 'vx-btn-primary' : 'vx-panel-2 text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onPanicWipe}
                className="mt-1 py-2 rounded-md bg-rose-500/10 border border-rose-400/30 text-rose-300 text-[12px] font-medium flex items-center justify-center gap-1.5 hover:bg-rose-500/20"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Session Data</span>
              </button>
            </div>
          </>
        ) : (
          <div className="vx-panel rounded-lg p-3.5 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5 gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <SiteFavicon
                  url={currentDomain === 'vyro.local' ? 'vyro://home' : `https://${currentDomain}`}
                  title={currentDomain}
                  size={28}
                />
                <div className="min-w-0">
                  <span className="vx-mono text-[10px] uppercase text-zinc-500">Origin</span>
                  <h3 className="vx-mono text-[13px] font-medium text-zinc-100 truncate">{currentDomain}</h3>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-[#18181b] border border-white/10 vx-mono text-[10.5px] text-[var(--vyro-accent)] flex items-center gap-1 shrink-0">
                {currentDomain === 'vyro.local' || stats.globalShieldsEnabled ? (
                  <ShieldCheck className="w-3 h-3" />
                ) : (
                  <ShieldAlert className="w-3 h-3 text-amber-300" />
                )}
                <span>{currentDomain === 'vyro.local' ? 'LOCAL' : 'HTTPS'}</span>
              </span>
            </div>

            {(
              [
                { kind: 'camera', label: 'Camera', icon: Camera },
                { kind: 'microphone', label: 'Microphone', icon: Mic },
                { kind: 'location', label: 'Location', icon: MapPin },
                { kind: 'notifications', label: 'Notifications', icon: Bell },
              ] as const
            )
              .filter(({ kind }) => !(isAndroid && kind === 'notifications'))
              .map(({ kind, label, icon: Icon }) => (
              <div key={kind} className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-zinc-200 flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5 text-zinc-500" />
                  <span>{label}</span>
                </span>
                <div className="flex gap-1">
                  {(['ask', 'allow', 'deny'] as PermissionDecision[]).map((dec) => (
                    <button
                      key={dec}
                      type="button"
                      onClick={() => handlePermissionChange(kind, dec)}
                      className={`px-2 py-1 rounded-md text-[11px] capitalize ${
                        perms[kind] === dec ? 'vx-btn-primary font-medium' : 'vx-panel-2 text-zinc-400'
                      }`}
                    >
                      {dec}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {isAndroid && (
              <p className="text-[10.5px] text-zinc-500">
                Web push notifications are not supported by Android WebView.
              </p>
            )}

            <button
              type="button"
              onClick={async () => {
                await window.vyro.privacy.clearSiteData(currentDomain);
                setClearedNote(true);
                setTimeout(() => setClearedNote(false), 2000);
              }}
              className="mt-1 py-2 rounded-md vx-panel-2 text-rose-300 text-[12px] font-medium flex items-center justify-center gap-1.5 hover:border-rose-400/30"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{clearedNote ? `Cleared ${currentDomain}` : 'Clear Cookies & Site Storage'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
