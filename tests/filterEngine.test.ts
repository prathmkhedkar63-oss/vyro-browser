import { describe, expect, it } from 'vitest';
import {
  BUILTIN_YOUTUBE_RULES_TEXT,
  computeTabGradient,
  evaluateNetworkRequest,
  extractDomain,
  isYouTubeSessionCookie,
  normalizeBrowserUrl,
} from '../src/engine/filterEngine';

describe('URL & Filter Engine', () => {
  it('normalizes domains, internal routes, and search queries', () => {
    expect(normalizeBrowserUrl('')).toBe('vyro://home');
    expect(normalizeBrowserUrl('vyro://home')).toBe('vyro://home');
    expect(normalizeBrowserUrl('youtube.com/watch?v=abc')).toBe('https://youtube.com/watch?v=abc');
    expect(normalizeBrowserUrl('privacy browser', 'duckduckgo')).toBe('https://duckduckgo.com/?q=privacy%20browser');
    expect(normalizeBrowserUrl('privacy browser', 'startpage')).toContain('startpage.com');
    expect(normalizeBrowserUrl('privacy browser', 'brave')).toContain('search.brave.com');
  });

  it('never blocks normal googlevideo.com media segments or core YouTube player/auth', () => {
    const mediaChunk = evaluateNetworkRequest(
      'https://rr3---sn-4g5e6nsz.googlevideo.com/videoplayback?expire=1800000000&itag=251&mime=audio%2Fwebm',
      'xhr',
      'https://www.youtube.com/watch?v=jfKfPfyJRdk',
      { shieldsEnabled: true, exceptions: [] },
    );
    expect(mediaChunk.blocked).toBe(false);
    expect(mediaChunk.reason).toBe('googlevideo-media-preserved');

    const playerScript = evaluateNetworkRequest(
      'https://www.youtube.com/s/player/99a1/base.js',
      'script',
      'https://www.youtube.com/watch?v=jfKfPfyJRdk',
      { shieldsEnabled: true, exceptions: [] },
    );
    expect(playerScript.blocked).toBe(false);

    const authLogin = evaluateNetworkRequest(
      'https://accounts.google.com/ServiceLogin',
      'document',
      'https://www.youtube.com',
      { shieldsEnabled: true, exceptions: [] },
    );
    expect(authLogin.blocked).toBe(false);

    // SABR playback, captions & attestation telemetry MUST never be blocked (prevents fake buffering)
    for (const allowedUrl of [
      'https://m.youtube.com/ptracking?html5=1&video_id=abc',
      'https://m.youtube.com/api/timedtext?v=abc&lang=en',
      'https://m.youtube.com/api/stats/atr?ns=yt&el=detailpage',
      'https://m.youtube.com/api/stats/playback?ns=yt',
      'https://m.youtube.com/api/stats/watchtime?ns=yt',
      'https://fonts.gstatic.com/s/roboto/v51/font.woff2',
    ]) {
      const decision = evaluateNetworkRequest(allowedUrl, 'xhr', 'https://m.youtube.com/watch?v=abc', {
        shieldsEnabled: true,
        exceptions: [],
      });
      expect(decision.blocked).toBe(false);
    }
  });

  it('blocks known ad & tracker endpoints including YouTube ad APIs and ad_break', () => {
    for (const adUrl of [
      'https://www.youtube.com/api/stats/ads?v=123',
      'https://ads.youtube.com/pagead/viewthroughconversion',
      'https://m.youtube.com/youtubei/v1/player/ad_break?prettyPrint=false',
      'https://s.youtube.com/api/stats/qoe?adformat=15_2_1',
    ]) {
      const res = evaluateNetworkRequest(adUrl, 'xhr', 'https://m.youtube.com/watch?v=123', {
        shieldsEnabled: true,
        exceptions: [],
      });
      expect(res.blocked).toBe(true);
      expect(res.category).toBe('ad');
    }
    expect(BUILTIN_YOUTUBE_RULES_TEXT).toContain('||youtube.com/youtubei/v1/player/ad_break^');
    expect(isYouTubeSessionCookie('.youtube.com')).toBe(true);
    expect(isYouTubeSessionCookie('m.youtube.com')).toBe(true);
    expect(isYouTubeSessionCookie('doubleclick.net')).toBe(false);

    const ytAd = evaluateNetworkRequest(
      'https://www.youtube.com/api/stats/ads?v=123',
      'xhr',
      'https://www.youtube.com/watch?v=123',
      { shieldsEnabled: true, exceptions: [] },
    );
    expect(ytAd.blocked).toBe(true);
    expect(ytAd.category).toBe('ad');

    const doubleclick = evaluateNetworkRequest(
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
      'script',
      'https://example.com',
      { shieldsEnabled: true, exceptions: [] },
    );
    expect(doubleclick.blocked).toBe(true);

    const tracker = evaluateNetworkRequest(
      'https://www.google-analytics.com/analytics.js',
      'script',
      'https://example.com',
      { shieldsEnabled: true, exceptions: [] },
    );
    expect(tracker.blocked).toBe(true);
    expect(tracker.category).toBe('script');
  });

  it('respects global pause and per-site exceptions', () => {
    const sitePaused = evaluateNetworkRequest(
      'https://doubleclick.net/ad.js',
      'script',
      'https://trusted-site.org/article',
      {
        shieldsEnabled: true,
        exceptions: [{ domain: 'trusted-site.org', shieldsPaused: true, updatedAt: Date.now() }],
      },
    );
    expect(sitePaused.blocked).toBe(false);

    const globalPaused = evaluateNetworkRequest(
      'https://doubleclick.net/ad.js',
      'script',
      'https://example.com',
      { shieldsEnabled: false, exceptions: [] },
    );
    expect(globalPaused.blocked).toBe(false);
  });

  it('computes deterministic domain & gradient previews', () => {
    expect(extractDomain('https://www.youtube.com/watch?v=123')).toBe('youtube.com');
    const g1 = computeTabGradient('https://youtube.com');
    const g2 = computeTabGradient('https://youtube.com');
    expect(g1).toEqual(g2);
  });
});
