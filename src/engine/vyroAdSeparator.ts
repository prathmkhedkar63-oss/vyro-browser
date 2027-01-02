/**
 * VYRO TwinCore — Dual-Channel Video & Ad Isolation Engine
 * -------------------------------------------------------------------------
 * Separates YouTube playback into two strictly isolated logical channels:
 *   - Channel A (CONTENT): Protected real video element state (speed in [0.75, 2.5],
 *     user mute state, zero seeking, zero network tampering, zero SABR disruption).
 *   - Channel B (AD): Isolated ad eliminator & quarantine curtain that detects real
 *     desktop & mobile ads via a weighted multi-signal classifier, skips cleanly
 *     using official UI buttons + safe buffered advancement, and resets atomically
 *     whenever the video ID changes (preventing Video-1 -> Video-2 buffering leaks).
 *
 * Strictly zero overrides of window.fetch, JSON.parse, or Response.prototype.json.
 * Strictly zero blocking of /ptracking, /api/stats/atr, or googlevideo.com chunks.
 */

import { YT_HIDE, YT_SKIP } from './youtubeSelectors';

export type MediaTrackKind = 'CONTENT' | 'AD' | 'UNKNOWN';

export interface AdSignalSnapshot {
  /** URL ?v= video ID for the requested content video. */
  urlVideoId: string;
  /** YouTube player API getVideoData().video_id (matches urlVideoId when playing real content). */
  playerVideoId: string;
  /** YouTube player API getAdState(): 1 = ad playing, 0/-1 = not ad. */
  playerAdState: number;
  /** #movie_player has .ad-showing or .ad-interrupting class. */
  hasAdClass: boolean;
  /** Visible official skip button exists inside the player. */
  hasVisibleSkipButton: boolean;
  /** Visible dedicated ad badge element (ytm-ad-badge-renderer, .ytp-ad-badge, etc.). */
  hasVisibleAdBadgeElement: boolean;
  /** Visible exact "Sponsored" or "Visit Advertiser" label inside an ad overlay scope. */
  hasScopedSponsoredLabel: boolean;
  /** Visible yellow ad scrubber progress bar inside player controls. */
  hasYellowAdProgressBar: boolean;
  /** Current video element duration in seconds (0 or NaN if unknown). */
  durationSec: number;
  /** True if player is actively in playing-mode for a known real content duration. */
  isPlayingMode: boolean;
}

export interface AdClassificationResult {
  kind: MediaTrackKind;
  score: number;
  reasons: string[];
}

export interface TwinCoreContext {
  videoId: string;
  trackKind: MediaTrackKind;
  /** User's genuine desired playback rate — strictly bounded to [0.75, 2.5]. */
  userPlaybackRate: number;
  /** User's genuine desired mute state — captured strictly on CONTENT -> AD transition. */
  userMuted: boolean;
  /** Whether TwinCore currently owns mute/rate because an AD is active. */
  quarantined: boolean;
  /** Timestamp when current ad quarantine began (0 if none). */
  adStartedAtMs: number;
  /** Count of ad quarantine episodes blocked in this session. */
  adsBlockedSession: number;
  /** Consecutive non-ad samples seen while quarantined (prevents premature flicker). */
  cleanConfirmStreak: number;
  /** Last timestamp (ms) an ad recovery check fired. */
  lastTransitionAtMs: number;
  /** Remaining automatic emptied recovery attempts for this videoId (resets on video switch). */
  emptiedRecoveriesLeft: number;
  /** Whether the current video element already passed first clean CONTENT confirmation. */
  contentConfirmed: boolean;
}

export const TWINCORE_CONSTANTS = {
  MIN_USER_SPEED: 0.75,
  MAX_USER_SPEED: 2.5,
  /** Channel-B-only ad acceleration (isolated from Channel A by clampUserSpeed + ratechange healer). */
  SAFE_AD_FAST_FORWARD_RATE: 16,
  /** Only advance short ad clips below this duration. */
  MAX_AD_DURATION_SEC: 180,
  /** Score >= 80 classifies frame strictly as AD. */
  AD_ENTER_THRESHOLD: 80,
  /** Score <= 20 allows exiting AD quarantine back to CONTENT. */
  AD_EXIT_THRESHOLD: 20,
  /** Require 2 consecutive clean checks before dropping ad veil (~160-200ms hysteresis). */
  CLEAN_CONFIRM_REQUIRED: 2,
  /** Max auto-recoveries per videoId for unexpected emptied resets. */
  MAX_EMPTIED_RECOVERIES_PER_VIDEO: 2,
} as const;

export function clampUserSpeed(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.min(TWINCORE_CONSTANTS.MAX_USER_SPEED, Math.max(TWINCORE_CONSTANTS.MIN_USER_SPEED, rate));
}

export function createTwinCoreContext(videoId = ''): TwinCoreContext {
  return {
    videoId,
    trackKind: 'UNKNOWN',
    userPlaybackRate: 1,
    userMuted: false,
    quarantined: false,
    adStartedAtMs: 0,
    adsBlockedSession: 0,
    cleanConfirmStreak: 0,
    lastTransitionAtMs: 0,
    emptiedRecoveriesLeft: TWINCORE_CONSTANTS.MAX_EMPTIED_RECOVERIES_PER_VIDEO,
    contentConfirmed: false,
  };
}

/**
 * Resets all per-video state atomically when navigating Video 1 -> Video 2.
 * Preserves cumulative session ad counter and valid clamped user playback speed.
 */
export function resetContextForVideo(prev: TwinCoreContext, nextVideoId: string): TwinCoreContext {
  return {
    videoId: nextVideoId,
    trackKind: 'UNKNOWN',
    userPlaybackRate: clampUserSpeed(prev.userPlaybackRate),
    userMuted: prev.userMuted,
    quarantined: false,
    adStartedAtMs: 0,
    adsBlockedSession: prev.adsBlockedSession,
    cleanConfirmStreak: 0,
    lastTransitionAtMs: Date.now(),
    emptiedRecoveriesLeft: TWINCORE_CONSTANTS.MAX_EMPTIED_RECOVERIES_PER_VIDEO,
    contentConfirmed: false,
  };
}

/**
 * Pure weighted multi-signal classifier separating genuine AD playback from real CONTENT.
 * Prevents false positives from playlist counters ("2 of 10") or stale reused DOM nodes.
 */
export function classifyMediaTrack(
  signals: AdSignalSnapshot,
  previousKind: MediaTrackKind = 'UNKNOWN',
): AdClassificationResult {
  let score = 0;
  const reasons: string[] = [];

  // Hard authoritative YouTube player API signals
  if (signals.playerAdState === 1) {
    score += 100;
    reasons.push('player-ad-state-1');
  }
  if (signals.hasAdClass) {
    score += 100;
    reasons.push('movie-player-ad-class');
  }
  if (signals.hasVisibleSkipButton) {
    score += 95;
    reasons.push('visible-skip-button');
  }
  if (signals.hasVisibleAdBadgeElement) {
    score += 85;
    reasons.push('visible-ad-badge');
  }

  // Secondary corroborating signals (never strong enough alone to trigger quarantine on a long video)
  if (signals.hasScopedSponsoredLabel) {
    score += 45;
    reasons.push('scoped-sponsored-label');
  }
  if (signals.hasYellowAdProgressBar) {
    score += 45;
    reasons.push('yellow-ad-progress-bar');
  }

  // Authoritative identity mismatch while playing a short clip strongly indicates an inserted ad
  const knownUrlId = Boolean(signals.urlVideoId);
  const knownPlayerId = Boolean(signals.playerVideoId);
  const idMatchesContent = knownUrlId && knownPlayerId && signals.urlVideoId === signals.playerVideoId;
  const idMismatch = knownUrlId && knownPlayerId && signals.urlVideoId !== signals.playerVideoId;

  if (idMismatch && signals.durationSec > 0 && signals.durationSec < TWINCORE_CONSTANTS.MAX_AD_DURATION_SEC) {
    score += 55;
    reasons.push('video-id-mismatch-short-clip');
  }

  // Anti-false-positive protection:
  // If YouTube's own player confirms it is playing the exact requested content video,
  // playerAdState !== 1, and there is no hard ad class / skip button / badge, force CONTENT.
  const hasHardSignal =
    signals.playerAdState === 1 ||
    signals.hasAdClass ||
    signals.hasVisibleSkipButton ||
    signals.hasVisibleAdBadgeElement;

  if (idMatchesContent && !hasHardSignal && !(signals.hasScopedSponsoredLabel && signals.hasYellowAdProgressBar)) {
    return {
      kind: 'CONTENT',
      score: 0,
      reasons: ['identity-verified-content'],
    };
  }

  // Long video (> 3 min) without hard ad signals must never be treated as an ad
  if (signals.durationSec >= TWINCORE_CONSTANTS.MAX_AD_DURATION_SEC && !hasHardSignal) {
    return {
      kind: 'CONTENT',
      score: 0,
      reasons: ['long-duration-content-guard'],
    };
  }

  // Hysteresis decision
  if (score >= TWINCORE_CONSTANTS.AD_ENTER_THRESHOLD) {
    return { kind: 'AD', score: Math.min(100, score), reasons };
  }
  if (previousKind === 'AD' && score > TWINCORE_CONSTANTS.AD_EXIT_THRESHOLD) {
    return { kind: 'AD', score, reasons: [...reasons, 'hysteresis-hold'] };
  }
  if (score <= TWINCORE_CONSTANTS.AD_EXIT_THRESHOLD && (signals.isPlayingMode || idMatchesContent || signals.durationSec > 0)) {
    return { kind: 'CONTENT', score, reasons: reasons.length ? reasons : ['clean-content'] };
  }

  return { kind: previousKind === 'AD' ? 'AD' : 'UNKNOWN', score, reasons };
}

export interface TransitionDecision {
  context: TwinCoreContext;
  action: 'ENTER_AD_QUARANTINE' | 'CONTINUE_AD_QUARANTINE' | 'EXIT_AD_QUARANTINE' | 'ENFORCE_CONTENT' | 'NOOP';
  restorePlaybackRate?: number;
  restoreMuted?: boolean;
}

/**
 * Pure state-machine transition enforcing strict separation between Channel A (CONTENT)
 * and Channel B (AD). Guarantees userPlaybackRate is never poisoned by ad fast-forward speeds.
 */
export function transitionTwinCoreContext(
  prev: TwinCoreContext,
  classification: AdClassificationResult,
  liveVideoState: { muted: boolean; playbackRate: number; nowMs: number },
): TransitionDecision {
  const { kind } = classification;

  if (kind === 'AD') {
    if (!prev.quarantined) {
      // Capture user state strictly ONCE when transitioning from CONTENT -> AD,
      // and clamp speed strictly to [0.75, 2.5] so fast-forward rates can never leak.
      const next: TwinCoreContext = {
        ...prev,
        trackKind: 'AD',
        userPlaybackRate: clampUserSpeed(liveVideoState.playbackRate),
        userMuted: liveVideoState.muted,
        quarantined: true,
        adStartedAtMs: liveVideoState.nowMs,
        adsBlockedSession: prev.adsBlockedSession + 1,
        cleanConfirmStreak: 0,
        lastTransitionAtMs: liveVideoState.nowMs,
      };
      return { context: next, action: 'ENTER_AD_QUARANTINE' };
    }
    return {
      context: { ...prev, trackKind: 'AD', cleanConfirmStreak: 0 },
      action: 'CONTINUE_AD_QUARANTINE',
    };
  }

  if (kind === 'CONTENT') {
    if (prev.quarantined) {
      const nextStreak = prev.cleanConfirmStreak + 1;
      if (nextStreak < TWINCORE_CONSTANTS.CLEAN_CONFIRM_REQUIRED) {
        return {
          context: { ...prev, cleanConfirmStreak: nextStreak },
          action: 'CONTINUE_AD_QUARANTINE',
        };
      }
      const next: TwinCoreContext = {
        ...prev,
        trackKind: 'CONTENT',
        quarantined: false,
        adStartedAtMs: 0,
        cleanConfirmStreak: 0,
        lastTransitionAtMs: liveVideoState.nowMs,
        contentConfirmed: true,
      };
      return {
        context: next,
        action: 'EXIT_AD_QUARANTINE',
        restorePlaybackRate: clampUserSpeed(next.userPlaybackRate),
        restoreMuted: next.userMuted,
      };
    }

    // Track legitimate user speed changes only when safely inside [0.75, 2.5]
    const safeUserRate =
      liveVideoState.playbackRate >= TWINCORE_CONSTANTS.MIN_USER_SPEED &&
      liveVideoState.playbackRate <= TWINCORE_CONSTANTS.MAX_USER_SPEED
        ? liveVideoState.playbackRate
        : prev.userPlaybackRate;

    const leakedSpeed =
      liveVideoState.playbackRate > TWINCORE_CONSTANTS.MAX_USER_SPEED ||
      liveVideoState.playbackRate < TWINCORE_CONSTANTS.MIN_USER_SPEED;

    const next: TwinCoreContext = {
      ...prev,
      trackKind: 'CONTENT',
      userPlaybackRate: clampUserSpeed(safeUserRate),
      userMuted: liveVideoState.muted,
      contentConfirmed: true,
    };

    if (leakedSpeed) {
      return {
        context: next,
        action: 'ENFORCE_CONTENT',
        restorePlaybackRate: next.userPlaybackRate,
      };
    }
    return { context: next, action: 'NOOP' };
  }

  // UNKNOWN state: if a fast-forward speed leaked across an SPA transition, heal immediately
  if (
    !prev.quarantined &&
    (liveVideoState.playbackRate > TWINCORE_CONSTANTS.MAX_USER_SPEED ||
      liveVideoState.playbackRate < TWINCORE_CONSTANTS.MIN_USER_SPEED)
  ) {
    return {
      context: { ...prev, userPlaybackRate: clampUserSpeed(prev.userPlaybackRate) },
      action: 'ENFORCE_CONTENT',
      restorePlaybackRate: clampUserSpeed(prev.userPlaybackRate),
    };
  }

  return { context: prev, action: 'NOOP' };
}

/**
 * Generates the self-contained, Trusted-Types-safe, zero-tampering VYRO TwinCore
 * runtime script injected at document_start into youtube.com & m.youtube.com.
 */
export function buildTwinCoreRuntimeScript(): string {
  return `
(() => {
  if (window.__vyroTwinCoreActive) return;
  window.__vyroTwinCoreActive = true;
  window.__vyroYouTubeShieldActive = true;

  const isYouTube = /(^|\\.)youtube\\.com$/i.test(location.hostname);
  if (!isYouTube) return;

  // ---------------------------------------------------------------------------
  // 0. CONSTANTS & AD RULES (Zero fetch/JSON.parse/Response.prototype overrides)
  // ---------------------------------------------------------------------------
  const MIN_USER_SPEED = ${TWINCORE_CONSTANTS.MIN_USER_SPEED};
  const MAX_USER_SPEED = ${TWINCORE_CONSTANTS.MAX_USER_SPEED};
  const SAFE_AD_SPEED = ${TWINCORE_CONSTANTS.SAFE_AD_FAST_FORWARD_RATE};
  const MAX_AD_DURATION = ${TWINCORE_CONSTANTS.MAX_AD_DURATION_SEC};
  const AD_ENTER_SCORE = ${TWINCORE_CONSTANTS.AD_ENTER_THRESHOLD};
  const AD_EXIT_SCORE = ${TWINCORE_CONSTANTS.AD_EXIT_THRESHOLD};
  const CLEAN_CONFIRM_NEEDED = ${TWINCORE_CONSTANTS.CLEAN_CONFIRM_REQUIRED};
  const MAX_EMPTIED_RECOVERIES = ${TWINCORE_CONSTANTS.MAX_EMPTIED_RECOVERIES_PER_VIDEO};

  const AD_KEYS = new Set([
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakHeartbeatParams',
    'adBreakParams',
    'instreamAdPlayerOverlayRenderer',
    'promotedSparklesWebRenderer',
    'promotedVideoRenderer',
    'companionAdRenderer',
    'adSlotRenderer',
  ]);

  const SAFE_SKIP_KEYS = new Set([
    'streamingData',
    'videoDetails',
    'playabilityStatus',
    'microformat',
  ]);

  const AD_COSMETIC_SELECTORS = ${JSON.stringify(YT_HIDE)};

  const AD_PRUNE_DOM_SELECTORS = [
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-video-renderer',
    'ytd-companion-slot-renderer',
    'ytm-ad-slot-renderer',
    'ytm-in-feed-ad-layout-renderer',
    'ytm-promoted-sparkles-web-renderer',
    'ytm-promoted-video-renderer',
    'ytm-companion-ad-renderer',
    'ytm-companion-slot-renderer',
    'ytm-video-masthead-ad-v3-renderer',
  ].join(',');

  const HARD_AD_BADGE_SELECTORS = [
    '.ytp-ad-player-overlay-instream-info',
    '.ytp-ad-badge',
    '.ytp-ad-simple-attributed-string',
    '.ytp-visit-advertiser-link',
    '.ytp-ad-duration-remaining',
    '.ytp-ad-preview-container',
    'ytm-ad-badge-renderer',
    '.ytp-ad-text',
  ].join(',');

  const SKIP_BUTTON_SELECTORS = ${JSON.stringify(YT_SKIP.join(','))};

  const SCOPED_AD_LABEL_CONTAINERS = [
    '.ytp-ad-player-overlay',
    '.ytp-ad-player-overlay-layout',
    '.video-ads',
    '.ytm-player-controls-overlay',
    '#player-control-overlay',
    '.player-controls-content',
  ].join(',');

  const EQ_GAINS = {
    flat: [0, 0, 0, 0, 0],
    warm: [3, 2, 0, -1, -2],
    bass: [7, 4, 0, 0, 1],
    vocal: [-2, 0, 4, 5, 2],
  };
  const EQ_FREQS = [60, 230, 910, 3600, 14000];

  // ---------------------------------------------------------------------------
  // 1. BOOTSTRAP OBJECT TRAPS (Zero global JSON.parse / fetch tampering)
  // ---------------------------------------------------------------------------
  function pruneAdKeys(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 5) return false;
    let removed = false;
    if (Array.isArray(obj)) {
      for (let i = obj.length - 1; i >= 0; i -= 1) {
        const item = obj[i];
        if (item && typeof item === 'object') {
          if (
            'adSlotRenderer' in item ||
            'promotedSparklesWebRenderer' in item ||
            'promotedVideoRenderer' in item ||
            'inFeedAdLayoutRenderer' in item ||
            'bannerPromoRenderer' in item
          ) {
            obj.splice(i, 1);
            removed = true;
            continue;
          }
          if (pruneAdKeys(item, depth + 1)) removed = true;
        }
      }
      return removed;
    }
    for (const key of Object.keys(obj)) {
      if (SAFE_SKIP_KEYS.has(key)) continue;
      if (AD_KEYS.has(key)) {
        if (Array.isArray(obj[key])) {
          if (obj[key].length > 0) {
            obj[key] = [];
            removed = true;
          }
        } else {
          delete obj[key];
          removed = true;
        }
      } else if (obj[key] && typeof obj[key] === 'object') {
        if (pruneAdKeys(obj[key], depth + 1)) removed = true;
      }
    }
    return removed;
  }

  function installBootstrapTrap(propName) {
    try {
      let currentVal = window[propName];
      if (currentVal && typeof currentVal === 'object') pruneAdKeys(currentVal);
      Object.defineProperty(window, propName, {
        configurable: true,
        get() { return currentVal; },
        set(val) {
          if (val && typeof val === 'object') {
            try { pruneAdKeys(val); } catch {}
          }
          currentVal = val;
        },
      });
    } catch {}
  }
  installBootstrapTrap('ytInitialPlayerResponse');
  installBootstrapTrap('ytInitialData');

  // Instant zero-reflow CSS shield (PRIVA Native Mode: hides ad slots + makes ad video frames opacity:0 without blocking skip buttons)
  function ensureCosmeticStyles() {
    if (window.__vyroYTSafeMode) return;
    if (document.getElementById('__vyro_ad_hide')) return;
    const style = document.createElement('style');
    style.id = '__vyro_ad_hide';
    style.textContent =
      AD_COSMETIC_SELECTORS.join(',') +
      '{display:none!important;visibility:hidden!important;height:0!important;pointer-events:none!important}' +
      ' .ytp-ad-module,.video-ads{opacity:0!important;pointer-events:none!important}' +
      ' .html5-video-player.ad-showing video,.html5-video-player.ad-interrupting video{opacity:0!important}';
    (document.head || document.documentElement)?.appendChild(style);
  }
  ensureCosmeticStyles();

  function wireMediaSession(video, player) {
    try {
      if (!('mediaSession' in navigator) || !video || video.__vyroMediaSessionWired) return;
      video.__vyroMediaSessionWired = true;
      navigator.mediaSession.setActionHandler('play', () => { video.play().catch(() => {}); });
      navigator.mediaSession.setActionHandler('pause', () => { video.pause(); });
      navigator.mediaSession.setActionHandler('previoustrack', () => { history.back(); });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        const nb = document.querySelector('.ytp-next-button');
        if (nb instanceof HTMLElement) nb.click();
      });
      navigator.mediaSession.setActionHandler('seekbackward', () => { video.currentTime = Math.max(0, video.currentTime - 10); });
      navigator.mediaSession.setActionHandler('seekforward', () => { video.currentTime = video.currentTime + 10; });
      const vd = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
      if (vd && vd.title && typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: String(vd.title),
          artist: String(vd.author || 'YouTube'),
        });
      }
    } catch {}
  }

  let rafSkipActive = false;
  function startRafSkipLoop() {
    if (rafSkipActive || typeof requestAnimationFrame !== 'function') return;
    rafSkipActive = true;
    const step = () => {
      if (window.__vyroYTSafeMode) { rafSkipActive = false; return; }
      const pl = document.querySelector('.html5-video-player') || getPlayer();
      if (!pl || !(pl.classList.contains('ad-showing') || pl.classList.contains('ad-interrupting') || state.quarantined)) {
        rafSkipActive = false;
        evaluateTwinCore(true);
        return;
      }
      clickOfficialSkipButtons(pl, true);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------------------
  // 2. HELPERS & PER-VIDEO TWINCORE STATE (Atomic Reset on Video 1 -> Video 2)
  // ---------------------------------------------------------------------------
  function clampUserSpeed(rate) {
    if (!Number.isFinite(rate)) return 1;
    return Math.min(MAX_USER_SPEED, Math.max(MIN_USER_SPEED, rate));
  }

  function getUrlVideoId() {
    try {
      const m = location.href.match(/[?&]v=([a-zA-Z0-9_-]{6,})/);
      if (m) return m[1];
      const shorts = location.pathname.match(/^\\/shorts\\/([a-zA-Z0-9_-]{6,})/);
      if (shorts) return shorts[1];
      return '';
    } catch {
      return '';
    }
  }

  function getMainVideo() {
    return document.querySelector('video.html5-main-video') || document.querySelector('video');
  }

  function getPlayer() {
    return document.getElementById('movie_player');
  }

  function getPlayerScope() {
    return (
      document.getElementById('player-container-id') ||
      document.getElementById('player') ||
      document.getElementById('movie_player')
    );
  }

  function isVisible(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
  }

  const state = {
    videoId: getUrlVideoId(),
    trackKind: 'UNKNOWN',
    userPlaybackRate: 1,
    userMuted: false,
    quarantined: false,
    adStartedAtMs: 0,
    lastAdDurationMs: 0,
    adsBlockedSession: 0,
    cleanConfirmStreak: 0,
    emptiedRecoveriesLeft: MAX_EMPTIED_RECOVERIES,
    pendingPostAdResume: false,
    postAdReloaded: false,
    lastContentTimeSec: 0,
    lastWatchCt: -1,
    lastWatchAdvanceAt: 0,
    nudgeCount: 0,
    lastSeekedAdKey: '',
    waitingCount: 0,
    stalledCount: 0,
    emptiedCount: 0,
    transitions: [],
    lastScore: 0,
    lastReasons: [],
    lastEvalTs: 0,
    lastCleanupTs: 0,
  };

  let attachedVideoEvents = new WeakSet();
  let observedPlayer = null;
  let playerObserver = null;
  let schedulerTimer = null;

  // Audio DSP chain (Channel A only)
  let audioCtx = null;
  let gainNode = null;
  let eqFilters = [];
  let attachedAudioVideo = null;

  // SponsorBlock cache
  let sponsorVideoId = '';
  let sponsorSegments = [];
  const sponsorCache = new Map();

  function logTransition(label, detail) {
    state.transitions.push({ label, detail, videoId: state.videoId, ts: Date.now() });
    if (state.transitions.length > 24) state.transitions.shift();
  }

  // ---------------------------------------------------------------------------
  // 3. CHANNEL B — SILENT ZERO-OVERLAY AD ELIMINATOR (No curtain, no banner!)
  // ---------------------------------------------------------------------------
  function removeLegacyCurtains() {
    const legacy1 = document.getElementById('vyro-twincore-ad-curtain');
    if (legacy1) {
      try { legacy1.remove(); } catch {}
    }
    const legacy2 = document.getElementById('vyro-ad-veil');
    if (legacy2) {
      try { legacy2.remove(); } catch {}
    }
  }

  // ---------------------------------------------------------------------------
  // 4. WEIGHTED MULTI-SIGNAL AD CLASSIFIER (Zero Full-DOM Forced Reflows!)
  // ---------------------------------------------------------------------------
  function collectSignals(player, video) {
    const urlVideoId = getUrlVideoId();
    let playerVideoId = '';
    let playerAdState = -1;
    try {
      const vd = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
      if (vd && typeof vd.video_id === 'string') playerVideoId = vd.video_id;
      if (player && typeof player.getAdState === 'function') playerAdState = Number(player.getAdState());
    } catch {}

    const hasAdClass = Boolean(
      player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'))
    );
    const isPlayingMode = Boolean(player && player.classList.contains('playing-mode'));

    let hasVisibleSkipButton = false;
    let hasVisibleAdBadgeElement = false;
    let hasScopedSponsoredLabel = false;
    let hasYellowAdProgressBar = false;

    if (player) {
      const playerScope = getPlayerScope() || player;
      const skipNodes = playerScope.querySelectorAll(SKIP_BUTTON_SELECTORS);
      for (const node of skipNodes) {
        if (isVisible(node)) {
          hasVisibleSkipButton = true;
          break;
        }
      }

      if (!hasVisibleSkipButton) {
        const badgeNodes = playerScope.querySelectorAll(HARD_AD_BADGE_SELECTORS);
        for (const node of badgeNodes) {
          if (isVisible(node)) {
            hasVisibleAdBadgeElement = true;
            break;
          }
        }
      }

      // Check yellow ad progress bar by class/style only inside player chrome (desktop + mobile)
      const yellowBar = playerScope.querySelector(
        '.ytp-ad-progress, .ytp-ad-progress-list .ytp-play-progress, [style*="#ffcc00" i], [style*="#fc0" i], [style*="#fbbc04" i], [style*="rgb(255, 204, 0)"], [style*="rgb(251, 188, 4)"]'
      );
      if (yellowBar && isVisible(yellowBar)) {
        hasYellowAdProgressBar = true;
      }

      // Strictly scoped Sponsored/Visit Advertiser check (NEVER scans whole #movie_player text!)
      // Explicitly ignores playlist indices like "2 of 10".
      const scopes = playerScope.querySelectorAll(SCOPED_AD_LABEL_CONTAINERS);
      for (const scope of scopes) {
        const leaves = scope.querySelectorAll('span, div, a, button');
        for (const leaf of leaves) {
          if (leaf.children.length > 0) continue;
          const txt = (leaf.textContent || '').trim();
          if (!txt || txt.length > 24) continue;
          if ((txt === 'Sponsored' || txt === 'Visit Advertiser' || /^Ad\\s*[·•]/i.test(txt)) && isVisible(leaf)) {
            hasScopedSponsoredLabel = true;
            break;
          }
        }
        if (hasScopedSponsoredLabel) break;
      }
    }

    return {
      urlVideoId,
      playerVideoId,
      playerAdState,
      hasAdClass,
      hasVisibleSkipButton,
      hasVisibleAdBadgeElement,
      hasScopedSponsoredLabel,
      hasYellowAdProgressBar,
      durationSec: video && Number.isFinite(video.duration) ? video.duration : 0,
      isPlayingMode,
    };
  }

  function classify(signals, prevKind) {
    let score = 0;
    const reasons = [];

    if (signals.playerAdState === 1) { score += 100; reasons.push('player-ad-state-1'); }
    if (signals.hasAdClass) { score += 100; reasons.push('movie-player-ad-class'); }
    if (signals.hasVisibleSkipButton) { score += 95; reasons.push('visible-skip-button'); }
    if (signals.hasVisibleAdBadgeElement) { score += 85; reasons.push('visible-ad-badge'); }
    if (signals.hasScopedSponsoredLabel) { score += 45; reasons.push('scoped-sponsored-label'); }
    if (signals.hasYellowAdProgressBar) { score += 45; reasons.push('yellow-ad-progress-bar'); }

    const idMatches = Boolean(signals.urlVideoId && signals.playerVideoId && signals.urlVideoId === signals.playerVideoId);
    const idMismatch = Boolean(signals.urlVideoId && signals.playerVideoId && signals.urlVideoId !== signals.playerVideoId);

    if (idMismatch && signals.durationSec > 0 && signals.durationSec < MAX_AD_DURATION) {
      score += 55;
      reasons.push('video-id-mismatch-short-clip');
    }

    const hasHard =
      signals.playerAdState === 1 ||
      signals.hasAdClass ||
      signals.hasVisibleSkipButton ||
      signals.hasVisibleAdBadgeElement;

    if (idMatches && !hasHard && !(signals.hasScopedSponsoredLabel && signals.hasYellowAdProgressBar)) {
      return { kind: 'CONTENT', score: 0, reasons: ['identity-verified-content'] };
    }
    if (signals.durationSec >= MAX_AD_DURATION && !hasHard) {
      return { kind: 'CONTENT', score: 0, reasons: ['long-duration-content-guard'] };
    }
    if (score >= AD_ENTER_SCORE) {
      return { kind: 'AD', score: Math.min(100, score), reasons };
    }
    if (prevKind === 'AD' && score > AD_EXIT_SCORE) {
      return { kind: 'AD', score, reasons: [...reasons, 'hysteresis-hold'] };
    }
    if (score <= AD_EXIT_SCORE && (signals.isPlayingMode || idMatches || signals.durationSec > 0)) {
      return { kind: 'CONTENT', score, reasons: reasons.length ? reasons : ['clean-content'] };
    }
    return { kind: prevKind === 'AD' ? 'AD' : 'UNKNOWN', score, reasons };
  }

  // ---------------------------------------------------------------------------
  // 5. CHANNEL A (PROTECTED CONTENT) & CHANNEL B (ISOLATED AD ELIMINATOR)
  // ---------------------------------------------------------------------------
  function healContentChannel(video) {
    removeLegacyCurtains();
    const safeSpeed = clampUserSpeed(state.userPlaybackRate);
    if (video.playbackRate > MAX_USER_SPEED || video.playbackRate < MIN_USER_SPEED) {
      video.playbackRate = safeSpeed;
      logTransition('HEAL_SPEED', safeSpeed);
    }
    // Self-healing content watchdog (only runs when on /watch or /shorts & NOT quarantined)
    const onWatch = location.pathname.indexOf('/watch') === 0 || location.pathname.indexOf('/shorts') === 0;
    if (!onWatch || state.quarantined || !state.videoId) return;
    const now = Date.now();
    const ct = Number(video.currentTime || 0);
    if (Math.abs(ct - state.lastWatchCt) > 0.05) {
      state.lastWatchCt = ct;
      state.lastWatchAdvanceAt = now;
      return;
    }
    if (!state.lastWatchAdvanceAt) {
      state.lastWatchAdvanceAt = now;
      return;
    }
    const frozenMs = now - state.lastWatchAdvanceAt;
    const bufEnd = video.buffered && video.buffered.length > 0 ? video.buffered.end(video.buffered.length - 1) : 0;
    const bufAhead = Math.max(0, bufEnd - ct);
    // Deadlock Case A: Full buffer present (e.g. stuck at 0:02 with white bar ahead), gently nudge playback once
    if (!video.paused && video.readyState >= 2 && bufAhead >= 2 && frozenMs >= 2600 && state.nudgeCount < 2) {
      state.nudgeCount += 1;
      state.lastWatchAdvanceAt = now;
      const p = getPlayer();
      try { if (p && typeof p.playVideo === 'function') p.playVideo(); } catch {}
      try { video.currentTime = Math.min(bufEnd - 0.5, ct + 0.02); } catch {}
      video.play().catch(() => {});
      logTransition('WATCHDOG_NUDGE', ct.toFixed(2) + '@' + bufAhead.toFixed(1));
    } else if (!video.paused && video.readyState === 0 && bufAhead < 0.3 && frozenMs >= 4200 && !state.postAdReloaded) {
      // Deadlock Case B: Empty buffer SABR holdback >4.2s, trigger single timestamp-preserving reload
      state.lastWatchAdvanceAt = now;
      triggerPostAdReload('watchdog-sabr');
    }
  }

  function clickOfficialSkipButtons(player, allowTextFallback = false) {
    const scope = getPlayerScope() || player || document;
    const nodes = scope.querySelectorAll(SKIP_BUTTON_SELECTORS);
    for (const btn of nodes) {
      if (btn instanceof HTMLElement && isVisible(btn)) {
        try { btn.click(); } catch {}
      }
    }
    // Strictly only inside active AD quarantine, catch unlabeled mobile "Skip" / "Skip ad" buttons
    if (allowTextFallback && state.quarantined) {
      const buttons = scope.querySelectorAll('button');
      for (const btn of buttons) {
        if (!(btn instanceof HTMLElement) || !isVisible(btn)) continue;
        const txt = (btn.textContent || '').trim();
        if (/^Skip(\\s+ads?|\\s+this\\s+ad)?$/i.test(txt)) {
          try { btn.click(); } catch {}
        }
      }
    }
  }

  function eliminateActiveAd(video, player, signals) {
    removeLegacyCurtains();
    video.muted = true;
    clickOfficialSkipButtons(player, true);

    // Also try YouTube's official skipAd API if exposed on the player instance
    try {
      if (player && typeof player.skipAd === 'function') player.skipAd();
    } catch {}

    // On m.youtube.com, getVideoData().video_id equals the content ID and getAdState() is -1
    // even during a real .ad-showing.ad-interrupting pre-roll ad — so gate solely on confirmed
    // ad classification + short clip duration (< 180s), never on playerVideoId mismatch.
    const hasConfirmedAd =
      signals.hasAdClass ||
      signals.playerAdState === 1 ||
      signals.hasVisibleSkipButton ||
      signals.hasVisibleAdBadgeElement ||
      (signals.hasScopedSponsoredLabel && signals.hasYellowAdProgressBar);

    const safeShortAd =
      hasConfirmedAd &&
      Number.isFinite(signals.durationSec) &&
      signals.durationSec > 0 &&
      signals.durationSec < MAX_AD_DURATION;

    if (safeShortAd) {
      if (video.playbackRate !== SAFE_AD_SPEED) video.playbackRate = SAFE_AD_SPEED;
      const seekKey = state.videoId + ':' + signals.durationSec.toFixed(1);
      // Seek ONCE per ad clip when buffered, leaving a 0.25s tail (~15ms at 16x) so YouTube fires
      // timeupdate + ended cleanly instead of deadlocking at duration - 0.01.
      const bufEnd =
        video.buffered && video.buffered.length > 0
          ? video.buffered.end(video.buffered.length - 1)
          : 0;
      const canSeekEnd =
        state.lastSeekedAdKey !== seekKey &&
        video.readyState >= 3 &&
        !video.paused &&
        signals.durationSec > 0.5 &&
        bufEnd >= signals.durationSec - 1;
      if (canSeekEnd && video.currentTime < signals.durationSec - 0.5) {
        video.currentTime = Math.max(0, signals.durationSec - 0.25);
        state.lastSeekedAdKey = seekKey;
        logTransition('INSTANT_AD_SEEK', signals.durationSec.toFixed(2));
      }
    }
    startRafSkipLoop();
    if (video.paused && !video.ended) video.play().catch(() => {});
  }

  function pruneFeedAdNodes() {
    const now = Date.now();
    if (now - state.lastCleanupTs < 500) return;
    state.lastCleanupTs = now;
    setTimeout(() => {
      document.querySelectorAll(AD_PRUNE_DOM_SELECTORS).forEach((el) => {
        try { el.remove(); } catch {}
      });
    }, 0);
  }

  function parseUrlStartSeconds() {
    try {
      const t = new URLSearchParams(location.search).get('t') || '';
      if (!t) return 0;
      if (/^\\d+$/.test(t)) return Number(t);
      let total = 0;
      const h = t.match(/(\\d+)h/); if (h) total += Number(h[1]) * 3600;
      const m = t.match(/(\\d+)m/); if (m) total += Number(m[1]) * 60;
      const s = t.match(/(\\d+)s/); if (s) total += Number(s[1]);
      return total;
    } catch {
      return 0;
    }
  }

  function triggerPostAdReload(reason) {
    if (state.postAdReloaded || !state.videoId) return false;
    const player = getPlayer();
    if (!player || typeof player.loadVideoById !== 'function') return false;
    state.postAdReloaded = true;
    const resumeAt = state.lastContentTimeSec > 3
      ? Math.floor(state.lastContentTimeSec)
      : parseUrlStartSeconds();
    try {
      player.loadVideoById(state.videoId, resumeAt);
      logTransition('POST_AD_RELOAD', reason + ':' + state.videoId + '@' + resumeAt);
      return true;
    } catch {
      return false;
    }
  }

  const POST_AD_RESUME_DELAYS = [0, 120, 260, 450, 700, 1000, 1400, 1900];

  function resumeContentIfStalled(attempt = 0, vidSnapshot = state.videoId) {
    if (state.quarantined || state.videoId !== vidSnapshot || !state.pendingPostAdResume) return;
    const video = getMainVideo();
    const player = getPlayer();
    if (!video) {
      if (attempt + 1 < POST_AD_RESUME_DELAYS.length) {
        setTimeout(() => resumeContentIfStalled(attempt + 1, vidSnapshot), POST_AD_RESUME_DELAYS[attempt + 1]);
      }
      return;
    }
    if (!video.paused && video.currentTime > 0.25 && video.readyState >= 3) {
      state.pendingPostAdResume = false;
      return;
    }
    // If YouTube's SABR backoff still stalls chunk 1 ~700ms after EXIT_AD (even if ad's last frame
    // momentarily held readyState === 2), rescue playback once without resetting mid-roll / ?t= links.
    if (attempt >= 3 && !state.postAdReloaded && video.readyState < 3 && video.currentTime < 1.5) {
      triggerPostAdReload('stall-rescue');
    }
    if (video.paused) {
      try {
        if (player && typeof player.playVideo === 'function') player.playVideo();
      } catch {}
      video.play().catch(() => {});
      if (attempt === 0 || attempt === 3) logTransition('POST_AD_RESUME', 'try=' + attempt + ',rs=' + video.readyState);
    }
    if (attempt + 1 < POST_AD_RESUME_DELAYS.length) {
      setTimeout(() => resumeContentIfStalled(attempt + 1, vidSnapshot), POST_AD_RESUME_DELAYS[attempt + 1]);
    } else {
      state.pendingPostAdResume = false;
    }
  }

  function resetForNewVideo(nextVideoId) {
    const prevRate = clampUserSpeed(state.userPlaybackRate);
    const prevMuted = state.quarantined ? state.userMuted : (getMainVideo()?.muted ?? state.userMuted);
    state.videoId = nextVideoId;
    state.trackKind = 'UNKNOWN';
    state.userPlaybackRate = prevRate;
    state.userMuted = prevMuted;
    state.quarantined = false;
    state.adStartedAtMs = 0;
    state.cleanConfirmStreak = 0;
    state.emptiedRecoveriesLeft = MAX_EMPTIED_RECOVERIES;
    state.pendingPostAdResume = false;
    state.postAdReloaded = false;
    state.lastContentTimeSec = 0;
    state.lastWatchCt = -1;
    state.lastWatchAdvanceAt = 0;
    state.nudgeCount = 0;
    state.lastSeekedAdKey = '';
    state.waitingCount = 0;
    state.stalledCount = 0;
    state.emptiedCount = 0;
    logTransition('VIDEO_RESET', nextVideoId || 'feed');

    const video = getMainVideo();
    removeLegacyCurtains();
    if (video) {
      if (video.playbackRate > MAX_USER_SPEED || video.playbackRate < MIN_USER_SPEED) {
        video.playbackRate = prevRate;
      }
      if (video.muted !== prevMuted) {
        video.muted = prevMuted;
      }
    }
    loadSponsorSegments(nextVideoId);
  }

  // ---------------------------------------------------------------------------
  // 6. CORE EVALUATION LOOP (Zero-Reflow Adaptive Scheduler)
  // ---------------------------------------------------------------------------
  function evaluateTwinCore(force = false) {
    const now = Date.now();
    const minInterval = state.quarantined ? 25 : 280;
    const currentVid = getUrlVideoId();
    const playerNow = getPlayer();
    const urgentAdClass = Boolean(
      playerNow && (playerNow.classList.contains('ad-showing') || playerNow.classList.contains('ad-interrupting'))
    );
    const urgentTransition = currentVid !== state.videoId || (urgentAdClass && !state.quarantined);
    if (!urgentTransition && !force && now - state.lastEvalTs < minInterval) return;
    if (!urgentTransition && force && now - state.lastEvalTs < 20) return;
    state.lastEvalTs = now;

    try {
      if (currentVid !== state.videoId) {
        resetForNewVideo(currentVid);
      }

      ensureCosmeticStyles();
      const player = getPlayer();
      const video = getMainVideo();

      if (player && player !== observedPlayer) {
        attachPlayerObserver(player);
      }
      if (video) {
        attachVideoTelemetry(video);
      }

      pruneFeedAdNodes();

      if (window.__vyroYTSafeMode) return;

      // Remove "Ad blockers are not allowed" enforcement dialog if present
      const enf = document.querySelector('ytd-enforcement-message-view-model');
      if (enf) {
        const dlg = enf.closest('tp-yt-paper-dialog') || enf;
        try { dlg.remove(); } catch {}
        state.pendingPostAdResume = true;
        resumeContentIfStalled(0, state.videoId);
      }

      if (!player || !video) return;

      const onWatchNow = location.pathname.indexOf('/watch') === 0 || location.pathname.indexOf('/shorts') === 0;
      if (onWatchNow && !state.postAdReloaded && player.querySelector('.ytp-error-content-wrap-reason')) {
        if (triggerPostAdReload('ytp-error-recover')) return;
      }

      // Graceful Safe Mode: if a native HTML5 video element error occurs, drop cosmetic CSS cleanly
      if (video.error) {
        window.__vyroYTSafeMode = 1;
        const s1 = document.getElementById('__vyro_ad_hide');
        if (s1) s1.remove();
        const s2 = document.getElementById('vyro-youtube-cosmetic-shield');
        if (s2) s2.remove();
        window.__vyroYTStatus = { state: 'safe-mode', message: 'Video element error detected; switched to safe mode.' };
        logTransition('SAFE_MODE', String(video.error.code || 'err'));
        return;
      }

      wireMediaSession(video, player);

      const signals = collectSignals(player, video);
      const result = classify(signals, state.trackKind);
      state.lastScore = result.score;
      state.lastReasons = result.reasons;

      if (result.kind === 'AD') {
        if (!state.quarantined) {
          state.userPlaybackRate = clampUserSpeed(video.playbackRate);
          state.userMuted = video.muted;
          state.quarantined = true;
          state.adStartedAtMs = now;
          state.adsBlockedSession += 1;
          state.cleanConfirmStreak = 0;
          logTransition('ENTER_AD', result.reasons.join(','));
        }
        state.trackKind = 'AD';
        eliminateActiveAd(video, player, signals);
      } else if (result.kind === 'CONTENT') {
        if (state.quarantined) {
          state.cleanConfirmStreak += 1;
          const obviousContent = !signals.hasAdClass && signals.durationSec >= MAX_AD_DURATION;
          if (!obviousContent && state.cleanConfirmStreak < CLEAN_CONFIRM_NEEDED) {
            eliminateActiveAd(video, player, signals);
          } else {
            state.lastAdDurationMs = state.adStartedAtMs ? now - state.adStartedAtMs : 0;
            state.quarantined = false;
            state.adStartedAtMs = 0;
            state.cleanConfirmStreak = 0;
            state.lastSeekedAdKey = '';
            state.trackKind = 'CONTENT';
            video.playbackRate = clampUserSpeed(state.userPlaybackRate);
            video.muted = state.userMuted;
            state.pendingPostAdResume = true;
            removeLegacyCurtains();
            logTransition('EXIT_AD', 'ms=' + state.lastAdDurationMs);
            // Bypass YouTube's ~5.8s post-ad SABR chunk-1 holdback (preserves mid-roll & ?t= timestamps).
            // Guarded strictly to once per videoId so it can never loop.
            if (video.readyState < 2 || video.currentTime < 0.05) {
              triggerPostAdReload('exit-ad');
            }
            resumeContentIfStalled(0, state.videoId);
          }
        } else {
          state.trackKind = 'CONTENT';
          if (video.currentTime > 1 && video.readyState >= 2) {
            state.lastContentTimeSec = video.currentTime;
          }
          if (
            video.readyState >= 2 &&
            video.paused &&
            video.currentTime < 0.5 &&
            !video.__vyroAutoStarted &&
            (location.pathname.indexOf('/watch') === 0 || location.pathname.indexOf('/shorts') === 0)
          ) {
            video.__vyroAutoStarted = 1;
            video.play().catch(() => {});
          }
          if (video.playbackRate >= MIN_USER_SPEED && video.playbackRate <= MAX_USER_SPEED) {
            state.userPlaybackRate = video.playbackRate;
          }
          healContentChannel(video);
        }
      } else {
        // UNKNOWN: guard against speed leak across Video 1 -> Video 2 transitions
        if (!state.quarantined && (video.playbackRate > MAX_USER_SPEED || video.playbackRate < MIN_USER_SPEED)) {
          video.playbackRate = clampUserSpeed(state.userPlaybackRate);
          logTransition('HEAL_UNKNOWN_SPEED', state.userPlaybackRate);
        }
      }
    } finally {
      scheduleNextTick();
    }
  }

  function scheduleNextTick() {
    if (schedulerTimer) {
      clearTimeout(schedulerTimer);
      schedulerTimer = null;
    }
    const delay = state.quarantined ? 25 : 320;
    schedulerTimer = setTimeout(() => evaluateTwinCore(false), delay);
  }

  function attachPlayerObserver(player) {
    if (playerObserver) {
      try { playerObserver.disconnect(); } catch {}
    }
    observedPlayer = player;
    playerObserver = new MutationObserver(() => {
      evaluateTwinCore(true);
    });
    playerObserver.observe(player, {
      attributes: true,
      attributeFilter: ['class'],
      childList: true,
      subtree: false,
    });
  }

  function attachVideoTelemetry(video) {
    if (attachedVideoEvents.has(video)) return;
    attachedVideoEvents.add(video);

    video.addEventListener('waiting', () => { state.waitingCount += 1; });
    video.addEventListener('stalled', () => { state.stalledCount += 1; });
    ['durationchange', 'loadedmetadata', 'canplay', 'playing', 'progress'].forEach((evtName) => {
      video.addEventListener(evtName, () => {
        const p = getPlayer();
        if (state.quarantined || (p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')))) {
          evaluateTwinCore(true);
        } else if (state.pendingPostAdResume && (evtName === 'canplay' || evtName === 'loadedmetadata')) {
          resumeContentIfStalled(0, state.videoId);
        } else if (state.pendingPostAdResume && evtName === 'playing' && video.currentTime > 0.15) {
          state.pendingPostAdResume = false;
        }
      });
    });
    video.addEventListener('ratechange', () => {
      if (!state.quarantined && (video.playbackRate > MAX_USER_SPEED || video.playbackRate < MIN_USER_SPEED)) {
        video.playbackRate = clampUserSpeed(state.userPlaybackRate);
        logTransition('RATECHANGE_HEAL_SPEED', state.userPlaybackRate);
      }
    });
    video.addEventListener('emptied', () => {
      state.emptiedCount += 1;
      if (state.emptiedRecoveriesLeft <= 0) return;
      state.emptiedRecoveriesLeft -= 1;
      const vidSnapshot = state.videoId;
      setTimeout(() => {
        if (state.videoId !== vidSnapshot) return;
        const v = getMainVideo();
        const p = getPlayer();
        if (v && v.paused && v.readyState === 0 && !state.quarantined) {
          try {
            if (p && typeof p.playVideo === 'function') p.playVideo();
          } catch {}
          v.play().catch(() => {});
          logTransition('EMPTIED_RECOVER', vidSnapshot);
        }
      }, 380);
    });
    video.addEventListener('timeupdate', () => {
      // Safety net: snap leaked fast-forward rates back immediately on CONTENT
      if (!state.quarantined && (video.playbackRate > MAX_USER_SPEED || video.playbackRate < MIN_USER_SPEED)) {
        video.playbackRate = clampUserSpeed(state.userPlaybackRate);
        logTransition('TIMEUPDATE_HEAL_SPEED', state.userPlaybackRate);
      }
      // SponsorBlock segment skipping (Channel A only — NEVER cold-seek while readyState < 2!)
      if (!state.quarantined && sponsorSegments.length > 0 && video.readyState >= 2) {
        const t = video.currentTime;
        if (t > 0.25) {
          for (const [start, end] of sponsorSegments) {
            if (t >= start && t < end - 0.25) {
              video.currentTime = end;
              logTransition('SPONSOR_SKIP', start + '->' + end);
              break;
            }
          }
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 7. SPONSORBLOCK & AUDIO DSP (Channel A Only)
  // ---------------------------------------------------------------------------
  async function loadSponsorSegments(vid) {
    if (!vid || vid === sponsorVideoId) return;
    sponsorVideoId = vid;
    if (sponsorCache.has(vid)) {
      sponsorSegments = sponsorCache.get(vid);
      return;
    }
    sponsorSegments = [];
    try {
      const cats = encodeURIComponent(JSON.stringify(['sponsor', 'intro', 'outro', 'selfpromo']));
      const resp = await fetch('https://sponsor.ajay.app/api/skipSegments?videoID=' + encodeURIComponent(vid) + '&categories=' + cats);
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data)) {
          const parsed = data
            .map((entry) => entry && entry.segment)
            .filter((seg) => Array.isArray(seg) && seg.length === 2 && Number.isFinite(seg[0]) && Number.isFinite(seg[1]));
          sponsorCache.set(vid, parsed);
          if (sponsorVideoId === vid) sponsorSegments = parsed;
        }
      }
    } catch {}
  }

  function ensureAudioChain(video) {
    if (!video || attachedAudioVideo === video) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      const source = audioCtx.createMediaElementSource(video);
      eqFilters = EQ_FREQS.map((freq, idx) => {
        const filter = audioCtx.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.0;
        filter.gain.value = 0;
        return filter;
      });
      gainNode = audioCtx.createGain();
      gainNode.gain.value = 1.0;

      let prev = source;
      for (const f of eqFilters) {
        prev.connect(f);
        prev = f;
      }
      prev.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      attachedAudioVideo = video;
    } catch {}
  }

  // SPA navigation lifecycle listeners (catch every m.youtube.com Video 1 -> Video 2 change!)
  document.addEventListener('DOMContentLoaded', () => {
    evaluateTwinCore(true);
  });
  document.addEventListener('yt-page-data-updated', () => {
    evaluateTwinCore(true);
  });
  document.addEventListener('yt-navigate-start', () => {
    const nextVid = getUrlVideoId();
    if (nextVid !== state.videoId) resetForNewVideo(nextVid);
    evaluateTwinCore(true);
  });
  document.addEventListener('yt-navigate-finish', () => {
    const nextVid = getUrlVideoId();
    resetForNewVideo(nextVid);
    evaluateTwinCore(true);
  });
  window.addEventListener('popstate', () => {
    const nextVid = getUrlVideoId();
    if (nextVid !== state.videoId) resetForNewVideo(nextVid);
    evaluateTwinCore(true);
  });

  // ---------------------------------------------------------------------------
  // 8. PUBLIC BRIDGE API (DJ Deck + Diagnostics Telemetry)
  // ---------------------------------------------------------------------------
  window.__vyroTwinCore = {
    getTelemetry() {
      const v = getMainVideo();
      let bufEnd = 0;
      if (v && v.buffered && v.buffered.length > 0) {
        bufEnd = Number(v.buffered.end(v.buffered.length - 1).toFixed(2));
      }
      const cur = v ? Number(v.currentTime.toFixed(2)) : 0;
      return {
        videoId: state.videoId,
        trackKind: state.trackKind,
        quarantined: state.quarantined,
        adScore: state.lastScore,
        adReasons: state.lastReasons,
        adsBlockedSession: state.adsBlockedSession,
        lastAdDurationMs: state.lastAdDurationMs,
        userPlaybackRate: state.userPlaybackRate,
        actualPlaybackRate: v ? v.playbackRate : 1,
        currentTime: cur,
        bufferedEnd: bufEnd,
        bufferedAheadSec: Number(Math.max(0, bufEnd - cur).toFixed(2)),
        paused: v ? v.paused : true,
        readyState: v ? v.readyState : 0,
        networkState: v ? v.networkState : 0,
        videoWidth: v ? v.videoWidth : 0,
        videoHeight: v ? v.videoHeight : 0,
        waitingCount: state.waitingCount,
        stalledCount: state.stalledCount,
        emptiedCount: state.emptiedCount,
        transitions: state.transitions.slice(-10),
      };
    },
    evaluateNow() {
      evaluateTwinCore(true);
      return this.getTelemetry();
    },
    resetClean() {
      const v = getMainVideo();
      const resumeAt = v && v.currentTime > 1 ? Math.floor(v.currentTime) : parseUrlStartSeconds();
      state.postAdReloaded = false;
      state.nudgeCount = 0;
      state.quarantined = false;
      state.pendingPostAdResume = true;
      state.lastWatchAdvanceAt = Date.now();
      const p = getPlayer();
      if (state.videoId && p && typeof p.loadVideoById === 'function') {
        try {
          p.loadVideoById(state.videoId, resumeAt);
          logTransition('MANUAL_RESET_CLEAN', state.videoId + '@' + resumeAt);
          return this.getTelemetry();
        } catch {}
      }
      if (v) { v.play().catch(() => {}); }
      return this.getTelemetry();
    },
  };

  window.__vyroExecYouTube = (cmd) => {
    const video = getMainVideo();
    const player = getPlayer();
    if (video) ensureAudioChain(video);
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    switch (cmd.type) {
      case 'togglePlay':
        if (video) {
          if (video.paused) video.play().catch(() => {});
          else video.pause();
        }
        break;
      case 'play':
        if (video && video.paused) video.play().catch(() => {});
        break;
      case 'pause':
        if (video && !video.paused) video.pause();
        break;
      case 'seek':
        if (video && Number.isFinite(cmd.seconds)) video.currentTime = cmd.seconds;
        break;
      case 'seekDelta':
        if (video && Number.isFinite(cmd.delta)) video.currentTime = Math.max(0, video.currentTime + cmd.delta);
        break;
      case 'setSpeed':
        if (video && Number.isFinite(cmd.speed)) {
          const clamped = clampUserSpeed(cmd.speed);
          state.userPlaybackRate = clamped;
          if (!state.quarantined) video.playbackRate = clamped;
        }
        break;
      case 'setEq': {
        const gains = EQ_GAINS[cmd.eq] || EQ_GAINS.flat;
        eqFilters.forEach((f, idx) => { f.gain.value = gains[idx] ?? 0; });
        break;
      }
      case 'setLoudness':
        if (gainNode && Number.isFinite(cmd.loudness)) {
          gainNode.gain.value = Math.min(2.0, Math.max(0.5, cmd.loudness / 100));
        }
        break;
      case 'setStealth144p':
        if (player && typeof player.setPlaybackQualityRange === 'function') {
          if (cmd.enabled) player.setPlaybackQualityRange('tiny', 'tiny');
          else player.setPlaybackQualityRange('auto', 'hd2160');
        }
        break;
      case 'next': {
        const nextBtn = document.querySelector('.ytp-next-button');
        if (nextBtn instanceof HTMLElement) nextBtn.click();
        break;
      }
      case 'prev':
        history.back();
        break;
      case 'resetStream':
        if (window.__vyroTwinCore && typeof window.__vyroTwinCore.resetClean === 'function') {
          window.__vyroTwinCore.resetClean();
        }
        break;
      default:
        break;
    }
    return window.__vyroCollectMediaState();
  };

  window.__vyroCollectRelated = () => {
    const items = Array.from(document.querySelectorAll('ytd-compact-video-renderer, ytm-video-with-context-renderer')).slice(0, 8);
    return items.map((el, index) => {
      const anchor = el.querySelector('a#thumbnail, a.compact-media-item-image, a[href*="/watch"]');
      const titleEl = el.querySelector('#video-title, .compact-media-item-headline');
      const channelEl = el.querySelector('#channel-name, .compact-media-item-byline');
      const durationEl = el.querySelector('span.ytd-thumbnail-overlay-time-status-renderer, .badge-shape-wiz__text');
      const imgEl = el.querySelector('img');
      const href = anchor ? anchor.getAttribute('href') || '' : '';
      const fullUrl = href.startsWith('http') ? href : href ? 'https://www.youtube.com' + href : location.href;
      const vidMatch = fullUrl.match(/[?&]v=([a-zA-Z0-9_-]{6,})/);
      const videoId = vidMatch ? vidMatch[1] : 'rel-' + index;
      return {
        id: videoId,
        title: (titleEl && titleEl.textContent || 'Related Track').trim(),
        channel: (channelEl && channelEl.textContent || 'YouTube').trim(),
        duration: (durationEl && durationEl.textContent || '03:40').trim(),
        artwork: (imgEl && (imgEl.getAttribute('src') || imgEl.getAttribute('data-thumb'))) || ('https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg'),
        url: fullUrl,
      };
    });
  };

  window.__vyroCollectMediaState = () => {
    const video = getMainVideo();
    const titleEl = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, .slim-video-information-title');
    const channelEl = document.querySelector('#owner #channel-name a, .slim-owner-channel-name');
    const videoId = getUrlVideoId();
    return {
      active: Boolean(video),
      videoId,
      title: (titleEl && titleEl.textContent || document.title.replace(' - YouTube', '')).trim(),
      channel: (channelEl && channelEl.textContent || 'YouTube Native').trim(),
      artwork: videoId ? 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg' : '',
      url: location.href,
      isPlaying: video ? !video.paused : false,
      currentTime: video ? Number(video.currentTime || 0) : 0,
      duration: video && Number.isFinite(video.duration) ? Number(video.duration) : 0,
      speed: state.userPlaybackRate,
      adBlockedCount: state.adsBlockedSession,
      queue: window.__vyroCollectRelated(),
    };
  };

  // Start immediately
  if (state.videoId) loadSponsorSegments(state.videoId);
  evaluateTwinCore(true);
})();
`;
}
