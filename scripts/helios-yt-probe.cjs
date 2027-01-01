#!/usr/bin/env node
/**
 * HELIOS-G Parallel YouTube Live Probe (runs N videos simultaneously inside 1 Electron window).
 * Discovery uses Node fetch (<1s), playback uses parallel WebContentsViews with strict per-song timeouts.
 */
const { app, BrowserWindow, WebContentsView, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

let realShieldScript = '';
try {
  const { buildTwinCoreRuntimeScript } = require(path.join(process.cwd(), 'dist-electron/src/engine/vyroAdSeparator.js'));
  realShieldScript = buildTwinCoreRuntimeScript();
} catch {}
ipcMain.on('vyro:get-shield-script', (e) => { e.returnValue = realShieldScript; });
ipcMain.on('vyro:get-stream-shield', (e) => { e.returnValue = ''; });
ipcMain.on('vyro:webview-scroll', () => {});

const args = process.argv.slice(2);
const reportArg = args[args.indexOf('--out') + 1] || path.join(process.cwd(), '.vyro-helios', 'yt-probe-report.json');
const vidsArg = args.includes('--vids') ? (args[args.indexOf('--vids') + 1] || '') : '';
const durationMs = args.includes('--duration') ? Number(args[args.indexOf('--duration') + 1]) || 6000 : 6000;
const timeoutMs = args.includes('--timeout') ? Number(args[args.indexOf('--timeout') + 1]) || 22000 : 22000;
const videos = vidsArg
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-features', 'PreloadMediaEngagementData,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

async function probeOne(win, vid, idx, total) {
  const tStart = Date.now();
  const cols = total <= 1 ? 1 : 2;
  const rows = Math.ceil(total / cols);
  const w = Math.floor(824 / cols);
  const h = Math.floor(720 / rows);
  const col = idx % cols;
  const row = Math.floor(idx / cols);

  const view = new WebContentsView({
    webPreferences: {
      partition: `persist:vyro-probe-${idx}`,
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
  view.setBounds({ x: col * w, y: row * h, width: w, height: h });

  try {
    // Non-blocking load: never hang waiting for slow ad/tracker subresources
    await Promise.race([
      view.webContents.loadURL(`https://m.youtube.com/watch?v=${vid}`),
      sleep(9000),
    ]);

    let ready = null;
    const tPoll = Date.now();
    while (Date.now() - tStart < timeoutMs) {
      try {
        const snap = await view.webContents.executeJavaScript(`(() => {
          const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
          const mp = document.getElementById('movie_player');
          const tc = window.__vyroTwinCore ? window.__vyroTwinCore.getTelemetry() : null;
          if (v && v.paused && !(tc && tc.quarantined)) {
            try { if (mp && typeof mp.playVideo === 'function') mp.playVideo(); } catch {}
            v.muted = true;
            v.play().catch(() => {});
          }
          return {
            hasVideo: Boolean(v),
            readyState: v ? v.readyState : 0,
            paused: v ? v.paused : true,
            currentTime: v ? Number(v.currentTime.toFixed(2)) : 0,
            videoWidth: v ? v.videoWidth : 0,
            videoHeight: v ? v.videoHeight : 0,
            videoId: tc ? tc.videoId : '',
            quarantined: tc ? tc.quarantined : false,
            adsBlocked: tc ? tc.adsBlockedSession : 0,
            title: (document.title || '').replace(/\\s*-\\s*YouTube$/, ''),
          };
        })()`);
        if (snap.hasVideo && !snap.quarantined && snap.readyState >= 2 && !snap.paused && snap.currentTime >= 0.15 && snap.videoWidth > 0) {
          ready = { ok: true, ttffMs: Date.now() - tStart, pollMs: Date.now() - tPoll, ...snap };
          break;
        }
      } catch {}
      await sleep(350);
    }

    if (!ready) {
      return { slot: idx + 1, vid, startedOk: false, elapsedMs: Date.now() - tStart, error: 'PLAYBACK_TIMEOUT' };
    }

    await view.webContents.executeJavaScript(`(() => {
      const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
      window.__hpM = { s: v ? Number(v.currentTime.toFixed(3)) : 0, f: 0, w: 0, st: 0, l: 0, ev: 'init', maxR: v ? v.playbackRate : 1 };
      if (!v) return;
      const m = window.__hpM;
      window.__hpOn = true;
      v.addEventListener('waiting', () => { m.w += 1; if (m.ev === 'playing') m.l += 1; m.ev = 'waiting'; });
      v.addEventListener('stalled', () => { m.st += 1; m.ev = 'stalled'; });
      v.addEventListener('playing', () => { m.ev = 'playing'; });
      const tick = () => {
        m.f += 1;
        if (v.playbackRate > m.maxR) m.maxR = v.playbackRate;
        if (window.__hpOn && typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(tick);
      };
      if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(tick);
    })()`);
    await sleep(durationMs);
    const metrics = await view.webContents.executeJavaScript(`(() => {
      window.__hpOn = false;
      const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
      const m = window.__hpM || {};
      const tc = window.__vyroTwinCore ? window.__vyroTwinCore.getTelemetry() : null;
      const e = v ? Number(v.currentTime.toFixed(3)) : 0;
      return {
        title: (document.title || '').replace(/\\s*-\\s*YouTube$/, ''),
        progressedSec: Number((e - (m.s ?? 0)).toFixed(2)),
        paused: v ? v.paused : true,
        res: v ? (v.videoWidth + 'x' + v.videoHeight) : '0x0',
        frames: m.f ?? 0,
        waiting: m.w ?? 0,
        stalled: m.st ?? 0,
        bufferLoops: m.l ?? 0,
        maxRate: Number((m.maxR ?? 1).toFixed(2)),
        bufferedAheadSec: tc ? tc.bufferedAheadSec : 0,
        adsBlocked: tc ? tc.adsBlockedSession : 0,
      };
    })()`);

    return {
      slot: idx + 1,
      vid,
      startedOk: true,
      ttffMs: ready.ttffMs,
      elapsedMs: Date.now() - tStart,
      ...metrics,
    };
  } catch (err) {
    return { slot: idx + 1, vid, startedOk: false, elapsedMs: Date.now() - tStart, error: String(err && err.message || err) };
  }
}

const errLog = path.join(process.cwd(), '.vyro-helios', 'yt-probe-err.log');
process.on('uncaughtException', (e) => {
  try { fs.appendFileSync(errLog, `UNCAUGHT: ${e.stack || e}\n`); } catch {}
  app.exit(3);
});
process.on('unhandledRejection', (e) => {
  try { fs.appendFileSync(errLog, `UNHANDLED: ${e && e.stack || e}\n`); } catch {}
});

app.whenReady().then(async () => {
  const tWall = Date.now();
  const hardKill = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(reportArg), { recursive: true });
      fs.writeFileSync(reportArg, JSON.stringify({ ok: false, error: 'HARD_TIMEOUT', wallMs: Date.now() - tWall }, null, 2));
    } catch {}
    app.exit(2);
  }, timeoutMs + durationMs + 8000);

  const win = new BrowserWindow({
    width: 824,
    height: 720,
    show: true,
    backgroundColor: '#000000',
    title: 'HELIOS-G Parallel YouTube Probe',
  });

  const results = await Promise.all(videos.map((vid, idx) => probeOne(win, vid, idx, videos.length)));
  clearTimeout(hardKill);
  const wallMs = Date.now() - tWall;
  const seqMs = results.reduce((s, r) => s + (r.elapsedMs || 0), 0);
  const passed = results.filter((r) => r.startedOk && !r.paused && r.progressedSec >= 3 && (r.bufferLoops ?? 0) === 0).length;

  const payload = {
    ok: passed === results.length && results.length > 0,
    engine: 'HELIOS-G Parallel YT Probe',
    count: results.length,
    passed,
    wallMs,
    seqEquivalentMs: seqMs,
    speedup: `${(seqMs / Math.max(1, wallMs)).toFixed(2)}x`,
    results,
  };
  fs.mkdirSync(path.dirname(reportArg), { recursive: true });
  fs.writeFileSync(reportArg, JSON.stringify(payload, null, 2), 'utf8');
  win.destroy();
  app.exit(payload.ok ? 0 : 1);
});
