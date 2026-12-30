import type { EqPreset, RelatedTrack, YouTubeMediaState } from '../shared/types';

export const EQ_PRESET_GAINS: Record<EqPreset, number[]> = {
  flat: [0, 0, 0, 0, 0],
  warm: [3, 2, 0, -1, -2],
  bass: [7, 4, 0, 0, 1],
  vocal: [-2, 0, 4, 5, 2],
};

export function createInitialYouTubeMediaState(): YouTubeMediaState {
  return {
    active: true,
    videoId: 'jfKfPfyJRdk',
    title: 'lofi hip hop radio - beats to relax/study to',
    channel: 'Lofi Girl · Native YouTube',
    artwork: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    isPlaying: false,
    currentTime: 0,
    duration: 285,
    speed: 1,
    eq: 'warm',
    loudness: 100,
    sleepTimerMinutes: 0,
    stealth144p: false,
    pocketGuard: false,
    shuffle: false,
    repeat: false,
    subtitlesEnabled: false,
    queue: [
      {
        id: '4xDzrJKXOOY',
        title: 'synthwave radio - chill synth / retro beats',
        channel: 'Lofi Girl Synthwave',
        duration: 'LIVE',
        artwork: 'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg',
        url: 'https://www.youtube.com/watch?v=4xDzrJKXOOY',
      },
      {
        id: '5qap5aO4i9A',
        title: 'Night Drive Ambient Sessions',
        channel: 'Analog Audio Lab',
        duration: '42:18',
        artwork: 'https://i.ytimg.com/vi/jfKfPfyJRdk/mqdefault.jpg',
        url: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
      },
      {
        id: 'DWcJFNfaw9c',
        title: 'Midnight Study Radio — Tokyo Rain',
        channel: 'Klang Studio',
        duration: '1:04:12',
        artwork: 'https://i.ytimg.com/vi/DWcJFNfaw9c/hqdefault.jpg',
        url: 'https://www.youtube.com/watch?v=DWcJFNfaw9c',
      },
    ],
  };
}

/**
 * Injectable native YouTube Shield & DJ Deck runtime:
 * - Preserves youtube.com, Google auth, comments, and all normal video playback.
 * - Strips adPlacements/playerAds from player JSON responses so ads never load (0ms delay).
 * - Instant micro-tick skip fallback for any residual ad slots without stalling or muting the real video.
 */
export function buildYouTubeShieldScript(): string {
  return `
(() => {
  if (window.__vyroYouTubeShieldActive) return;
  window.__vyroYouTubeShieldActive = true;

  const isYouTube = /(^|\\.)youtube\\.com$/i.test(location.hostname);
  if (!isYouTube) return;

  function pruneAdKeys(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    if ('adPlacements' in obj) obj.adPlacements = [];
    if ('playerAds' in obj) obj.playerAds = [];
    if ('adSlots' in obj) obj.adSlots = [];
    if ('adBreakHeartbeatParams' in obj) delete obj.adBreakHeartbeatParams;
    return obj;
  }

  // Strip ad metadata from initial bootstrap object if present
  try {
    if (window.ytInitialPlayerResponse) pruneAdKeys(window.ytInitialPlayerResponse);
  } catch {}

  // Intercept /youtubei/v1/player responses to strip ad payloads before player instantiation
  if (!window.__vyroFetchPatched && typeof window.fetch === 'function') {
    window.__vyroFetchPatched = true;
    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const resp = await origFetch(input, init);
      try {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.includes('/youtubei/v1/player') || url.includes('/youtubei/v1/next')) {
          const clone = resp.clone();
          const text = await clone.text();
          if (text.includes('adPlacements') || text.includes('playerAds') || text.includes('adSlots')) {
            const parsed = JSON.parse(text);
            const hasAds =
              (Array.isArray(parsed?.adPlacements) && parsed.adPlacements.length > 0) ||
              (Array.isArray(parsed?.playerAds) && parsed.playerAds.length > 0) ||
              (Array.isArray(parsed?.adSlots) && parsed.adSlots.length > 0);
            if (hasAds) {
              const cleaned = JSON.stringify(pruneAdKeys(parsed));
              const headers = new Headers(resp.headers);
              headers.delete('content-length');
              headers.delete('content-encoding');
              return new Response(cleaned, {
                status: resp.status,
                statusText: resp.statusText,
                headers,
              });
            }
          }
        }
      } catch {}
      return resp;
    };
  }

  const styleId = 'vyro-youtube-cosmetic-shield';
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = [
      'ytd-ad-slot-renderer,',
      'ytd-in-feed-ad-layout-renderer,',
      'ytd-banner-promo-renderer,',
      'ytd-promoted-sparkles-web-renderer,',
      'ytm-promoted-sparkles-web-renderer,',
      '.ytd-merch-shelf-renderer,',
      '.ytp-ad-overlay-container,',
      '.ytp-ad-text-overlay,',
      'tp-yt-paper-dialog:has(ytd-enforcement-message-view-model),',
      'ytd-enforcement-message-view-model { display: none !important; }'
    ].join('\\n');
    (document.head || document.documentElement).appendChild(style);
  }

  let audioCtx = null;
  let gainNode = null;
  let eqFilters = [];
  let attachedVideo = null;
  let adBlockedCount = 0;
  let mutedDuringAd = false;
  let savedMuted = false;

  const EQ_GAINS = {
    flat: [0, 0, 0, 0, 0],
    warm: [3, 2, 0, -1, -2],
    bass: [7, 4, 0, 0, 1],
    vocal: [-2, 0, 4, 5, 2],
  };
  const FREQS = [60, 230, 910, 3600, 14000];

  function ensureAudioChain(video) {
    if (!video || attachedVideo === video) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      const source = audioCtx.createMediaElementSource(video);
      eqFilters = FREQS.map((freq, idx) => {
        const filter = audioCtx.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === FREQS.length - 1 ? 'highshelf' : 'peaking';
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
      attachedVideo = video;
    } catch {
      // Leave native HTML5 audio pipeline intact on cross-origin elements
    }
  }

  function handleResidualAdState() {
    const player = document.getElementById('movie_player');
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (!video) return;

    const adActive = Boolean(
      player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'))
    );

    if (adActive) {
      adBlockedCount += 1;
      if (!mutedDuringAd) {
        savedMuted = video.muted;
        mutedDuringAd = true;
      }
      video.muted = true;
      const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern');
      if (skipBtn instanceof HTMLElement) skipBtn.click();
      if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.05) {
        video.currentTime = video.duration;
      }
      if (video.paused) video.play().catch(() => {});
    } else if (mutedDuringAd) {
      video.muted = savedMuted;
      mutedDuringAd = false;
    }

    const dismissBtn = document.querySelector('ytd-enforcement-message-view-model #dismiss-button button');
    if (dismissBtn instanceof HTMLElement) {
      dismissBtn.click();
      if (video.paused) video.play().catch(() => {});
    }
  }

  const observer = new MutationObserver(() => {
    handleResidualAdState();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });

  document.addEventListener('yt-navigate-finish', () => {
    handleResidualAdState();
    const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (v && v.paused) v.play().catch(() => {});
  });

  window.__vyroExecYouTube = (cmd) => {
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const player = document.getElementById('movie_player');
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
        if (video && Number.isFinite(cmd.speed)) video.playbackRate = Math.min(2.5, Math.max(0.75, cmd.speed));
        break;
      case 'setEq': {
        const gains = EQ_GAINS[cmd.eq] || EQ_GAINS.flat;
        eqFilters.forEach((f, idx) => {
          f.gain.value = gains[idx] ?? 0;
        });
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
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const titleEl = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, .slim-video-information-title');
    const channelEl = document.querySelector('#owner #channel-name a, .slim-owner-channel-name');
    const vidMatch = location.href.match(/[?&]v=([a-zA-Z0-9_-]{6,})/);
    const videoId = vidMatch ? vidMatch[1] : '';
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
      speed: video ? Number(video.playbackRate || 1) : 1,
      adBlockedCount,
      queue: window.__vyroCollectRelated(),
    };
  };
})();
`;
}

export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.slice(1) || null;
    }
    return parsed.searchParams.get('v');
  } catch {
    return null;
  }
}

export function mergeRelatedTracks(existing: RelatedTrack[], incoming: RelatedTrack[]): RelatedTrack[] {
  const seen = new Set<string>();
  const merged: RelatedTrack[] = [];
  for (const item of [...incoming, ...existing]) {
    if (!item.url || seen.has(item.url)) continue;
    seen.add(item.url);
    merged.push(item);
  }
  return merged.slice(0, 12);
}
