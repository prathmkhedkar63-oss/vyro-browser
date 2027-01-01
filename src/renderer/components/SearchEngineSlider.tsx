import React from 'react';
import type { SearchEngineId } from '../../shared/types';

export const SEARCH_ENGINE_OPTIONS: ReadonlyArray<{ id: SearchEngineId; short: string; label: string }> = [
  { id: 'duckduckgo', short: 'DDG', label: 'DDG' },
  { id: 'brave', short: 'Brave', label: 'Brave' },
  { id: 'startpage', short: 'Start', label: 'Startpage' },
  { id: 'google', short: 'Google', label: 'Google' },
  { id: 'youtube', short: 'YT', label: 'YouTube' },
];

interface SearchEngineSliderProps {
  value: SearchEngineId;
  onChange: (engine: SearchEngineId) => void;
  compact?: boolean;
}

/**
 * Silky sliding segmented pill selector for switching the active search engine.
 */
export const SearchEngineSlider: React.FC<SearchEngineSliderProps> = ({ value, onChange, compact = false }) => {
  const activeIdx = Math.max(
    0,
    SEARCH_ENGINE_OPTIONS.findIndex((e) => e.id === value),
  );
  const count = SEARCH_ENGINE_OPTIONS.length;

  return (
    <div
      role="radiogroup"
      aria-label="Search Engine Selector"
      className={`relative grid chrome-glass rounded-full p-1 select-none ${compact ? 'h-9' : 'h-10'}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {/* Animated sliding thumb */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1 bottom-1 rounded-full bg-white text-black shadow-[0_2px_10px_rgba(255,255,255,0.28)] transition-transform duration-250 ease-out"
        style={{
          left: '4px',
          width: `calc((100% - 8px) / ${count})`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />
      {SEARCH_ENGINE_OPTIONS.map((eng) => {
        const selected = eng.id === value;
        return (
          <button
            key={eng.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(eng.id)}
            className={`relative z-10 rounded-full flex items-center justify-center font-semibold transition-colors ${
              compact ? 'text-[10.5px]' : 'text-[11.5px]'
            } ${selected ? 'text-[#050507]' : 'text-white/65 hover:text-white'}`}
          >
            {compact ? eng.short : eng.label}
          </button>
        );
      })}
    </div>
  );
};
