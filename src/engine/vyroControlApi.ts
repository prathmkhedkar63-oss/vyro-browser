import rawConfig from '../../vyro.config.json';

export type VyroThemeId = 'ios-liquid-glass';
export type VyroHomeMode = 'youtube-only';
export type VyroDockStyle = 'floating-button' | 'full-pill' | 'dock-bar';

export interface VyroThemeTokens {
  id: VyroThemeId;
  name: string;
  obsidian: string;
  surface: string;
  surfaceElevated: string;
  surfaceSolid: string;
  ink: string;
  inkMuted: string;
  border: string;
  specular: string;
  blurPx: number;
  saturatePct: number;
  accent: string;
  accentSecondary: string;
  prismGradient: string;
  liquidChrome: string;
}

export interface VyroLayoutConfig {
  homeMode: VyroHomeMode;
  activeDockStyle: VyroDockStyle;
  compactPillHeightPx: number;
  compactPillMaxWidthPx: number;
  musicButtonBesidePill: boolean;
  showTopBarOnActivePage: boolean;
  autoCompactOnScroll: boolean;
}

export interface VyroControlConfig {
  version: string;
  target: 'mobile' | 'desktop';
  theme: VyroThemeTokens;
  layout: VyroLayoutConfig;
  motion: {
    enable3dEffects: boolean;
    respectReducedMotion: boolean;
    springMs: number;
  };
  youtubeTest: {
    mobileViewport: { width: number; height: number };
    durationMs: number;
    maxAllowedBufferEvents: number;
    minFramesExpected: number;
    urls: string[];
  };
  stitch: {
    projectId: string;
    url: string;
  };
}

export const THEME_PRESETS: Record<VyroThemeId, VyroThemeTokens> = {
  'ios-liquid-glass': {
    id: 'ios-liquid-glass',
    name: 'Apple iOS Liquid Glass',
    obsidian: '#000000',
    surface: 'rgba(28, 30, 38, 0.62)',
    surfaceElevated: 'rgba(40, 42, 52, 0.72)',
    surfaceSolid: '#0c0d12',
    ink: '#f5f7fa',
    inkMuted: 'rgba(235, 235, 245, 0.60)',
    border: 'rgba(255, 255, 255, 0.16)',
    specular: 'rgba(255, 255, 255, 0.34)',
    blurPx: 32,
    saturatePct: 180,
    accent: '#a5f3fc',
    accentSecondary: '#ddd6fe',
    prismGradient: 'linear-gradient(90deg, #a5f3fc 0%, #ddd6fe 25%, #fbcfe8 50%, #bbf7d0 75%, #fde68a 100%)',
    liquidChrome: 'linear-gradient(145deg, #ffffff 0%, #e4e4e7 32%, #a1a1aa 62%, #f4f4f5 100%)',
  },
};

export function getVyroControlConfig(): VyroControlConfig {
  return rawConfig as VyroControlConfig;
}

export function applyVyroThemeTokens(config: VyroControlConfig = getVyroControlConfig()): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const { theme, motion, layout } = config;

  root.dataset.vyroTheme = theme.id;
  root.dataset.vyroDockStyle = layout.activeDockStyle;
  root.dataset.vyroHomeMode = layout.homeMode;

  root.style.setProperty('--vyro-obsidian', theme.obsidian);
  root.style.setProperty('--vyro-card', theme.surface);
  root.style.setProperty('--vyro-card-hi', theme.surfaceElevated);
  root.style.setProperty('--vyro-card-solid', theme.surfaceSolid);
  root.style.setProperty('--vyro-silver', theme.ink);
  root.style.setProperty('--vyro-chrome-muted', theme.inkMuted);
  root.style.setProperty('--vyro-chrome-border', theme.border);
  root.style.setProperty('--vyro-specular', theme.specular);
  root.style.setProperty('--vyro-blur', `${theme.blurPx}px`);
  root.style.setProperty('--vyro-saturate', `${theme.saturatePct}%`);
  root.style.setProperty('--vyro-accent', theme.accent);
  root.style.setProperty('--vyro-accent-2', theme.accentSecondary);
  root.style.setProperty('--vyro-prism-gradient', theme.prismGradient);
  root.style.setProperty('--vyro-liquid-chrome', theme.liquidChrome);
  root.style.setProperty('--vyro-spring-ms', `${motion.springMs}ms`);
  root.style.setProperty('--vyro-pill-h', `${layout.compactPillHeightPx}px`);
  root.style.setProperty('--vyro-pill-max-w', `${layout.compactPillMaxWidthPx}px`);

  root.classList.toggle('vyro-reduced-motion', !motion.enable3dEffects);
}

export function mergeVyroConfig(
  base: VyroControlConfig,
  patch: Partial<{
    theme: Partial<VyroThemeTokens>;
    layout: Partial<VyroLayoutConfig>;
    motion: Partial<VyroControlConfig['motion']>;
  }>,
): VyroControlConfig {
  return {
    ...base,
    theme: { ...base.theme, ...(patch.theme ?? {}) },
    layout: { ...base.layout, ...(patch.layout ?? {}) },
    motion: { ...base.motion, ...(patch.motion ?? {}) },
  };
}

export function validateVyroConfig(config: VyroControlConfig): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!config.theme?.id) errors.push('theme.id is required');
  if (config.theme.blurPx < 0 || config.theme.blurPx > 80) errors.push('theme.blurPx must be 0..80');
  if (config.layout.compactPillHeightPx < 24 || config.layout.compactPillHeightPx > 60) {
    errors.push('layout.compactPillHeightPx must be 24..60');
  }
  if (!Array.isArray(config.youtubeTest.urls) || config.youtubeTest.urls.length === 0) {
    errors.push('youtubeTest.urls must be non-empty');
  }
  return { valid: errors.length === 0, errors };
}
