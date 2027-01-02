import React from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';

interface VyroLogoProps {
  size?: 'sm' | 'md' | 'lg';
  privateMode?: boolean;
}

/**
 * Minimal bare monochrome VYRO wordmark with zero box, border, or gradient glow.
 */
export const VyroLogo: React.FC<VyroLogoProps> = ({ size = 'md', privateMode = false }) => {
  const sizeClass =
    size === 'lg' ? 'text-[26px] tracking-[0.14em]' : size === 'sm' ? 'text-[14px] tracking-[0.14em]' : 'text-[17px] tracking-[0.16em]';
  const imgSize = size === 'lg' ? 28 : size === 'sm' ? 18 : 20;
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <img
        src="./vyro-logo.svg"
        alt=""
        width={imgSize}
        height={imgSize}
        className="shrink-0 rounded-[22%]"
        draggable={false}
      />
      <span className={`font-semibold ${sizeClass} ${privateMode ? 'text-zinc-300' : 'text-zinc-100'}`}>
        VYRO
      </span>
    </span>
  );
};

interface ShieldBadgeProps {
  size?: number;
  paused?: boolean;
}

/**
 * Flat monochrome shield indicator replacing the old spinning 3D plasma orb.
 */
export const ShieldBadge: React.FC<ShieldBadgeProps> = ({ size = 44, paused = false }) => (
  <div
    className={`shrink-0 rounded-lg border flex items-center justify-center ${
      paused
        ? 'bg-amber-500/10 border-amber-400/35 text-amber-300'
        : 'bg-[var(--vyro-accent)]/10 border-[var(--vyro-accent)]/30 text-[var(--vyro-accent)]'
    }`}
    style={{ width: size, height: size }}
    aria-hidden="true"
  >
    {paused ? (
      <ShieldAlert style={{ width: Math.round(size * 0.48), height: Math.round(size * 0.48) }} />
    ) : (
      <ShieldCheck style={{ width: Math.round(size * 0.48), height: Math.round(size * 0.48) }} />
    )}
  </div>
);
