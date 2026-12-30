import React, { useEffect, useRef, useState } from 'react';
import { Captions, FolderOpen, Pause, PictureInPicture2, Play, RotateCcw, RotateCw, X } from 'lucide-react';

interface FixedVideoPlayerProps {
  open: boolean;
  onClose: () => void;
}

const RESUME_KEY = 'vyro_fixed_player_resume_v1';

export const FixedVideoPlayer: React.FC<FixedVideoPlayerProps> = ({ open, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [srcUrl, setSrcUrl] = useState(
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
  );
  const [title, setTitle] = useState('Stream Preview â€” Local & HTML5');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [subtitlesOn, setSubtitlesOn] = useState(true);
  const [resumedFrom, setResumedFrom] = useState<number>(0);

  useEffect(() => {
    if (!open) return;
    try {
      const saved = localStorage.getItem(`${RESUME_KEY}:${srcUrl}`);
      const parsed = saved ? Number.parseFloat(saved) : 0;
      if (Number.isFinite(parsed) && parsed > 1) {
        setResumedFrom(parsed);
        if (videoRef.current) videoRef.current.currentTime = parsed;
      }
    } catch {
      // Ignore storage error
    }
  }, [open, srcUrl]);

  if (!open) return null;

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrentTime(v.currentTime);
    setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    try {
      localStorage.setItem(`${RESUME_KEY}:${srcUrl}`, String(Math.floor(v.currentTime)));
    } catch {
      // Ignore
    }
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const handleLocalFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    setSrcUrl(objUrl);
    setTitle(file.name);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#000000] flex flex-col overflow-hidden"
      role="region"
      aria-label="Fixed Video Player"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
        <span className="font-display text-[15px] font-semibold text-white truncate pr-2">{title}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Video Player"
          className="st-action-3d chrome-glass w-8 h-8 rounded-full flex items-center justify-center text-zinc-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Unobstructed Fixed 16:9 Video Frame */}
      <div className="w-full aspect-video bg-black relative shrink-0 border-b border-white/10">
        <video
          ref={videoRef}
          src={srcUrl}
          onTimeUpdate={handleTimeUpdate}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          playsInline
          className="w-full h-full object-contain bg-black"
        />
        {subtitlesOn && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-md bg-black/75 text-[12px] text-white whitespace-nowrap pointer-events-none">
            VYRO Hardware-Accelerated HTML5 Stream Â· Ad-Free
          </div>
        )}
      </div>

      {/* Scrollable Mobile Controls & Queue Below Fixed 16:9 Frame */}
      <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 flex flex-col gap-4">
        {resumedFrom > 0 && (
          <div className="chrome-glass rounded-xl px-3 py-2 text-[12px] text-cyan-200 flex items-center justify-between">
            <span>Resumed from {Math.floor(resumedFrom)}s</span>
            <button
              type="button"
              onClick={() => {
                if (videoRef.current) videoRef.current.currentTime = 0;
                setResumedFrom(0);
              }}
              className="text-zinc-300 underline"
            >
              Restart
            </button>
          </div>
        )}

        {/* Controls */}
        <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-3">
          <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full pastel-rgb-bar"
              style={{ width: duration > 0 ? `${Math.min(100, (currentTime / duration) * 100)}%` : '0%' }}
            />
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
              }}
              className="st-action-3d chrome-glass px-3 py-2 rounded-full text-[12px] text-zinc-200 flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>10s</span>
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause Video' : 'Play Video'}
              className="st-action-3d chrome-pill-button w-12 h-12 rounded-full flex items-center justify-center"
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (videoRef.current) videoRef.current.currentTime += 10;
              }}
              className="st-action-3d chrome-glass px-3 py-2 rounded-full text-[12px] text-zinc-200 flex items-center gap-1"
            >
              <span>10s</span>
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSubtitlesOn((s) => !s)}
              className={`st-action-3d py-2 rounded-xl text-[12px] flex items-center justify-center gap-1.5 ${
                subtitlesOn ? 'bg-white/15 text-cyan-200' : 'bg-white/5 text-zinc-400'
              }`}
            >
              <Captions className="w-4 h-4" />
              <span>Subtitles</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const v = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
                v?.requestPictureInPicture?.().catch(() => {});
              }}
              className="st-action-3d py-2 rounded-xl bg-white/5 text-zinc-200 text-[12px] flex items-center justify-center gap-1.5"
            >
              <PictureInPicture2 className="w-4 h-4" />
              <span>PiP</span>
            </button>
            <label className="st-action-3d py-2 rounded-xl bg-white/5 text-zinc-200 text-[12px] flex items-center justify-center gap-1.5 cursor-pointer">
              <FolderOpen className="w-4 h-4" />
              <span>Local File</span>
              <input type="file" accept="video/*" onChange={handleLocalFile} className="hidden" />
            </label>
          </div>
        </div>

        {/* Stream Input */}
        <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-2">
          <span className="text-[11px] uppercase tracking-wider text-[#8E8E93]">Load Direct Stream URL</span>
          <input
            type="url"
            value={srcUrl}
            onChange={(e) => setSrcUrl(e.target.value)}
            placeholder="https://example.com/video.mp4"
            className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-[12px] text-white focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
};
