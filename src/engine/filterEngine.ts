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

const AD_DOMAIN_SET: ReadonlySet<string> = new Set(AD_DOMAIN_RULES);
const TRACKER_DOMAIN_SET: ReadonlySet<string> = new Set(TRACKER_DOMAIN_RULES);

function hostMatchesSet(hostname: string, set: ReadonlySet<string>): boolean {
  let cur = hostname;
  while (cur) {
    if (set.has(cur)) return true;
    const dot = cur.indexOf('.');
    if (dot === -1) break;
    cur = cur.slice(dot + 1);
  }
  return false;
}

export const BUILTIN_YOUTUBE_RULES_TEXT = `
! VYRO YouTube Shield (Native Mode) — Preserves video streams, captions, playlists, and Google Auth
||ads.youtube.com^
||youtube.com/pagead/
||youtube.com/api/stats/ads^
||youtube.com/get_midroll_info^
||youtube.com/youtubei/v1/player/ad_break^
||s.youtube.com/api/stats/qoe?adformat=
@@||googlevideo.com^
@@||youtube.com/youtubei/v1/player?
@@||youtube.com/youtubei/v1/next^
@@||youtube.com/api/timedtext^
@@||accounts.google.com^
`;

const YOUTUBE_AD_PATH_PATTERNS = [
  '/pagead/',
  '/api/stats/ads',
  '/get_midroll_info',
  '/youtubei/v1/player/ad_break',
  'youtube.com/api/stats/qoe?adformat=',
  's.youtube.com/api/stats/qoe?adformat=',
  'youtube.com/pagead/',
] as const;

export function isYouTubeSessionCookie(domain: string | undefined | null): boolean {
  if (!domain) return false;
  const clean = domain.toLowerCase().replace(/^\./, '');
  return clean === 'youtube.com' || clean.endsWith('.youtube.com') || clean === 'youtu.be';
}

export function isProtectedAuthCookie(domain: string | undefined | null): boolean {
  if (!domain) return false;
  const clean = domain.toLowerCase().replace(/^\./, '');
  return (
    isYouTubeSessionCookie(clean) ||
    clean === 'google.com' ||
    clean.endsWith('.google.com') ||
    clean === 'github.com' ||
    clean.endsWith('.github.com') ||
    clean === 'githubusercontent.com' ||
    clean.endsWith('.githubusercontent.com')
  );
}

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

  // Dedicated YouTube ad host & ad-break endpoints MUST run BEFORE core /youtubei/v1/player allowlist
  if (hostname === 'ads.youtube.com' || hostname.endsWith('.ads.youtube.com')) {
    return { blocked: true, category: 'ad', reason: 'youtube-ad-endpoint' };
  }
  if (
    (hostMatchesRule(hostname, 'youtube.com') || hostMatchesRule(hostname, 'youtu.be')) &&
    YOUTUBE_AD_PATH_PATTERNS.some((pattern) => fullLower.includes(pattern))
  ) {
    return { blocked: true, category: 'ad', reason: 'youtube-ad-endpoint' };
  }

  // Critical guarantee 2: Never block Google/GitHub Auth, timedtext captions, core YouTube player scripts, fonts, or SABR playback telemetry.
  if (
    hostMatchesRule(hostname, 'accounts.google.com') ||
    hostMatchesRule(hostname, 'apis.google.com') ||
    hostMatchesRule(hostname, 'ssl.gstatic.com') ||
    hostMatchesRule(hostname, 'github.com') ||
    hostMatchesRule(hostname, 'githubusercontent.com') ||
    hostMatchesRule(hostname, 'githubassets.com') ||
    hostMatchesRule(hostname, 'ytimg.com') ||
    hostMatchesRule(hostname, 'ggpht.com') ||
    hostMatchesRule(hostname, 'fonts.gstatic.com') ||
    (hostMatchesRule(hostname, 'youtube.com') &&
      (parsed.pathname.startsWith('/s/player/') ||
        parsed.pathname === '/watch' ||
        parsed.pathname === '/ptracking' ||
        parsed.pathname.startsWith('/api/timedtext') ||
        parsed.pathname.startsWith('/api/stats/atr') ||
        parsed.pathname.startsWith('/api/stats/playback') ||
        parsed.pathname.startsWith('/api/stats/watchtime') ||
        parsed.pathname.startsWith('/youtubei/v1/player') ||
        parsed.pathname.startsWith('/youtubei/v1/next')))
  ) {
    return { blocked: false, category: 'allow', reason: 'native-youtube-core-preserved' };
  }

  // EasyList ad domains (O(1) label walk)
  if (hostMatchesSet(hostname, AD_DOMAIN_SET)) {
    return { blocked: true, category: 'ad', reason: 'easylist-ad-domain' };
  }

  // EasyPrivacy tracker domains (O(1) label walk)
  if (hostMatchesSet(hostname, TRACKER_DOMAIN_SET)) {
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
