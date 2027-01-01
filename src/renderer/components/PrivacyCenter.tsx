import React, { useEffect, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Flame,
  GlobeLock,
  MapPin,
  Mic,
  Bell,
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
import { PlasmaOrb3D } from './VyroLogo';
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
  { id: 'cloudflare', label: 'Cloudflare 1.1.1.1' },
  { id: 'quad9', label: 'Quad9 Secure' },
  { id: 'adguard', label: 'AdGuard DoH' },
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
  const orbPaused = !stats.globalShieldsEnabled || sitePaused;
  const filterErrorCount = (diagnostics?.activeLists ?? stats.filterLists).reduce((sum, l) => sum + (l.errors ?? 0), 0);

  const handlePermissionChange = async (kind: PermissionKind, decision: PermissionDecision) => {
    const next = await window.vyro.privacy.setSitePermission(currentDomain, kind, decision);
    setPerms(next);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#000000]/96 backdrop-blur-3xl overflow-y-auto no-scrollbar px-4 pt-4 pb-8"
      role="region"
      aria-label="Privacy Center and Permissions"
    >
      <div className="max-w-lg mx-auto flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="font-display text-[17px] font-bold tracking-[0.2em] text-white">PRIVACY CENTER</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Privacy Center"
            className="st-action-3d chrome-glass w-9 h-9 rounded-full flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-nav */}
        <div className="chrome-glass rounded-full p-1 grid grid-cols-2">
          <button
            type="button"
            onClick={() => setTab('shields')}
            className={`st-action-3d py-1.5 rounded-full text-[12px] font-semibold ${
              tab === 'shields' ? 'bg-white/15 text-white' : 'text-[#8E8E93]'
            }`}
          >
            Plasma Shield & YT
          </button>
          <button
            type="button"
            onClick={() => setTab('permissions')}
            className={`st-action-3d py-1.5 rounded-full text-[12px] font-semibold ${
              tab === 'permissions' ? 'bg-white/15 text-white' : 'text-[#8E8E93]'
            }`}
          >
            Security & Permissions
          </button>
        </div>

        {tab === 'shields' ? (
          <>
            {/* 3D Plasma Orb Hero */}
            <div className="chrome-glass chrome-glass-prism rounded-[22px] p-4 flex flex-col gap-4">
              <div className="flex items-center gap-4">
                <PlasmaOrb3D size={72} paused={orbPaused} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-wider text-[#8E8E93]">Plasma Shield</span>
                    <button
                      type="button"
                      onClick={() => onToggleGlobal(!stats.globalShieldsEnabled)}
                      className={`st-action-3d px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        stats.globalShieldsEnabled
                          ? 'bg-cyan-300/15 text-cyan-200'
                          : 'bg-amber-400/20 text-amber-300'
                      }`}
                    >
                      {stats.globalShieldsEnabled ? 'Active' : 'Paused (Amber)'}
                    </button>
                  </div>
                  <p className="font-display text-[22px] font-bold text-white tabular-nums mt-0.5">
                    {stats.totalBlocked.toLocaleString()} Blocked
                  </p>
                  <p className="text-[12px] text-[#8E8E93] tabular-nums">
                    {(stats.dataSavedKb / 1024).toFixed(1)} MB bandwidth saved
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-center">
                <div>
                  <span className="block font-display text-[16px] font-semibold text-white tabular-nums">
                    {stats.adsBlocked}
                  </span>
                  <span className="text-[11px] text-[#8E8E93]">Ads</span>
                </div>
                <div>
                  <span className="block font-display text-[16px] font-semibold text-white tabular-nums">
                    {stats.trackersBlocked}
                  </span>
                  <span className="text-[11px] text-[#8E8E93]">Trackers</span>
                </div>
                <div>
                  <span className="block font-display text-[16px] font-semibold text-white tabular-nums">
                    {stats.scriptsBlocked}
                  </span>
                  <span className="text-[11px] text-[#8E8E93]">Scripts</span>
                </div>
              </div>

              {currentDomain !== 'vyro.local' && (
                <div className="flex items-center justify-between border-t border-white/10 pt-3">
                  <span className="text-[12px] text-zinc-300 truncate">Shields on {currentDomain}</span>
                  <button
                    type="button"
                    onClick={() => onSetException(currentDomain, !sitePaused)}
                    className={`st-action-3d px-3 py-1 rounded-full text-[11px] font-semibold ${
                      sitePaused ? 'bg-amber-400/20 text-amber-200' : 'bg-white/10 text-cyan-200'
                    }`}
                  >
                    {sitePaused ? 'Paused on Site' : 'Protected'}
                  </button>
                </div>
              )}
            </div>

            {/* YouTube Shield Diagnostics Panel */}
            <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-white flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-300" />
                  <span>YouTube Shield Diagnostics</span>
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    setUpdatingLists(true);
                    await onUpdateLists();
                    setUpdatingLists(false);
                  }}
                  className="st-action-3d text-[11px] text-cyan-200 flex items-center gap-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${updatingLists ? 'animate-spin' : ''}`} />
                  <span>Update Lists</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[12px]">
                <div className="bg-white/[0.04] rounded-xl p-2.5">
                  <span className="text-[#8E8E93] block text-[11px]">Native Player</span>
                  <span className="text-emerald-300 font-semibold">
                    {diagnostics?.nativeModeIntact ? 'Official youtube.com' : 'Standby'}
                  </span>
                </div>
                <div className="bg-white/[0.04] rounded-xl p-2.5">
                  <span className="text-[#8E8E93] block text-[11px]">Media Chunks</span>
                  <span className={`font-semibold ${diagnostics?.googleVideoMediaAllowed === false ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {diagnostics?.googleVideoMediaAllowed === false ? 'Check Rules' : 'googlevideo Allowed'}
                  </span>
                </div>
                <div className="bg-white/[0.04] rounded-xl p-2.5">
                  <span className="text-[#8E8E93] block text-[11px]">YT Ads Blocked</span>
                  <span className="text-white font-semibold tabular-nums">
                    {diagnostics?.blockedYoutubeAds ?? 0} · {diagnostics?.lastSkipLatencyMs ?? 0} ms
                  </span>
                </div>
                <div className="bg-white/[0.04] rounded-xl p-2.5">
                  <span className="text-[#8E8E93] block text-[11px]">Filter Errors</span>
                  <span className={`font-semibold tabular-nums ${filterErrorCount > 0 ? 'text-amber-300' : 'text-white'}`}>
                    {filterErrorCount} Errors
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 border-t border-white/10 pt-2.5">
                {stats.filterLists.map((list) => (
                  <div key={list.id} className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-cyan-200" />
                      <span>{list.name}</span>
                    </span>
                    <span className="text-[#8E8E93] tabular-nums">{list.ruleCount.toLocaleString()} rules</span>
                  </div>
                ))}
              </div>
            </div>

            {/* DoH DNS & Panic Wipe */}
            <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-3">
              <span className="text-[13px] font-semibold text-white flex items-center gap-2">
                <GlobeLock className="w-4 h-4 text-cyan-200" />
                <span>DNS-over-HTTPS (DoH)</span>
              </span>
              <div className="grid grid-cols-2 gap-2">
                {DOH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeDoh(opt.id)}
                    className={`st-action-3d py-2 px-3 rounded-xl text-[12px] font-medium text-left ${
                      stats.dohProvider === opt.id ? 'chrome-pill-button font-semibold' : 'bg-white/5 text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onPanicWipe}
                className="st-action-3d mt-1 py-2.5 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-200 text-[13px] font-semibold flex items-center justify-center gap-2"
              >
                <Flame className="w-4 h-4" />
                <span>Fire Sweep Panic Wipe</span>
              </button>
            </div>
          </>
        ) : (
          <div className="chrome-glass chrome-glass-prism rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <SiteFavicon
                  url={currentDomain === 'vyro.local' ? 'vyro://home' : `https://${currentDomain}`}
                  title={currentDomain}
                  size={34}
                />
                <div className="min-w-0">
                  <span className="text-[11px] uppercase tracking-wider text-[#8E8E93]">Site Identity</span>
                  <h3 className="font-display text-[16px] font-semibold text-white truncate">{currentDomain}</h3>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-400/15 text-emerald-300 text-[11px] font-semibold flex items-center gap-1 shrink-0">
                {currentDomain === 'vyro.local' || stats.globalShieldsEnabled ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5" />
                )}
                <span>{currentDomain === 'vyro.local' ? 'Internal' : 'HTTPS'}</span>
              </span>
            </div>

            {(
              [
                { kind: 'camera', label: 'Camera', icon: Camera },
                { kind: 'microphone', label: 'Microphone', icon: Mic },
                { kind: 'location', label: 'Location', icon: MapPin },
                { kind: 'notifications', label: 'Notifications', icon: Bell },
              ] as const
            ).map(({ kind, label, icon: Icon }) => (
              <div key={kind} className="flex items-center justify-between py-1">
                <span className="text-[13px] text-zinc-200 flex items-center gap-2">
                  <Icon className="w-4 h-4 text-zinc-400" />
                  <span>{label}</span>
                </span>
                <div className="flex gap-1">
                  {(['ask', 'allow', 'deny'] as PermissionDecision[]).map((dec) => (
                    <button
                      key={dec}
                      type="button"
                      onClick={() => handlePermissionChange(kind, dec)}
                      className={`st-action-3d px-2.5 py-1 rounded-full text-[11px] capitalize ${
                        perms[kind] === dec ? 'chrome-pill-button font-semibold' : 'bg-white/5 text-zinc-400'
                      }`}
                    >
                      {dec}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={async () => {
                await window.vyro.privacy.clearSiteData(currentDomain);
                setClearedNote(true);
                setTimeout(() => setClearedNote(false), 2000);
              }}
              className="st-action-3d mt-2 py-2.5 rounded-xl bg-white/5 text-rose-200 text-[12px] font-semibold flex items-center justify-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>{clearedNote ? `Cleared data for ${currentDomain}` : 'Clear Cookies & Site Storage'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
