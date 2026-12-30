import type { EqPreset, RelatedTrack, YouTubeMediaState } from '../shared/types';
import { buildTwinCoreRuntimeScript } from './vyroAdSeparator';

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
 * Injectable native YouTube TwinCore Shield & DJ Deck runtime:
 * - Delegates to VYRO TwinCore dual-channel video/ad isolation engine.
 * - Preserves youtube.com, Google auth, comments, and all normal video playback.
 * - Zero overrides of window.fetch, JSON.parse, or Response.prototype.json.
 * - Atomic per-video state reset prevents Video 1 -> Video 2 speed/buffer leaks.
 */
export function buildYouTubeShieldScript(): string {
  return buildTwinCoreRuntimeScript();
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
