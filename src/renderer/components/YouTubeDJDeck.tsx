import React from 'react';
import {
  ChevronDown,
  EyeOff,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Timer,
  Volume2,
} from 'lucide-react';
import type { EqPreset, MediaExecCommand, SleepTimerMinutes, YouTubeMediaState } from '../../shared/types';

interface YouTubeDJDeckProps {
  open: boolean;
  media: YouTubeMediaState;
  onExec: (cmd: MediaExecCommand) => void;
  onEnableStealth: () => void;
  onClose: () => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2, 2.5];
const EQS: Array<{ id: EqPreset; label: string }> = [
  { id: 'flat', label: 'Flat' },
  { id: 'warm', label: 'Warm' },
  { id: 'bass', label: 'Bass+' },
  { id: 'vocal', label: 'Vocal' },
];
const TIMERS: SleepTimerMinutes[] = [0, 15, 30, 60];

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export const YouTubeDJDeck: React.FC<YouTubeDJDeckProps> = ({
  open,
  media,
  onExec,
  onEnableStealth,
  onClose,
}) => {
  if (!open) return null;
  const pct = media.duration > 0 ? Math.min(100, Math.round((media.currentTime / media.duration) * 100)) : 40;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/94 backdrop-blur-3xl overflow-y-auto no-scrollbar px-5 pt-3 pb-8"
      role="region"
      aria-label="YouTube DJ Audio Deck"
    >
      {/* Ambient iPhone Apple Music glow derived from album artwork */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[55vh] opacity-30 blur-3xl -z-10 bg-cover bg-center scale-125"
        style={{ backgroundImage: `url(${media.artwork})` }}
      />
      <div className="max-w-md mx-auto flex flex-col gap-4">
        {/* iOS Drag Handle */}
        <div className="w-10 h-1 rounded-full bg-white/25 mx-auto" />

        {/* Header */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="Minimize DJ Deck"
            className="st-action-3d chrome-glass w-9 h-9 rounded-full flex items-center justify-center text-zinc-300"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/75">
            Now Playing
          </span>
          <button
            type="button"
            onClick={onEnableStealth}
            className="st-action-3d chrome-glass px-3 py-1.5 rounded-full text-[11px] font-semibold text-cyan-200 flex items-center gap-1.5"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Stealth 144p</span>
          </button>
        </div>

        {/* Cover Art — iPhone Apple Music Style */}
        <div className="flex flex-col items-center text-center gap-4 pt-2">
          <img
            src={media.artwork}
            alt={media.title}
            className="w-60 h-60 rounded-[26px] object-cover border border-white/15 shadow-[0_28px_60px_-16px_rgba(0,0,0,0.9)]"
          />
          <div className="w-full text-left px-1">
            <h2 className="font-display text-[20px] font-bold text-white tracking-tight line-clamp-1">
              {media.title}
            </h2>
            <p className="text-[14px] text-white/60 mt-0.5 truncate">{media.channel}</p>
          </div>

          {/* Pastel RGB Scrubber */}
          <div className="w-full">
            <div className="relative w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full pastel-rgb-bar rounded-full" style={{ width: `${pct}%` }} />
            </div>
            <input
              type="range"
              aria-label="Seek audio position"
              min={0}
              max={Math.max(100, media.duration)}
              value={media.currentTime}
              onChange={(e) => onExec({ type: 'seek', seconds: Number(e.target.value) })}
              className="w-full opacity-0 -mt-3 h-4 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-[#8E8E93] tabular-nums">
              <span>{formatSeconds(media.currentTime)}</span>
              <span>{formatSeconds(media.duration)}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-center gap-5 w-full pt-1">
            <button
              type="button"
              onClick={() => onExec({ type: 'setShuffle', enabled: !media.shuffle })}
              aria-label="Shuffle"
              className={`st-action-3d p-2 rounded-full ${media.shuffle ? 'text-cyan-200' : 'text-[#8E8E93]'}`}
            >
              <Shuffle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onExec({ type: 'prev' })}
              aria-label="Previous track"
              className="st-action-3d chrome-glass w-10 h-10 rounded-full flex items-center justify-center text-white"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onExec({ type: 'togglePlay' })}
              aria-label={media.isPlaying ? 'Pause' : 'Play'}
              className="st-action-3d chrome-pill-button w-14 h-14 rounded-full flex items-center justify-center"
            >
              {media.isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => onExec({ type: 'next' })}
              aria-label="Next track"
              className="st-action-3d chrome-glass w-10 h-10 rounded-full flex items-center justify-center text-white"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onExec({ type: 'setRepeat', enabled: !media.repeat })}
              aria-label="Repeat"
              className={`st-action-3d p-2 rounded-full ${media.repeat ? 'text-cyan-200' : 'text-[#8E8E93]'}`}
            >
              <Repeat className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
            <span className="text-[11px] text-[#8E8E93] tabular-nums">
              TwinCore · {media.speed}x · {media.eq.toUpperCase()} · {media.stealth144p ? '144p Audio' : 'Auto HD'}
            </span>
            <button
              type="button"
              onClick={() => onExec({ type: 'resetStream' })}
              className="st-action-3d px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/15 text-[11px] font-semibold text-cyan-200 hover:bg-white/[0.14]"
            >
              Fix Stream
            </button>
          </div>
        </div>

        {/* Speed, EQ, Loudness & Sleep Timer */}
        <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-3.5">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-[#8E8E93] block mb-2">Playback Speed</span>
            <div className="flex flex-wrap gap-1.5">
              {SPEEDS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => onExec({ type: 'setSpeed', speed: sp })}
                  className={`st-action-3d px-2.5 py-1 rounded-full text-[12px] font-medium tabular-nums ${
                    media.speed === sp ? 'chrome-pill-button font-semibold' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="text-[11px] uppercase tracking-wider text-[#8E8E93] block mb-2">EQ Preset</span>
            <div className="grid grid-cols-4 gap-1.5">
              {EQS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onExec({ type: 'setEq', eq: preset.id })}
                  className={`st-action-3d py-1.5 rounded-full text-[12px] font-medium ${
                    media.eq === preset.id ? 'chrome-pill-button font-semibold' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[12px] mb-1.5">
              <span className="text-[#8E8E93] flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5" />
                <span>Loudness Boost</span>
              </span>
              <span className="text-white font-semibold tabular-nums">{media.loudness}%</span>
            </div>
            <input
              type="range"
              aria-label="Loudness Boost"
              min={100}
              max={200}
              step={5}
              value={media.loudness}
              onChange={(e) => onExec({ type: 'setLoudness', loudness: Number(e.target.value) })}
              className="w-full accent-cyan-200"
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[#8E8E93] flex items-center gap-1.5">
              <Timer className="w-3.5 h-3.5" />
              <span>Sleep Timer</span>
            </span>
            <div className="flex gap-1.5">
              {TIMERS.map((min) => (
                <button
                  key={min}
                  type="button"
                  onClick={() => onExec({ type: 'setSleepTimer', minutes: min })}
                  className={`st-action-3d px-2.5 py-1 rounded-full text-[11px] font-medium ${
                    media.sleepTimerMinutes === min ? 'bg-white/20 text-white' : 'bg-white/5 text-zinc-400'
                  }`}
                >
                  {min === 0 ? 'Off' : `${min}m`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Auto-Queue */}
        <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider text-[#8E8E93] flex items-center gap-1.5">
              <ListMusic className="w-3.5 h-3.5" />
              <span>Auto-Queue</span>
            </span>
            <span className="text-[11px] text-[#8E8E93] tabular-nums">{media.queue.length} Tracks</span>
          </div>
          {media.queue.map((track) => (
            <button
              key={track.id}
              type="button"
              onClick={() => onExec({ type: 'playQueueTrack', track })}
              className="st-action-3d flex items-center gap-3 p-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] text-left"
            >
              <img src={track.artwork} alt={track.title} className="w-11 h-11 rounded-lg object-cover shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-white truncate">{track.title}</p>
                <p className="text-[11px] text-[#8E8E93] truncate">{track.channel}</p>
              </div>
              <span className="text-[11px] text-[#8E8E93] tabular-nums shrink-0">{track.duration}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
