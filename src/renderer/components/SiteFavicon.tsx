import React, { useState } from 'react';
import { Globe } from 'lucide-react';
import { extractDomain } from '../../engine/filterEngine';

interface SiteFaviconProps {
  url: string;
  title?: string;
  size?: number;
  className?: string;
}

function getBrandFallback(domain: string, title = ''): { bg: string; fg: string; label: string } | null {
  const key = `${domain} ${title}`.toLowerCase();
  if (key.includes('youtube') || key.includes('youtu.be')) return { bg: 'bg-[#ff0033]', fg: 'text-white', label: '▶' };
  if (key.includes('github')) return { bg: 'bg-white', fg: 'text-black', label: 'GH' };
  if (key.includes('reddit')) return { bg: 'bg-[#ff4500]', fg: 'text-white', label: 'r/' };
  if (domain === 'x.com' || domain === 'twitter.com') return { bg: 'bg-zinc-900 border border-white/20', fg: 'text-white', label: '𝕏' };
  if (key.includes('proton')) return { bg: 'bg-[#6d4aff]', fg: 'text-white', label: 'P' };
  if (key.includes('maps.google') || key.includes('openstreetmap')) {
    return { bg: 'bg-gradient-to-br from-cyan-400 to-blue-500', fg: 'text-white', label: '⌖' };
  }
  if (key.includes('wikipedia')) return { bg: 'bg-zinc-100', fg: 'text-zinc-900 font-serif', label: 'W' };
  if (key.includes('notion')) return { bg: 'bg-zinc-100', fg: 'text-zinc-900', label: 'N' };
  return null;
}

/**
 * Renders the real website favicon logo (with instant brand-badge or letter fallback).
 */
export const SiteFavicon: React.FC<SiteFaviconProps> = ({ url, title = '', size = 24, className = '' }) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const isInternal = !url || url.startsWith('vyro://') || url.startsWith('about:');
  const domain = isInternal ? '' : extractDomain(url);
  const brand = domain ? getBrandFallback(domain, title) : null;

  if (isInternal) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-lg bg-white/10 text-[var(--vyro-accent)] shrink-0 ${className}`}
        style={{ width: size, height: size }}
      >
        <Globe style={{ width: Math.round(size * 0.58), height: Math.round(size * 0.58) }} />
      </span>
    );
  }

  const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
  const fallbackCls = brand
    ? `${brand.bg} ${brand.fg}`
    : 'bg-white/12 border border-white/15 text-white/90';
  const fallbackLabel = brand ? brand.label : (title || domain || 'V').slice(0, 1).toUpperCase();

  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-[28%] overflow-hidden font-bold shrink-0 ${
        loaded ? 'bg-white/[0.08] border border-white/10' : fallbackCls
      } ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.44)) }}
    >
      {!loaded && <span aria-hidden="true">{fallbackLabel}</span>}
      {!failed && (
        <img
          src={faviconUrl}
          alt=""
          width={Math.round(size * 0.78)}
          height={Math.round(size * 0.78)}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 m-auto w-[78%] h-[78%] object-contain rounded-[20%] transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </span>
  );
};
