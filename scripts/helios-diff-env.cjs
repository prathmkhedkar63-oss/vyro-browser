/**
 * HELIOS-G v4.2 Single-Process Differential Environment Matrix
 * Runs 4 isolated WebContentsView sessions side-by-side inside 1 Electron window
 * (clean vs network-filter vs custom-partition+filter vs stealth-recovery) with zero lock collisions.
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
const durationMs = Number(getArg('--ms', '8000')) || 8000;
const outPath = getArg('--out', path.join(process.cwd(), '.vyro-helios', 'diff-env-report.json'));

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

async function runProfile(win, prof, idx) {
  const partName = `persist:vyro-diff-${prof.id}`;
  const blockedUrls = [];
  if (prof.filter) {
    try {
      const { evaluateNetworkRequest } = require(path.join(process.cwd(), 'dist-electron/src/engine/filterEngine.js'));
      const ses = session.fromPartition(partName);
      ses.webRequest.onBeforeRequest((details, callback) => {
        const decision = evaluateNetworkRequest(details.url, details.resourceType, details.referrer || `https://m.youtube.com/watch?v=${vid}`, {
          shieldsEnabled: true,
          exceptions: [],
        });
        if (decision.blocked) blockedUrls.push(details.url.slice(0, 90));
        callback({ cancel: decision.blocked });
      });
    } catch {}
  }

  const col = idx % 2;
  const row = Math.floor(idx / 2);
  const view = new WebContentsView({
    webPreferences: {
      partition: partName,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      preload: prof.preload ? path.join(process.cwd(), 'dist-electron/electron/webviewPreload.js') : undefined,
    },
  });
  view.webContents.setUserAgent(MOBILE_UA);
  view.webContents.setBackgroundThrottling(false);
  win.contentView.addChildView(view);
  view.setBounds({ x: col * 412, y: row * 360, width: 412, height: 360 });

  await Promise.race([
    view.webContents.loadURL(`https://m.youtube.com/watch?v=${vid}`),
    sleep(8000),
  ]);

  const timeline = [];
  const tStart = Date.now();
  while (Date.now() - tStart < durationMs) {
    try {
      const snap = await view.webContents.executeJavaScript(`(() => {
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        if (v && v.paused) { v.muted = true; v.play().catch(() => {}); }
        const be = v && v.buffered && v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
        const tc = window.__vyroTwinCore ? window.__vyroTwinCore.getTelemetry() : null;
        return {
          ct: v ? Number(v.currentTime.toFixed(2)) : -1,
          rs: v ? v.readyState : -1,
          paused: v ? v.paused : null,
          bufAhead: v ? Number(Math.max(0, be - v.currentTime).toFixed(2)) : 0,
          w: tc ? tc.waitingCount : 0,
          st: tc ? tc.stalledCount : 0,
          ads: tc ? tc.adsBlockedSession : 0,
        };
      })()`);
      timeline.push(snap);
    } catch {}
    await sleep(600);
  }
  const last = timeline.at(-1) || {};
  const first = timeline[0] || {};
  const stuckCount = timeline.filter((s, i) => i > 2 && s.bufAhead > 3 && (s.paused || s.ct === timeline[i - 1].ct)).length;
  return {
    profile: prof.id,
    ok: stuckCount === 0 && (last.ct || 0) > 1.5,
    stuckCount,
    blockedCount: blockedUrls.length,
    blockedSample: blockedUrls.slice(0, 4),
    progressedSec: Number(((last.ct || 0) - (first.ct || 0)).toFixed(2)),
    waitingTotal: last.w || 0,
    stalledTotal: last.st || 0,
    adsBlocked: last.ads || 0,
    finalBufAhead: last.bufAhead || 0,
  };
}

app.whenReady().then(async () => {
  const tWall = Date.now();
  const hard = setTimeout(() => {
    try { fs.writeFileSync(outPath, JSON.stringify({ ok: false, error: 'HARD_TIMEOUT' }, null, 2)); } catch {}
    app.exit(2);
  }, durationMs + 18000);

  const win = new BrowserWindow({ width: 824, height: 720, show: true, backgroundColor: '#000000', title: 'HELIOS-G v4.2 Diff-Env Matrix' });
  const profiles = [
    { id: 'vanilla-no-shield', preload: false, filter: false },
    { id: 'twincore-only', preload: true, filter: false },
    { id: 'filter-only', preload: false, filter: true },
    { id: 'full-vyro-stack', preload: true, filter: true },
  ];
  const results = await Promise.all(profiles.map((p, i) => runProfile(win, p, i)));
  const baseline = results[0];
  const suspects = results.filter((r) => baseline.ok && !r.ok);
  const payload = {
    ok: suspects.length === 0 && results.every((r) => r.ok),
    engine: 'HELIOS-G v4.2 Differential Env Matrix',
    vid,
    wallMs: Date.now() - tWall,
    suspectProfiles: suspects.map((s) => s.profile),
    results,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
  clearTimeout(hard);
  win.destroy();
  app.exit(payload.ok ? 0 : 1);
});
