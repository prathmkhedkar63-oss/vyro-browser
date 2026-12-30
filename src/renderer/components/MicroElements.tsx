import React, { useEffect, useRef, useState } from 'react';
import { Headphones, Lock, SplitSquareVertical, Unlock, X } from 'lucide-react';
import type { TabItem } from '../../shared/types';

interface FloatingHeadphonesPillProps {
  visible: boolean;
  isPlaying: boolean;
  stealthActive: boolean;
  onOpenDj: () => void;
  onActivateStealth: () => void;
}

export const FloatingHeadphonesPill: React.FC<FloatingHeadphonesPillProps> = ({
  visible,
  isPlaying,
  stealthActive,
  onOpenDj,
  onActivateStealth,
}) => {
  const holdTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  if (!visible) return null;

  const startPress = () => {
    longPressed.current = false;
    holdTimer.current = window.setTimeout(() => {
      longPressed.current = true;
      onActivateStealth();
    }, 550);
  };

  const endPress = () => {
    if (holdTimer.current) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    if (!longPressed.current) {
      onOpenDj();
    }
  };

  return (
    <button
      type="button"
      onPointerDown={startPress}
      onPointerUp={endPress}
      onPointerLeave={() => {
        if (holdTimer.current) window.clearTimeout(holdTimer.current);
      }}
      title="Tap: DJ Deck Â· Long-press: Stealth 144p Curtain"
      aria-label="Floating Headphones Pill"
      className="st-action-3d chrome-glass chrome-glass-prism fixed right-3 bottom-24 z-30 px-3 py-2 rounded-full flex items-center gap-2 shadow-2xl"
    >
      <Headphones className={`w-4 h-4 ${isPlaying ? 'text-cyan-200' : 'text-zinc-300'}`} />
      <span className="text-[11px] font-semibold text-white">{stealthActive ? '144p' : 'DJ'}</span>
    </button>
  );
};

interface StealthCurtainProps {
  active: boolean;
  trackTitle: string;
  onUnlock: () => void;
}

export const StealthCurtain: React.FC<StealthCurtainProps> = ({ active, trackTitle, onUnlock }) => {
  const [progress, setProgress] = useState(0);
  const intervalRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
    };
  }, []);

  if (!active) return null;

  const startHold = () => {
    const start = Date.now();
    if (intervalRef.current) window.clearInterval(intervalRef.current);
    intervalRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / 1000) * 100);
      setProgress(pct);
      if (pct >= 100) {
        if (intervalRef.current) window.clearInterval(intervalRef.current);
        setProgress(0);
        onUnlock();
      }
    }, 30);
  };

  const cancelHold = () => {
    if (intervalRef.current) window.clearInterval(intervalRef.current);
    setProgress(0);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-6 select-none"
      role="dialog"
      aria-label="Stealth Curtain 144p OLED Blackout"
    >
      <p className="text-[11px] uppercase tracking-[0.22em] text-zinc-500">Stealth Curtain Â· 144p Battery Saver</p>
      <p className="text-[14px] text-zinc-300 mt-2 text-center max-w-xs truncate">{trackTitle}</p>

      <button
        type="button"
        onPointerDown={startHold}
        onPointerUp={cancelHold}
        onPointerLeave={cancelHold}
        className="mt-10 w-36 h-36 rounded-full border border-white/15 flex flex-col items-center justify-center gap-2 relative"
      >
        <div
          className="absolute inset-0 rounded-full border-2 border-cyan-200 transition-opacity"
          style={{ opacity: progress > 0 ? 1 : 0.15, transform: `scale(${0.92 + progress * 0.0008})` }}
        />
        <Lock className="w-6 h-6 text-zinc-300" />
        <span className="text-[12px] font-medium text-zinc-300">
          {progress > 0 ? `Unlocking ${Math.round(progress)}%` : 'Hold 1s to Unlock'}
        </span>
      </button>
    </div>
  );
};

interface PocketGuardProps {
  active: boolean;
  trackTitle: string;
  onUnlock: () => void;
}

export const PocketGuardOverlay: React.FC<PocketGuardProps> = ({ active, trackTitle, onUnlock }) => {
  const [slider, setSlider] = useState(0);
  if (!active) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#020203]/98 backdrop-blur-md flex flex-col items-center justify-center p-6"
      role="dialog"
      aria-label="Pocket Guard Touch Lock"
    >
      <Lock className="w-8 h-8 text-cyan-200 mb-3" />
      <h2 className="font-display text-[18px] font-semibold text-white">Pocket Guard Active</h2>
      <p className="text-[12px] text-[#8E8E93] mt-1">{trackTitle} Â· Audio-Only Touch Lock</p>
      <div className="w-full max-w-xs mt-8 chrome-glass rounded-full p-2 flex items-center gap-3">
        <Unlock className="w-4 h-4 text-cyan-200 ml-2 shrink-0" />
        <input
          type="range"
          aria-label="Slide to unlock Pocket Guard"
          min={0}
          max={100}
          value={slider}
          onChange={(e) => {
            const val = Number(e.target.value);
            setSlider(val);
            if (val >= 95) {
              setSlider(0);
              onUnlock();
            }
          }}
          className="w-full accent-cyan-200"
        />
      </div>
    </div>
  );
};

interface FloatingTabBubbleProps {
  visible: boolean;
  tab: TabItem | undefined;
  tabCount: number;
  onOpenTabs: () => void;
}

export const FloatingTabBubble: React.FC<FloatingTabBubbleProps> = ({ visible, tab, tabCount, onOpenTabs }) => {
  const [pos, setPos] = useState({ x: 16, y: 140 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (!visible || !tab) return null;

  return (
    <button
      type="button"
      onPointerDown={(e) => {
        dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        setPos({
          x: Math.max(8, dragRef.current.origX + (e.clientX - dragRef.current.startX)),
          y: Math.max(56, dragRef.current.origY + (e.clientY - dragRef.current.startY)),
        });
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
      onClick={onOpenTabs}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-30 chrome-glass chrome-glass-prism px-3 py-2 rounded-full flex items-center gap-2 shadow-2xl cursor-grab active:cursor-grabbing"
      aria-label="Floating Tab Bubble"
    >
      <span className="w-5 h-5 rounded-full chrome-pill-button text-[11px] font-bold flex items-center justify-center">
        {tabCount}
      </span>
      <span className="text-[11px] font-medium text-white max-w-[96px] truncate">{tab.title}</span>
    </button>
  );
};

interface SplitScreenPaneProps {
  open: boolean;
  tabs: TabItem[];
  onClose: () => void;
}

export const SplitScreenPane: React.FC<SplitScreenPaneProps> = ({ open, tabs, onClose }) => {
  if (!open) return null;
  const left = tabs[0];
  const right = tabs[1] ?? tabs[0];

  return (
    <div className="fixed inset-0 z-40 bg-[#000000] flex flex-col" role="region" aria-label="Split Screen View">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10">
        <span className="text-[13px] font-semibold text-white flex items-center gap-2">
          <SplitSquareVertical className="w-4 h-4 text-cyan-200" />
          <span>Split Screen Dual Pane</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="st-action-3d chrome-glass w-8 h-8 rounded-full flex items-center justify-center text-zinc-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-1 p-2 overflow-hidden">
        {[left, right].map((pane, idx) => (
          <div key={`${pane?.id ?? idx}-${idx}`} className="chrome-glass rounded-2xl p-4 flex flex-col justify-between overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-[12px] font-medium text-white truncate">{pane?.title ?? 'Empty Pane'}</span>
              <span className="text-[11px] text-[#8E8E93]">{pane?.url ?? 'vyro://home'}</span>
            </div>
            <div className="flex-1 flex flex-col items-center justify-center text-center p-4">
              <div className="w-14 h-[2px] pastel-rgb-bar rounded-full mb-3" />
              <p className="text-[13px] text-zinc-300">Active isolated container pane #{idx + 1}</p>
              <p className="text-[11px] text-[#8E8E93] mt-1">{pane?.blockedCount ?? 0} trackers stopped</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const FireSweepOverlay: React.FC<{ active: boolean }> = ({ active }) => {
  if (!active) return null;
  return (
    <div
      className="vyro-fire-sweep fixed inset-0 z-[60] pointer-events-none"
      style={{
        background:
          'linear-gradient(180deg, transparent 0%, rgba(251, 146, 60, 0.32) 45%, rgba(244, 63, 94, 0.45) 75%, transparent 100%)',
      }}
      aria-hidden="true"
    />
  );
};
