import React, { useRef, useState } from 'react';
import { Flame, LayoutGrid, Lock, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { ClosedTabEntry, TabItem } from '../../shared/types';
import { SiteFavicon } from './SiteFavicon';

interface SliderTabs3DProps {
  open: boolean;
  tabs: TabItem[];
  activeTabId: string | null;
  lastClosed: ClosedTabEntry | null;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCreateTab: (isPrivate?: boolean) => void;
  onRestoreClosed: () => void;
  onPanicWipe: () => void;
  onCloseView: () => void;
}

export const SliderTabs3D: React.FC<SliderTabs3DProps> = ({
  open,
  tabs,
  activeTabId,
  lastClosed,
  onSelectTab,
  onCloseTab,
  onCreateTab,
  onRestoreClosed,
  onPanicWipe,
  onCloseView,
}) => {
  const [mode, setMode] = useState<'slider' | 'grid'>('slider');
  const [scrollIndex, setScrollIndex] = useState(0);
  const [dragState, setDragState] = useState<{ tabId: string; startY: number; deltaY: number } | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef(false);

  if (!open) return null;

  const handleSliderScroll = () => {
    const el = sliderRef.current;
    if (!el) return;
    const cardSpan = 276;
    const idx = Math.round(el.scrollLeft / cardSpan);
    setScrollIndex(Math.max(0, Math.min(tabs.length - 1, idx)));
  };

  // Fly the card up, then close. Falls back to an instant close without animation support.
  const closeTab = (tabId: string, from: Element | null, startY = 0) => {
    const card = from?.closest('[data-tab-card]') as HTMLElement | null;
    const done = () => {
      closingRef.current = false;
      setDragState(null);
      onCloseTab(tabId);
    };
    if (closingRef.current) return;
    if (!card?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return done();
    closingRef.current = true;
    const exit = card.animate(
      [{ translate: '0 0', opacity: 1, scale: '1' }, { translate: `0 ${-420 - startY}px`, opacity: 0, scale: '0.82' }],
      { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.8, 0.4)', fill: 'forwards' }
    );
    exit.onfinish = () => {
      done();
      requestAnimationFrame(() => exit.cancel());
    };
  };

  const handlePointerDown = (tabId: string, clientY: number) => {
    setDragState({ tabId, startY: clientY, deltaY: 0 });
  };

  const handlePointerMove = (clientY: number) => {
    if (!dragState || closingRef.current) return;
    const deltaY = Math.min(0, clientY - dragState.startY);
    setDragState({ ...dragState, deltaY });
  };

  const handlePointerUp = () => {
    if (!dragState) return;
    if (dragState.deltaY < -95) {
      const card = sliderRef.current?.querySelector(`[data-tab-card="${dragState.tabId}"]`) ?? null;
      closeTab(dragState.tabId, card, dragState.deltaY);
      return;
    }
    setDragState(null);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#000000]/95 backdrop-blur-3xl flex flex-col justify-between px-4 pt-4 pb-6"
      role="region"
      aria-label="3D Tab Switcher"
      onPointerMove={(e) => handlePointerMove(e.clientY)}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDragState(null)}
    >
      {/* Top Bar */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="font-display text-[17px] font-bold tracking-[0.2em] text-white max-[420px]:hidden">VYRO</span>
            <span className="text-[12px] text-[#8E8E93] tabular-nums whitespace-nowrap">{tabs.length} Open {tabs.length === 1 ? 'Tab' : 'Tabs'}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onCreateTab(false)}
              className="st-action-3d chrome-pill-button px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={() => onCreateTab(true)}
              className="st-action-3d chrome-glass px-3 py-1.5 rounded-full text-[12px] font-medium text-violet-200"
            >
              Private
            </button>
            <button
              type="button"
              onClick={onPanicWipe}
              aria-label="Fire Sweep Panic Wipe"
              className="st-action-3d chrome-glass w-8 h-8 rounded-full flex items-center justify-center text-rose-300"
            >
              <Flame className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onCloseView}
              aria-label="Close tab switcher"
              className="st-action-3d chrome-glass w-8 h-8 rounded-full flex items-center justify-center text-zinc-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Toggle: 3D Slider vs 3D Grid */}
        <div className="chrome-glass rounded-full p-1 grid grid-cols-2 max-w-[280px] mx-auto w-full">
          <button
            type="button"
            onClick={() => setMode('slider')}
            className={`st-action-3d py-1.5 rounded-full text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
              mode === 'slider' ? 'bg-white/15 text-white' : 'text-[#8E8E93]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>3D Slider</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('grid')}
            className={`st-action-3d py-1.5 rounded-full text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
              mode === 'grid' ? 'bg-white/15 text-white' : 'text-[#8E8E93]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>3D Grid</span>
          </button>
        </div>
      </div>

      {/* Center Stage */}
      {mode === 'slider' ? (
        <div className="flex-1 flex flex-col justify-center overflow-hidden">
          <div
            ref={sliderRef}
            onScroll={handleSliderScroll}
            className="flex items-center gap-5 overflow-x-auto no-scrollbar px-14 py-8 snap-x snap-mandatory"
            style={{ perspective: '1200px' }}
          >
            {tabs.map((tab, idx) => {
              const offset = idx - scrollIndex;
              const isDragging = dragState?.tabId === tab.id;
              const deltaY = isDragging ? dragState.deltaY : 0;
              const isReadyToClose = deltaY < -95;
              const isSwiping = deltaY < -20;
              const isActive = tab.id === activeTabId;

              const rotateY = Math.max(-24, Math.min(24, offset * -14));
              const translateZ = Math.abs(offset) === 0 ? 32 : -44;
              const scale = Math.abs(offset) === 0 ? 1 : 0.88;
              const opacity = Math.abs(offset) > 2 ? 0.45 : 1;

              return (
                <div
                  key={tab.id}
                  onPointerDown={(e) => handlePointerDown(tab.id, e.clientY)}
                  data-tab-card={tab.id}
                  onClick={() => {
                    if (!isSwiping) onSelectTab(tab.id);
                  }}
                  className="snap-center shrink-0 w-[256px] h-[360px] rounded-[22px] chrome-glass chrome-glass-prism flex flex-col justify-between overflow-hidden cursor-pointer select-none transition-transform duration-200"
                  style={{
                    touchAction: 'pan-x',
                    transform: `translateY(${deltaY}px) rotateY(${rotateY}deg) translateZ(${translateZ}px) scale(${scale})`,
                    opacity: isReadyToClose ? 0.55 : opacity,
                  }}
                >
                  {/* Slide-to-Delete Confirmation Banner */}
                  {isSwiping && (
                    <div
                      className={`px-3 py-1.5 text-center text-[11px] font-semibold tracking-wide ${
                        isReadyToClose ? 'bg-rose-500/80 text-white' : 'bg-white/15 text-zinc-200'
                      }`}
                    >
                      {isReadyToClose ? 'Release to close tab' : 'Keep swiping...'}
                    </div>
                  )}

                  {/* Dynamic Gradient Header Preview */}
                  <div
                    className="p-4 flex-1 flex flex-col justify-between"
                    style={{
                      background: `linear-gradient(155deg, ${tab.gradient.from} 0%, ${tab.gradient.via} 48%, ${tab.gradient.to} 100%)`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                          {tab.isPrivate ? (
                            <Lock className="w-3 h-3 text-violet-200" />
                          ) : (
                            <SiteFavicon url={tab.url} title={tab.title} size={20} className="!rounded-md !border-0" />
                          )}
                        </span>
                        <span className="text-[11px] text-zinc-300 truncate">{tab.url}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeTab(tab.id, e.currentTarget);
                        }}
                        aria-label={`Close ${tab.title}`}
                        className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="my-auto py-4">
                      <div className="h-[2px] w-16 pastel-rgb-bar rounded-full mb-3" />
                      <h3 className="font-display text-[17px] font-semibold text-white leading-snug line-clamp-2">
                        {tab.title}
                      </h3>
                      <p className="text-[12px] text-zinc-400 mt-1.5">
                        {tab.previewSummary || (tab.isPrivate ? 'Isolated Ephemeral Session' : 'Shield Active · DoH')}
                      </p>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-2 border-t border-white/10">
                      <span className="text-zinc-400 tabular-nums">{tab.blockedCount} Blocked</span>
                      <span className={isActive ? 'text-cyan-200 font-semibold' : 'text-zinc-400'}>
                        {isActive ? 'Active' : 'Tap to open'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination Dots */}
          <div className="flex items-center justify-center gap-1.5 mt-1">
            {tabs.map((t, i) => (
              <span
                key={t.id}
                className={`h-1.5 rounded-full transition-all ${
                  i === scrollIndex ? 'w-5 bg-cyan-200' : 'w-1.5 bg-white/25'
                }`}
              />
            ))}
          </div>
          <p className="text-center text-[11px] text-[#8E8E93] mt-2">Drag a card upward to close</p>
        </div>
      ) : (
        <div
          className="flex-1 overflow-y-auto no-scrollbar py-4 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 content-start"
          style={{ perspective: '1000px' }}
        >
          {tabs.map((tab) => (
            <div
              key={tab.id}
              data-tab-card={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`st-action-3d rounded-2xl chrome-glass chrome-glass-prism p-3.5 h-[168px] flex flex-col justify-between cursor-pointer ${
                tab.id === activeTabId ? 'ring-1 ring-cyan-200/60' : ''
              }`}
              style={{
                background: `linear-gradient(155deg, ${tab.gradient.from} 0%, ${tab.gradient.via} 55%, ${tab.gradient.to} 100%)`,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {tab.isPrivate ? (
                    <Lock className="w-3 h-3 text-violet-200 shrink-0" />
                  ) : (
                    <SiteFavicon url={tab.url} title={tab.title} size={18} className="!rounded-md !border-0" />
                  )}
                  <span className="text-[11px] text-zinc-300 truncate">{tab.url}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id, e.currentTarget);
                  }}
                  aria-label={`Close ${tab.title}`}
                  className="w-5 h-5 rounded-full bg-white/10 flex items-center justify-center text-zinc-300"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <div>
                <h4 className="font-display text-[14px] font-semibold text-white line-clamp-2">{tab.title}</h4>
                <span className="text-[11px] text-zinc-400 mt-1 block tabular-nums">{tab.blockedCount} blocked</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Undo Snackbar */}
      {lastClosed && (
        <div className="chrome-glass chrome-glass-prism rounded-full px-4 py-2.5 flex items-center justify-between max-w-sm w-full mx-auto">
          <span className="text-[12px] text-zinc-200 truncate pr-3">Closed: {lastClosed.tab.title}</span>
          <button
            type="button"
            onClick={onRestoreClosed}
            className="st-action-3d text-[12px] font-semibold text-cyan-200 flex items-center gap-1 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Undo</span>
          </button>
        </div>
      )}
    </div>
  );
};
