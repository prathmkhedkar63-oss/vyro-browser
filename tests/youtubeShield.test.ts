import { describe, expect, it } from 'vitest';
import {
  buildYouTubeShieldScript,
  createInitialYouTubeMediaState,
  extractYouTubeVideoId,
  mergeRelatedTracks,
} from '../src/engine/youtubeShield';

describe('YouTube Native Shield & DJ Engine', () => {
  it('preserves official youtube.com and never redirects to alternative frontends', () => {
    const script = buildYouTubeShieldScript();
    expect(script).toContain('youtube\\.com');
    expect(script).not.toContain('invidious');
    expect(script).not.toContain('piped');
    expect(script).toContain('ytd-enforcement-message-view-model');
    expect(script).toContain('ytInitialPlayerResponse');
    expect(script).toContain('__vyroTwinCoreActive');
    expect(script).toContain('__vyro_ad_hide');
    expect(script).toContain('opacity:0!important');
    expect(script).toContain('__vyroYTSafeMode');
    expect(script).toContain('requestAnimationFrame');
    expect(script).toContain('loadVideoById');
    expect(script).toContain('POST_AD_RELOAD');
    expect(script).toContain('mediaSession');
    expect(script).toContain('removeLegacyCurtains');
    expect(script).not.toContain('SKIPPING AD');
    expect(script).toContain('SAFE_AD_SPEED = 16');
    expect(script).toContain('Visit Advertiser');
    expect(script).toContain('resetForNewVideo');
    expect(script).toContain('finally {\n      scheduleNextTick();\n    }');
    expect(script).not.toContain('window.__vyroPlayerFetchPatched');
    expect(script).not.toContain('window.__vyroJsonParsePatched');
    expect(script).not.toContain('Response.prototype.json =');
    expect(script).not.toContain('playbackRate = 16');
    expect(script).toContain('sponsor.ajay.app');
    expect(script).toContain('adPlacements');
    expect(script).toContain("setPlaybackQualityRange('tiny', 'tiny')");
    expect(script).toContain("setPlaybackQualityRange('auto', 'hd2160')");
  });

  it('extracts video IDs and deduplicates related tracks cleanly', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=jfKfPfyJRdk')).toBe('jfKfPfyJRdk');
    expect(extractYouTubeVideoId('https://youtu.be/4xDzrJKXOOY')).toBe('4xDzrJKXOOY');

    const init = createInitialYouTubeMediaState();
    const merged = mergeRelatedTracks(init.queue, [
      init.queue[0],
      {
        id: 'new1',
        title: 'Fresh Track',
        channel: 'Creator',
        duration: '04:00',
        artwork: 'https://i.ytimg.com/vi/new1/hqdefault.jpg',
        url: 'https://www.youtube.com/watch?v=new1',
      },
    ]);
    expect(merged[0].id).toBe('4xDzrJKXOOY');
    expect(merged.some((t) => t.id === 'new1')).toBe(true);
    expect(new Set(merged.map((t) => t.url)).size).toBe(merged.length);
  });
});
