import { describe, expect, it } from 'vitest';
// @ts-expect-error jsdom ships no types
import { JSDOM } from 'jsdom';
import { buildStreamAdShieldScript } from '../src/engine/streamAdShield';

const wait = () => new Promise((r) => setTimeout(r, 300));

interface JsdomLikeWindow {
  document: Document;
  Element: typeof Element;
  eval: (code: string) => unknown;
  close: () => void;
}

function setup(url: string) {
  const dom = new JSDOM('<div id="p" class="jwplayer"><video></video></div>', { url, runScripts: 'outside-only' });
  const win = dom.window as unknown as JsdomLikeWindow;
  const player = win.document.getElementById('p') as HTMLElement;
  const video = win.document.querySelector('video') as HTMLVideoElement;
  const media: { duration: number; currentTime: number; paused: boolean; muted: boolean; playbackRate: number } = {
    duration: 20,
    currentTime: 1,
    paused: false,
    muted: false,
    playbackRate: 1,
  };
  for (const key of Object.keys(media) as (keyof typeof media)[]) {
    Object.defineProperty(video, key, {
      get: () => media[key],
      set: (v: number | boolean) => {
        (media as Record<keyof typeof media, number | boolean>)[key] = v;
      },
    });
  }
  win.eval(buildStreamAdShieldScript());
  return { dom, player, media };
}

describe('stream ad shield', () => {
  it('skips a marked ad, then restores sound and speed', async () => {
    const { dom, player, media } = setup('https://stream.example/watch');
    player.classList.add('jw-flag-ads');
    await wait();
    expect(media).toMatchObject({ currentTime: 19.75, muted: true, playbackRate: 16 });
    player.classList.remove('jw-flag-ads');
    await wait();
    expect(media).toMatchObject({ muted: false, playbackRate: 1 });
    dom.window.close();
  });
  it('leaves normal video and YouTube alone', async () => {
    for (const [url, adClass] of [['https://stream.example/', ''], ['https://www.youtube.com/', 'jw-flag-ads']]) {
      const { dom, player, media } = setup(url);
      if (adClass) player.classList.add(adClass);
      await wait();
      expect(media).toMatchObject({ currentTime: 1, muted: false, playbackRate: 1 });
      dom.window.close();
    }
  });

  it('detects a short ad inside a long video from several clues', async () => {
    const { dom, player, media } = setup('https://stream.example/film');
    Object.assign(media, { duration: 5400, currentTime: 900 });
    await wait();
    player.className = 'player midroll';
    Object.assign(media, { duration: 30, currentTime: 1 });
    await wait();
    expect(media.currentTime).toBe(29.75);
    player.className = 'player';
    Object.assign(media, { duration: 5400, currentTime: 900 });
    await wait();
    expect(media).toMatchObject({ currentTime: 900, muted: false, playbackRate: 1 });
    dom.window.close();
  });
  it('never skips on length alone, or a long video with ad-like markup', async () => {
    for (const [duration, className] of [[30, 'player'], [5400, 'jwplayer jw-flag-ads preroll']] as const) {
      const { dom, player, media } = setup('https://stream.example/clip');
      player.className = className;
      media.duration = duration;
      await wait();
      expect(media).toMatchObject({ currentTime: 1, muted: false, playbackRate: 1 });
      dom.window.close();
    }
  });
  it('uses "Skip Ad" wording drawn over the video', async () => {
    const { dom, player, media } = setup('https://stream.example/show');
    const win = dom.window as unknown as JsdomLikeWindow;
    win.Element.prototype.getBoundingClientRect = () =>
      ({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({}) });
    player.className = 'player';
    player.insertAdjacentHTML('beforeend', '<span>Skip Ad</span>');
    await wait();
    expect(media.currentTime).toBe(19.75);
    dom.window.close();
  });
});
