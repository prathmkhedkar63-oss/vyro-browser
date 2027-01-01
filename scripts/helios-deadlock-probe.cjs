/**
 * HELIOS-G v4.2 Deadlock & Differential Environment Probe
 * Supports isolated --user-data-dir so it never collides with an open Electron app window.
 * Flags: --vid <id> --ms <duration> --partition <name> --user-data-dir <path> --with-filter --doh --disable-quic --out <file>
 */
const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const getArg = (flag, fallback = '') => {
  const i = args.indexOf(flag);
  return i !== -1 && i + 1 < args.length ? args[i + 1] : fallback;
};
const vid = getArg('--vid', 'JgDNFQ2RaLQ');
const outPath = getArg('--out', path.join(process.cwd(), '.vyro-helios', 'deadlock-report.json'));
const watchMs = Number(getArg('--ms', '10000')) || 10000;
const partName = getArg('--partition', 'persist:vyro-deadlock');
const udDir = getArg('--ud', '');
const withFilter = args.includes('--with-filter');
const withDoh = args.includes('--doh');
const disableQuic = args.includes('--disable-quic');

if (udDir) {
  try {
    const absUd = path.resolve(process.cwd(), udDir);
    fs.mkdirSync(absUd, { recursive: true });
    app.setPath('userData', absUd);
  } catch (e) {
    try { fs.writeFileSync(path.resolve(process.cwd(), outPath), JSON.stringify({ ok: false, error: 'UD_ERR:' + e.message })); } catch {}
  }
}

let realShieldScript = '';
try {
  const { buildTwinCoreRuntimeScript } = require(path.join(process.cwd(), 'dist-electron/src/engine/vyroAdSeparator.js'));
  realShieldScript = buildTwinCoreRuntimeScript();
} catch {}
ipcMain.on('vyro:get-shield-script', (e) => { e.returnValue = realShieldScript; });
ipcMain.on('vyro:get-stream-shield', (e) => { e.returnValue = ''; });
ipcMain.on('vyro:webview-scroll', () => {});

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-features', 'PreloadMediaEngagementData,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
if (disableQuic) app.commandLine.appendSwitch('disable-quic');

app.whenReady().then(async () => {
  const t0 = Date.now();
  const hard = setTimeout(() => {
    try { fs.writeFileSync(outPath, JSON.stringify({ ok: false, error: 'HARD_TIMEOUT' }, null, 2)); } catch {}
    app.exit(2);
  }, watchMs + 16000);

  if (withDoh) {
    try {
      app.configureHostResolver({
        enableBuiltInResolver: false,
        secureDnsMode: 'automatic',
        secureDnsServers: ['https://cloudflare-dns.com/dns-query', 'https://dns.google/dns-query'],
      });
    } catch {}
  }

  const blockedUrls = [];
  if (withFilter) {
    try {
      const { evaluateNetworkRequest } = require(path.join(process.cwd(), 'dist-electron/src/engine/filterEngine.js'));
      const ses = session.fromPartition(partName);
      ses.webRequest.onBeforeRequest((details, callback) => {
        const decision = evaluateNetworkRequest(details.url, details.resourceType, details.referrer || `https://m.youtube.com/watch?v=${vid}`, {
          shieldsEnabled: true,
          exceptions: [],
        });
        if (decision.blocked) blockedUrls.push({ url: details.url.slice(0, 120), reason: decision.reason, type: details.resourceType });
        callback({ cancel: decision.blocked });
      });
    } catch (e) {
      blockedUrls.push({ error: String(e) });
    }
  }

  const win = new BrowserWindow({
    width: 412,
    height: 780,
    show: false,
    backgroundColor: '#000000',
    title: 'HELIOS-G Deadlock Probe',
  });
  const view = new WebContentsView({
    webPreferences: {
      partition: partName,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      preload: path.join(process.cwd(), 'dist-electron/electron/webviewPreload.js'),
    },
  });
  view.webContents.setUserAgent(MOBILE_UA);
  view.webContents.setBackgroundThrottling(false);
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 412, height: 780 });

  await Promise.race([
    view.webContents.loadURL(`https://m.youtube.com/watch?v=${vid}`),
    sleep(8000),
  ]);

  const timeline = [];
  const start = Date.now();
  while (Date.now() - start < watchMs) {
    try {
      const snap = await view.webContents.executeJavaScript(`(() => {
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        const p = document.getElementById('movie_player');
        if (v && v.paused && !(window.__vyroTwinCore && window.__vyroTwinCore.getTelemetry().quarantined)) {
          v.muted = true;
          v.play().catch(() => {});
        }
        const bufEnd = v && v.buffered && v.buffered.length ? Number(v.buffered.end(v.buffered.length - 1).toFixed(2)) : 0;
        const tc = window.__vyroTwinCore ? window.__vyroTwinCore.getTelemetry() : null;
        return {
          ct: v ? Number(v.currentTime.toFixed(2)) : -1,
          paused: v ? v.paused : null,
          rs: v ? v.readyState : -1,
          bufAhead: v ? Number((bufEnd - v.currentTime).toFixed(2)) : 0,
          adCls: p ? (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')) : false,
          res: v ? (v.videoWidth + 'x' + v.videoHeight) : '0x0',
          tc: tc ? { kind: tc.trackKind, q: tc.quarantined, ads: tc.adsBlockedSession, w: tc.waitingCount, st: tc.stalledCount, emp: tc.emptiedCount } : null,
        };
      })()`);
      timeline.push({ wallMs: Date.now() - t0, ...snap });
    } catch {}
    await sleep(500);
  }

  const stuckSamples = timeline.filter((s, i) => i > 3 && s.bufAhead > 3 && (s.paused || (timeline[i - 1] && s.ct === timeline[i - 1].ct)));
  const report = {
    ok: stuckSamples.length === 0 && timeline.length > 0 && (timeline.at(-1)?.ct || 0) > 2,
    vid,
    partition: partName,
    withFilter,
    withDoh,
    disableQuic,
    blockedCount: blockedUrls.length,
    blockedSample: blockedUrls.slice(0, 12),
    wallMs: Date.now() - t0,
    stuckCount: stuckSamples.length,
    timeline,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  clearTimeout(hard);
  win.destroy();
  app.exit(0);
});
