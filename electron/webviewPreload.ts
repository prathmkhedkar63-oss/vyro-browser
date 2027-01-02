import { ipcRenderer, webFrame } from 'electron';

// Mask Electron navigator fingerprints + apply Google Chrome 134 Client Hints at document_start
const CHROME_CLIENT_HINTS_PATCH = `(() => {
  if (window.__vyroUaDataPatched) return;
  window.__vyroUaDataPatched = true;
  try {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
  } catch {}
  try {
    const brands = [
      { brand: 'Not:A-Brand', version: '24' },
      { brand: 'Chromium', version: '134' },
      { brand: 'Google Chrome', version: '134' },
    ];
    const fullList = [
      { brand: 'Not:A-Brand', version: '24.0.0.0' },
      { brand: 'Chromium', version: '134.0.6998.165' },
      { brand: 'Google Chrome', version: '134.0.6998.165' },
    ];
    const uaData = {
      brands,
      mobile: /Android|Mobile/i.test(navigator.userAgent),
      platform: /Android/i.test(navigator.userAgent) ? 'Android' : 'Windows',
      getHighEntropyValues: async (hints) => {
        const out = { brands, mobile: /Android|Mobile/i.test(navigator.userAgent), platform: /Android/i.test(navigator.userAgent) ? 'Android' : 'Windows' };
        if (Array.isArray(hints)) {
          if (hints.includes('fullVersionList')) out.fullVersionList = fullList;
          if (hints.includes('platformVersion')) out.platformVersion = /Android/i.test(navigator.userAgent) ? '15.0.0' : '15.0.0';
          if (hints.includes('architecture')) out.architecture = 'x86';
          if (hints.includes('bitness')) out.bitness = '64';
          if (hints.includes('uaFullVersion')) out.uaFullVersion = '134.0.6998.165';
        }
        return out;
      },
      toJSON: () => ({ brands, mobile: /Android|Mobile/i.test(navigator.userAgent), platform: /Android/i.test(navigator.userAgent) ? 'Android' : 'Windows' }),
    };
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => uaData, configurable: true });
  } catch {}
})();`;

const DESKTOP_SDR_CODEC_GUARD = `(() => {
  if (window.__vyroCodecGuardActive) return;
  window.__vyroCodecGuardActive = true;
  if (typeof MediaSource !== 'undefined' && typeof MediaSource.isTypeSupported === 'function') {
    const origIsSupported = MediaSource.isTypeSupported.bind(MediaSource);
    MediaSource.isTypeSupported = (mime) => {
      if (typeof mime === 'string') {
        const m = mime.toLowerCase();
        if (
          m.includes('vp09.02') ||
          m.includes('vp09.03') ||
          m.includes('dvhe') ||
          m.includes('dvh1') ||
          m.includes('hev1') ||
          m.includes('hvc1')
        ) {
          return false;
        }
      }
      return origIsSupported(mime);
    };
  }
})();`;

if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) {
  try {
    void webFrame.executeJavaScript(CHROME_CLIENT_HINTS_PATCH, true);
  } catch {
    // Ignore restricted contexts
  }
}

if (typeof location !== 'undefined' && /(^|\.)youtube\.com$/i.test(location.hostname)) {
  try {
    void webFrame.executeJavaScript(DESKTOP_SDR_CODEC_GUARD, true);
    const script = ipcRenderer.sendSync('vyro:get-shield-script') as string;
    if (script && typeof script === 'string') {
      void webFrame.executeJavaScript(script, true);
    }
  } catch {
    // Fallback injection runs from main process
  }
}

// Non-YouTube video ads
if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && !/(^|\.)youtube\.com$/i.test(location.hostname)) {
  try {
    const script = ipcRenderer.sendSync('vyro:get-stream-shield') as string;
    if (script) void webFrame.executeJavaScript(script, true);
  } catch {
    // Page works normally without it
  }
}

function hideDesktopScrollbars(): void {
  if (document.getElementById('vyro-hide-scrollbars')) return;
  const style = document.createElement('style');
  style.id = 'vyro-hide-scrollbars';
  style.textContent =
    'html, body, * { scrollbar-width: none !important; } html::-webkit-scrollbar, body::-webkit-scrollbar, *::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }';
  (document.head || document.documentElement)?.appendChild(style);
}

function attachScrollReporter(): void {
  let lastY = window.scrollY;
  let lastSentAt = 0;
  window.addEventListener(
    'scroll',
    () => {
      const now = Date.now();
      if (now - lastSentAt < 120) return;
      const y = window.scrollY;
      const delta = y - lastY;
      if (Math.abs(delta) > 14) {
        ipcRenderer.send('vyro:webview-scroll', delta > 0 ? 'down' : 'up');
        lastY = y;
        lastSentAt = now;
      }
    },
    { passive: true },
  );
}

// Two-finger trackpad horizontal swipe Back/Forward when not horizontally scrolling inside an overflow container
function attachTrackpadSwipe(): void {
  let accumX = 0;
  let lastEventAt = 0;
  let cooldownUntil = 0;

  const canScrollHoriz = (target: EventTarget | null, dx: number): boolean => {
    let cur = target instanceof HTMLElement ? target : null;
    while (cur && cur !== document.documentElement) {
      if (cur.scrollWidth > cur.clientWidth + 4) {
        if (dx < 0 && cur.scrollLeft > 2) return true;
        if (dx > 0 && cur.scrollLeft + cur.clientWidth < cur.scrollWidth - 2) return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  window.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      const now = Date.now();
      if (now < cooldownUntil) return;
      if (now - lastEventAt > 240) accumX = 0;
      lastEventAt = now;

      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.6 && Math.abs(e.deltaX) >= 6) {
        if (canScrollHoriz(e.target, e.deltaX)) {
          accumX = 0;
          return;
        }
        accumX += e.deltaX;
        if (accumX <= -120) {
          accumX = 0;
          cooldownUntil = now + 700;
          ipcRenderer.send('vyro:chrome-action', 'back');
        } else if (accumX >= 120) {
          accumX = 0;
          cooldownUntil = now + 700;
          ipcRenderer.send('vyro:chrome-action', 'forward');
        }
      } else if (Math.abs(e.deltaY) > 12) {
        accumX = 0;
      }
    },
    { passive: true },
  );
}

if (typeof window !== 'undefined') {
  const initHooks = () => {
    hideDesktopScrollbars();
    attachScrollReporter();
    attachTrackpadSwipe();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHooks, { once: true });
  } else {
    initHooks();
  }
}
