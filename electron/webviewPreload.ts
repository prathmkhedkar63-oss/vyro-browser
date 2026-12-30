import { ipcRenderer, webFrame } from 'electron';

// Layer 1 (ghostery/adblocker#5862 fix): inject YouTube Shield + Electron SDR codec guard synchronously
// at document_start into the page's Main World BEFORE inline <script> tags execute.
// Declining VP9.2 (HDR10), Dolby Vision, HEVC, and 8K AV1 forces smooth SDR VP9/H.264 playback in desktop preview.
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
          m.includes('hvc1') ||
          m.includes('av01')
        ) {
          return false;
        }
      }
      return origIsSupported(mime);
    };
  }
})();`;

if (typeof location !== 'undefined' && /(^|\.)youtube\.com$/i.test(location.hostname)) {
  try {
    void webFrame.executeJavaScript(DESKTOP_SDR_CODEC_GUARD, true);
    const script = ipcRenderer.sendSync('vyro:get-shield-script') as string;
    if (script && typeof script === 'string') {
      void webFrame.executeJavaScript(script, true);
    }
  } catch {
    // Fallback injection also runs from main process on dom-ready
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

// Runs inside rendered web tab views (isolated sandboxed preload: only 'electron' require is permitted)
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

// Tiny floating iOS Liquid Glass pill + circular Music button rendered directly over webpage (zero black bottom bar)
// Built strictly with createElement / textContent to comply with YouTube Trusted Types.
let pillHost: HTMLDivElement | null = null;
let domainSpan: HTMLSpanElement | null = null;
let tabSpan: HTMLSpanElement | null = null;

function ensureFloatingPill(): void {
  if (pillHost || !document.documentElement) return;
  const host = document.createElement('div');
  host.id = 'vyro-ios-floating-pill-host';
  host.style.cssText =
    'position:fixed;left:0;right:0;bottom:10px;display:none;justify-content:center;align-items:center;gap:8px;pointer-events:none;z-index:2147483647;';

  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    .pill, .music {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      background: rgba(24, 26, 34, 0.74);
      backdrop-filter: blur(28px) saturate(180%);
      -webkit-backdrop-filter: blur(28px) saturate(180%);
      border: 1px solid rgba(255, 255, 255, 0.22);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), 0 10px 28px -8px rgba(0, 0, 0, 0.85);
      color: #f5f7fa;
      font: 500 12px/1 -apple-system, BlinkMacSystemFont, "Inter", sans-serif;
      border-radius: 999px;
      cursor: pointer;
    }
    .pill { padding: 0 12px; }
    .music { width: 32px; justify-content: center; padding: 0; color: #a5f3fc; font-size: 14px; }
    .domain { max-width: 132px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .lock { color: #a5f3fc; font-size: 11px; }
    .count { color: rgba(255,255,255,0.75); font-variant-numeric: tabular-nums; }
    .chev { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; filter: drop-shadow(0 1px 2px rgba(0,0,0,0.85)) drop-shadow(0 0 6px rgba(165,243,252,0.35)); transition: transform 160ms ease; }
    .pill:active .chev { transform: translateY(-1px) scale(0.92); }
    button { all: unset; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
  `;

  const pill = document.createElement('div');
  pill.className = 'pill';

  const domainBtn = document.createElement('button');
  domainBtn.type = 'button';
  const lock = document.createElement('span');
  lock.className = 'lock';
  lock.textContent = '🔒';
  domainSpan = document.createElement('span');
  domainSpan.className = 'domain';
  domainSpan.textContent = location.hostname.replace(/^www\./, '');
  domainBtn.appendChild(lock);
  domainBtn.appendChild(domainSpan);
  domainBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    ipcRenderer.send('vyro:chrome-action', 'omnibox');
  });

  const expandBtn = document.createElement('button');
  expandBtn.type = 'button';
  tabSpan = document.createElement('span');
  tabSpan.className = 'count';
  tabSpan.textContent = '1';
  const chev = document.createElement('span');
  chev.className = 'chev';
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  const defs = document.createElementNS(svgNS, 'defs');
  const grad = document.createElementNS(svgNS, 'linearGradient');
  grad.setAttribute('id', 'vyro-arrow-3d');
  grad.setAttribute('x1', '0%');
  grad.setAttribute('y1', '0%');
  grad.setAttribute('x2', '100%');
  grad.setAttribute('y2', '100%');
  const s1 = document.createElementNS(svgNS, 'stop');
  s1.setAttribute('offset', '0%');
  s1.setAttribute('stop-color', '#ffffff');
  const s2 = document.createElementNS(svgNS, 'stop');
  s2.setAttribute('offset', '55%');
  s2.setAttribute('stop-color', '#a5f3fc');
  const s3 = document.createElementNS(svgNS, 'stop');
  s3.setAttribute('offset', '100%');
  s3.setAttribute('stop-color', '#38bdf8');
  grad.appendChild(s1);
  grad.appendChild(s2);
  grad.appendChild(s3);
  defs.appendChild(grad);
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', 'M12 4L4.5 14.5H9.5V20H14.5V14.5H19.5L12 4Z');
  path.setAttribute('fill', 'url(#vyro-arrow-3d)');
  path.setAttribute('stroke', 'rgba(255,255,255,0.65)');
  path.setAttribute('stroke-width', '0.9');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(defs);
  svg.appendChild(path);
  chev.appendChild(svg);
  expandBtn.appendChild(tabSpan);
  expandBtn.appendChild(chev);
  expandBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    ipcRenderer.send('vyro:chrome-action', 'expandDock');
  });

  pill.appendChild(domainBtn);
  pill.appendChild(expandBtn);

  const musicBtn = document.createElement('button');
  musicBtn.type = 'button';
  musicBtn.className = 'music';
  musicBtn.textContent = '♫';
  musicBtn.title = 'Open YouTube Music Deck';
  musicBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    ipcRenderer.send('vyro:chrome-action', 'dj');
  });

  shadow.appendChild(style);
  shadow.appendChild(pill);
  shadow.appendChild(musicBtn);
  document.documentElement.appendChild(host);
  pillHost = host;
}

ipcRenderer.on('vyro:dock-sync', (_evt, data: { domain?: string; tabCount?: number; compact?: boolean }) => {
  ensureFloatingPill();
  if (!pillHost) return;
  if (domainSpan && data?.domain) domainSpan.textContent = data.domain;
  if (tabSpan && typeof data?.tabCount === 'number') tabSpan.textContent = String(data.tabCount);
  pillHost.style.display = data?.compact ? 'flex' : 'none';
});

if (typeof window !== 'undefined') {
  const initHooks = () => {
    hideDesktopScrollbars();
    attachScrollReporter();
    ensureFloatingPill();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHooks, { once: true });
  } else {
    initHooks();
  }
}
