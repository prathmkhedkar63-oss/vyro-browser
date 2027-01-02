import { describe, expect, it } from 'vitest';
import { buildActScript, buildObserveScript } from '../electron/pageAgent';
import { encodePageSnapshot } from '../src/engine/agentProtocol';
import { evaluateNetworkRequest } from '../src/engine/filterEngine';

describe('HELIOS-WEB Fast Observe / Act / Filter', () => {
  it('generates zero-getComputedStyle fast observe script with query terms', () => {
    const js = buildObserveScript({ mode: 'refs', query: 'watch video', maxRefs: 25 });
    expect(js).not.toContain('getComputedStyle');
    expect(js).toContain('checkVisibility');
    expect(js).toContain('isAdActive');
    expect(js).toContain('watch');
  });

  it('generates 1-call findClick act script with retryMs and exposes ad=1 in wire header', () => {
    const js = buildActScript({ kind: 'findClick', filter: '/watch\\?v=', retryMs: 800 });
    expect(js).toContain("cmd.kind === 'findClick'");
    expect(js).toContain('FIND_TARGET_NOT_FOUND');
    expect(js).toContain('800');

    const wire = encodePageSnapshot({
      hash: '1234abcd',
      tabId: 't1',
      url: 'https://www.youtube.com/watch?v=abc',
      title: 'Test',
      refs: [],
      text: '',
      media: { active: true, isPlaying: true, isAdActive: true, currentTime: 2, duration: 15, bufferedAheadSec: 10, adsBlocked: 1 },
      untrusted: true,
    });
    expect(wire).toContain('ad=1');
  });

  it('evaluates network requests with O(1) domain set lookup', () => {
    const ad = evaluateNetworkRequest('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', 'script', 'https://example.com', {
      shieldsEnabled: true,
      exceptions: [],
    });
    expect(ad.blocked).toBe(true);

    const ytCore = evaluateNetworkRequest('https://r1---sn.googlevideo.com/videoplayback?id=1', 'media', 'https://www.youtube.com/watch?v=123', {
      shieldsEnabled: true,
      exceptions: [],
    });
    expect(ytCore.blocked).toBe(false);
  });
});
