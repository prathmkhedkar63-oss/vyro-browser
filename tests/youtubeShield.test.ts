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
    expect(script).toContain('/youtubei/v1/player');
    expect(script).toContain('adPlacements');
    expect(script).toContain('savedMuted');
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
