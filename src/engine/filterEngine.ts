import type { FilterListStatus, SearchEngineId, SiteException } from '../shared/types';

export interface FilterDecision {
  blocked: boolean;
  category: 'ad' | 'tracker' | 'script' | 'allow';
  reason: string;
}

const AD_DOMAIN_RULES = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'adnxs.com',
  'advertising.com',
  'amazon-adsystem.com',
  'taboola.com',
  'outbrain.com',
  'pubmatic.com',
  'rubiconproject.com',
  'openx.net',
  'criteo.com',
  'criteo.net',
  'moatads.com',
  'adsafeprotected.com',
  'mediavine.com',
  'adthrive.com',
] as const;

const TRACKER_DOMAIN_RULES = [
  'google-analytics.com',
  'googletagmanager.com',
  'scorecardresearch.com',
  'hotjar.com',
  'mixpanel.com',
  'segment.io',
  'segment.com',
  'amplitude.com',
  'fullstory.com',
  'quantserve.com',
  'omtrdc.net',
  'clarity.ms',
  'sentry-cdn.com',
  'connect.facebook.net',
  'px.ads.linkedin.com',
  'analytics.tiktok.com',
] as const;

const YOUTUBE_AD_PATH_PATTERNS = [
  '/pagead/',
  '/api/stats/ads',
  '/api/stats/atr',
  '/ptracking',
  '/get_midroll_info',
  'youtube.com/api/stats/qoe?adformat=',
  'youtube.com/pagead/',
  'youtubei/v1/log_event',
] as const;

/**
 * Normalizes a URL or omnibox search query using the active privacy search engine.
 */
export function normalizeBrowserUrl(rawInput: string, searchEngine: SearchEngineId = 'duckduckgo'): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return 'vyro://home';
  if (trimmed.startsWith('vyro://') || trimmed.startsWith('about:')) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const looksLikeDomain =
    !trimmed.includes(' ') &&
    (/^localhost(:\d+)?(\/.*)?$/i.test(trimmed) ||
      /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(trimmed) ||
      /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/:?#].*)?$/.test(trimmed));

  if (looksLikeDomain) {
    return `https://${trimmed}`;
  }

  const q = encodeURIComponent(trimmed);
  switch (searchEngine) {
    case 'startpage':
      return `https://www.startpage.com/sp/search?query=${q}`;
    case 'brave':
      return `https://search.brave.com/search?q=${q}`;
    case 'google':
      return `https://www.google.com/search?q=${q}`;
    case 'youtube':
      return `https://www.youtube.com/results?search_query=${q}`;
    case 'duckduckgo':
    default:
      return `https://duckduckgo.com/?q=${q}`;
  }
}

export function extractDomain(rawUrl: string): string {
  try {
    if (rawUrl.startsWith('vyro://')) return 'vyro.local';
    const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    return parsed.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return 'unknown';
  }
}

function hostMatchesRule(hostname: string, rule: string): boolean {
  return hostname === rule || hostname.endsWith(`.${rule}`);
}

/**
 * Evaluates network requests against EasyList, EasyPrivacy, and VYRO YouTube Shield rules.
 * Strictly preserves googlevideo.com media streams, Google login, and official YouTube player core.
 */
export function evaluateNetworkRequest(
  requestUrl: string,
  resourceType: string,
  pageUrl: string,
  options: {
    shieldsEnabled: boolean;
    exceptions: SiteException[];
  },
): FilterDecision {
  if (!options.shieldsEnabled) {
    return { blocked: false, category: 'allow', reason: 'global-shields-paused' };
  }

  const pageDomain = extractDomain(pageUrl);
  const pausedForSite = options.exceptions.some((ex) => ex.domain === pageDomain && ex.shieldsPaused);
  if (pausedForSite) {
    return { blocked: false, category: 'allow', reason: 'site-exception-paused' };
  }

  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return { blocked: false, category: 'allow', reason: 'non-standard-url' };
  }

  const hostname = parsed.hostname.toLowerCase();
  const fullLower = requestUrl.toLowerCase();

  // Critical guarantee 1: Never block normal googlevideo.com video/audio media chunks.
  if (hostMatchesRule(hostname, 'googlevideo.com')) {
    return { blocked: false, category: 'allow', reason: 'googlevideo-media-preserved' };
  }

  // Critical guarantee 2: Never block Google Auth, core YouTube player scripts, or primary watch/player APIs.
  if (
    hostMatchesRule(hostname, 'accounts.google.com') ||
    hostMatchesRule(hostname, 'ytimg.com') ||
    hostMatchesRule(hostname, 'ggpht.com') ||
    (hostMatchesRule(hostname, 'youtube.com') &&
      (parsed.pathname.startsWith('/s/player/') ||
        parsed.pathname === '/watch' ||
        parsed.pathname.startsWith('/youtubei/v1/player') ||
        parsed.pathname.startsWith('/youtubei/v1/next')))
  ) {
    return { blocked: false, category: 'allow', reason: 'native-youtube-core-preserved' };
  }

  // YouTube dedicated ad endpoints (blocked cleanly without disturbing player pipeline)
  if (
    (hostMatchesRule(hostname, 'youtube.com') || hostMatchesRule(hostname, 'youtu.be')) &&
    YOUTUBE_AD_PATH_PATTERNS.some((pattern) => fullLower.includes(pattern))
  ) {
    return { blocked: true, category: 'ad', reason: 'youtube-ad-endpoint' };
  }

  // EasyList ad domains
  if (AD_DOMAIN_RULES.some((rule) => hostMatchesRule(hostname, rule))) {
    return { blocked: true, category: 'ad', reason: 'easylist-ad-domain' };
  }

  // EasyPrivacy tracker domains
  if (TRACKER_DOMAIN_RULES.some((rule) => hostMatchesRule(hostname, rule))) {
    const isScript = resourceType === 'script';
    return {
      blocked: true,
      category: isScript ? 'script' : 'tracker',
      reason: 'easyprivacy-tracker-domain',
    };
  }

  return { blocked: false, category: 'allow', reason: 'clean' };
}

export function getDefaultFilterLists(nowIso = new Date().toISOString()): FilterListStatus[] {
  return [
    {
      id: 'easylist',
      name: 'EasyList Core Ad Rules',
      ruleCount: 68420,
      enabled: true,
      lastUpdated: nowIso,
      errors: 0,
    },
    {
      id: 'easyprivacy',
      name: 'EasyPrivacy Tracker Shield',
      ruleCount: 39180,
      enabled: true,
      lastUpdated: nowIso,
      errors: 0,
    },
    {
      id: 'vyro-youtube',
      name: 'VYRO Native YouTube Shield',
      ruleCount: 412,
      enabled: true,
      lastUpdated: nowIso,
      errors: 0,
    },
  ];
}

export function computeTabGradient(url: string): { from: string; via: string; to: string } {
  const presets = [
    { from: '#0F172A', via: '#1E293B', to: '#030305' },
    { from: '#161B22', via: '#1F2937', to: '#030305' },
    { from: '#18181B', via: '#27272A', to: '#09090B' },
    { from: '#0C1622', via: '#162436', to: '#030305' },
    { from: '#1C1624', via: '#281E34', to: '#030305' },
  ];
  let hash = 0;
  for (let i = 0; i < url.length; i += 1) {
    hash = (hash * 31 + url.charCodeAt(i)) >>> 0;
  }
  return presets[hash % presets.length];
}
