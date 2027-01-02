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
 * Flat monochrome segmented selector for the active search engine.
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
      className={`relative grid rounded-lg bg-[#111114] border border-white/10 p-0.5 select-none ${compact ? 'h-8' : 'h-9'}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0.5 bottom-0.5 rounded-md bg-zinc-100 transition-transform duration-150 ease-out"
        style={{
          left: '2px',
          width: `calc((100% - 4px) / ${count})`,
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
            className={`relative z-10 rounded-md flex items-center justify-center vx-mono font-medium transition-colors ${
              compact ? 'text-[10.5px]' : 'text-[11px]'
            } ${selected ? 'text-[#09090b]' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            {compact ? eng.short : eng.label}
          </button>
        );
      })}
    </div>
  );
};
