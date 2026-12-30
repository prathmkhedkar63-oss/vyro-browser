/**
 * Video ad skipper for non-YouTube sites. A clip is only treated as an ad if it is short AND
 * either the player marks it or several clues agree. Length alone never triggers a skip,
 * and anything over MAX_AD_SECONDS (or live) is never touched. YouTube has its own shield.
 */
export function buildStreamAdShieldScript(): string {
  return `(() => {
  if (window.__vyroStreamShield) return;
  window.__vyroStreamShield = true;
  if (/(^|\\.)(youtube\\.com|youtu\\.be|youtube-nocookie\\.com)$/i.test(location.hostname)) return;

  // Player states that only exist while an ad is on screen (video.js, JW Player, common HTML5 players)
  const AD_STATE = '.video-js.vjs-ad-playing, .jwplayer.jw-flag-ads, .flowplayer.is-ad-playing, .plyr--ads-playing';
  const SKIP = '.videoAdUiSkipButton, .ytp-ad-skip-button, .vast-skip-button, .vjs-vast-skip-button, .jw-skip.jw-skippable, .ima-skip-button, .preroll-skip-button';
  const OVERLAY = '.vast-overlay, .vjs-overlay-ad, .jw-plugin-vast-overlay, .video-ad-overlay, .preroll-banner';
  const MAX_AD_SECONDS = 180;
  const saved = new Map();

  const AD_URL = /(doubleclick\\.net|googlesyndication\\.com|2mdn\\.net|innovid\\.com|spotxchange\\.com|adnxs\\.com|\\/(vast|preroll|midroll|adserver)\\/)/i;
  const AD_CLASS = /(^|[-_ ])(ad[-_]?(playing|showing|break|mode)|preroll|midroll|vast|ima[-_]ad)([-_ ]|$)/i;
  const AD_TEXT = /^(ad|advertisement|sponsored)(\\s*[:·•|(-]?\\s*\\d[\\d: of)]*)?$|^skip ads?\\b|^(your )?(video|content) will (play|begin|resume)/i;
  let longSeen = false;
  let page = location.href;

  // Ad wording or a skip control drawn on top of this video (banners beside the player don't count)
  function hasAdText(v) {
    const box = v.getBoundingClientRect();
    let scope = v.parentElement;
    for (let i = 0; scope && i < 3; i++, scope = scope.parentElement) {
      for (const el of scope.querySelectorAll('span, div, button, a')) {
        if (el.children.length) continue;
        const text = (el.textContent || '').trim();
        if (!text || text.length > 40 || !AD_TEXT.test(text)) continue;
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (r.width && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return true;
      }
    }
    return false;
  }

  function hasAdClass(v) {
    let el = v;
    for (let i = 0; el && i < 4 && el !== document.body; i++, el = el.parentElement) {
      if (AD_CLASS.test((el.getAttribute('class') || '') + ' ' + (el.id || ''))) return true;
    }
    return false;
  }

  function isAd(v) {
    // The real video is long: never touch long or live media
    if (!Number.isFinite(v.duration) || v.duration <= 0 || v.duration > MAX_AD_SECONDS) return false;
    if (v.closest(AD_STATE)) return true;
    let score = 0;
    if (AD_URL.test(v.currentSrc || v.src || '')) score += 3;
    if (hasAdClass(v)) score += 2;
    if (longSeen && v.duration <= 120) score += 2; // short clip interrupting a long video
    if (score < 3 && hasAdText(v)) score += 3;
    return score >= 3;
  }

  function tick() {
    if (location.href !== page) { page = location.href; longSeen = false; }
    document.querySelectorAll(SKIP).forEach((b) => { if (b.getClientRects().length) b.click(); });
    document.querySelectorAll(OVERLAY).forEach((el) => el.style.setProperty('display', 'none', 'important'));

    document.querySelectorAll('video').forEach((v) => {
      if (Number.isFinite(v.duration) && v.duration >= 600) longSeen = true;
      if (isAd(v)) {
        if (v.paused) return;
        if (!saved.has(v)) saved.set(v, { muted: v.muted, rate: v.playbackRate });
        v.muted = true;
        if (v.playbackRate !== 16) v.playbackRate = 16;
        if (v.duration - v.currentTime > 0.5) v.currentTime = v.duration - 0.25;
      } else if (saved.has(v)) {
        v.muted = saved.get(v).muted;
        v.playbackRate = saved.get(v).rate;
        saved.delete(v);
      }
    });
    saved.forEach((_old, v) => { if (!v.isConnected) saved.delete(v); });
  }

  setInterval(tick, 200);
  // React immediately when a player switches into ad mode
  new MutationObserver((list) => {
    if (list.some((m) => m.target instanceof Element && m.target.matches(AD_STATE))) tick();
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('playing', tick, true);
})();`;
}
