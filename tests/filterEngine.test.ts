import { describe, expect, it } from 'vitest';
import {
  computeTabGradient,
  evaluateNetworkRequest,
  extractDomain,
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
  });

  it('blocks known ad & tracker endpoints including YouTube ad APIs', () => {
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
