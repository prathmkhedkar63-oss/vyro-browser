/**
 * Real interactive 3-video SPA flow test (TwinCore verification):
 * 1) Opens https://m.youtube.com feed (exact user flow from VYRO Home -> YouTube)
 * 2) Clicks Video 1 inside DOM (SPA navigation) and monitors TwinCore telemetry for 8s
 * 3) Clicks Video 2 from related videos (SPA navigation) and monitors TwinCore telemetry for 8s
 * 4) Clicks Video 3 from related videos (SPA navigation) and monitors TwinCore telemetry for 8s
 * Verifies: videoId changes each step, zero leaked ad speed (> 2.5x), healthy buffer,
 *           real decoded frames (videoWidth > 0), zero quarantine stickiness, low waiting count.
 */
const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const path = require('node:path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-features', 'PreloadMediaEngagementData,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractVid(href) {
  const m = String(href || '').match(/[?&]v=([a-zA-Z0-9_-]{6,})/);
  return m ? m[1] : '';
}

async function waitForContentPlayback(wc, expectedVid, label) {
  for (let w = 0; w < 24; w += 1) {
    const snap = await wc.executeJavaScript(`(() => {
      const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
      const mp = document.getElementById('movie_player');
      const tc = window.__vyroTwinCore ? window.__vyroTwinCore.getTelemetry() : null;
      if (v && v.paused && ${w} >= 2 && !(tc && tc.quarantined)) {
        try { if (mp && typeof mp.playVideo === 'function') mp.playVideo(); } catch {}
        v.play().catch(() => {});
      }
      return {
        hasVideo: Boolean(v),
        readyState: v ? v.readyState : 0,
        paused: v ? v.paused : true,
        currentTime: v ? v.currentTime : 0,
        videoWidth: v ? v.videoWidth : 0,
        videoId: tc ? tc.videoId : '',
        quarantined: tc ? tc.quarantined : false,
      };
    })()`);
    if (
      snap.hasVideo &&
      !snap.quarantined &&
      snap.readyState >= 2 &&
      !snap.paused &&
      snap.currentTime >= 0.25 &&
      snap.videoWidth > 0 &&
      (!expectedVid || snap.videoId === expectedVid)
    ) {
      console.log(`READY_${label}:`, JSON.stringify(snap));
      return true;
    }
    await sleep(500);
  }
  console.log(`READY_TIMEOUT_${label}`);
  return false;
}

async function measureWindow(wc, durationMs, label) {
  await wc.executeJavaScript(`(() => {
    const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
    window.__tcMeasure = {
      startTime: v ? Number(v.currentTime.toFixed(3)) : 0,
      frames: 0,
      maxGapMs: 0,
      lastTs: 0,
      maxRateSeen: v ? v.playbackRate : 1,
      waitingCount: 0,
      stalledCount: 0,
      emptiedCount: 0,
      playBufferLoops: 0,
      lastEvent: 'init',
    };
    const st = window.__tcMeasure;
    window.__tcMeasureActive = true;
    if (!v) return;
    const onEvt = (name) => () => {
      if (name === 'waiting') {
        st.waitingCount += 1;
        if (st.lastEvent === 'playing') st.playBufferLoops += 1;
      } else if (name === 'stalled') st.stalledCount += 1;
      else if (name === 'emptied') st.emptiedCount += 1;
      st.lastEvent = name;
    };
    window.__tcHandlers = ['waiting', 'stalled', 'emptied', 'playing'].map((n) => {
      const fn = onEvt(n);
      v.addEventListener(n, fn);
      return [n, fn];
    });
    window.__tcVideo = v;
    const onFrame = (now) => {
      st.frames += 1;
      if (v.playbackRate > st.maxRateSeen) st.maxRateSeen = v.playbackRate;
      if (st.lastTs > 0) {
        const gap = now - st.lastTs;
        if (gap > st.maxGapMs) st.maxGapMs = gap;
      }
      st.lastTs = now;
      if (window.__tcMeasureActive && typeof v.requestVideoFrameCallback === 'function') {
        v.requestVideoFrameCallback(onFrame);
      }
    };
    if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(onFrame);
  })()`);

  await sleep(durationMs);

  const report = await wc.executeJavaScript(`(() => {
    window.__tcMeasureActive = false;
    const v = window.__tcVideo || document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (v && Array.isArray(window.__tcHandlers)) {
      window.__tcHandlers.forEach(([n, fn]) => v.removeEventListener(n, fn));
    }
    const st = window.__tcMeasure || {};
    const tc = window.__vyroTwinCore ? window.__vyroTwinCore.getTelemetry() : null;
    const endTime = v ? Number(v.currentTime.toFixed(3)) : 0;
    return {
      label: ${JSON.stringify(label)},
      url: location.href,
      videoId: tc ? tc.videoId : '',
      trackKind: tc ? tc.trackKind : 'NONE',
      quarantined: tc ? tc.quarantined : false,
      startTime: st.startTime ?? 0,
      endTime,
      progressedSec: Number((endTime - (st.startTime ?? 0)).toFixed(2)),
      paused: v ? v.paused : true,
      readyState: v ? v.readyState : 0,
      actualPlaybackRate: tc ? tc.actualPlaybackRate : (v ? v.playbackRate : 1),
      maxRateSeen: Number((st.maxRateSeen ?? 1).toFixed(2)),
      bufferedAheadSec: tc ? tc.bufferedAheadSec : 0,
      videoWidth: v ? v.videoWidth : 0,
      videoHeight: v ? v.videoHeight : 0,
      frames: st.frames ?? 0,
      maxGapMs: Math.round(st.maxGapMs ?? 0),
      waitingCount: st.waitingCount ?? 0,
      stalledCount: st.stalledCount ?? 0,
      emptiedCount: st.emptiedCount ?? 0,
      playBufferLoops: st.playBufferLoops ?? 0,
      adsBlockedSession: tc ? tc.adsBlockedSession : 0,
      transitions: tc ? tc.transitions : [],
    };
  })()`);

  return report;
}

async function clickNextDistinctVideo(wc, visitedIds) {
  const excludeJson = JSON.stringify(Array.from(visitedIds));
  // Scroll gently so related videos render
  await wc.executeJavaScript('window.scrollBy(0, 360);');
  await sleep(600);
  const href = await wc.executeJavaScript(`(() => {
    const exclude = new Set(${excludeJson});
    const links = Array.from(document.querySelectorAll('a[href*="/watch?v="]'));
    for (const a of links) {
      const h = a.getAttribute('href') || '';
      const m = h.match(/[?&]v=([a-zA-Z0-9_-]{6,})/);
      if (!m || exclude.has(m[1])) continue;
      const rect = a.getBoundingClientRect();
      if (rect.width > 60 && rect.height > 30) {
        a.scrollIntoView({ block: 'center' });
        a.click();
        return h;
      }
    }
    return null;
  })()`);
  return href;
}

app.whenReady().then(async () => {
  try {
    const { evaluateNetworkRequest } = require(path.join(process.cwd(), 'dist-electron/src/engine/filterEngine.js'));
    const { buildYouTubeShieldScript } = require(path.join(process.cwd(), 'dist-electron/src/engine/youtubeShield.js'));

    ipcMain.on('vyro:get-shield-script', (event) => {
      event.returnValue = buildYouTubeShieldScript();
    });

    const ses = session.fromPartition('persist:vyro');
    ses.webRequest.onBeforeRequest((details, callback) => {
      const decision = evaluateNetworkRequest(details.url, details.resourceType, details.referrer || 'https://m.youtube.com', {
        shieldsEnabled: true,
        exceptions: [],
      });
      callback({ cancel: decision.blocked });
    });

    const win = new BrowserWindow({
      show: true,
      width: 412,
      height: 780,
      backgroundColor: '#000000',
      title: 'VYRO TwinCore 3-Video SPA Test',
    });

    const view = new WebContentsView({
      webPreferences: {
        partition: 'persist:vyro',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        preload: path.join(process.cwd(), 'dist-electron/electron/webviewPreload.js'),
      },
    });
    view.webContents.setUserAgent(MOBILE_UA);
    view.webContents.setBackgroundThrottling(false);
    view.webContents.setFrameRate(60);
    win.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width: 412, height: 780 });

    await view.webContents.loadURL('https://m.youtube.com');
    await sleep(2600);

    const visited = new Set();
    const reports = [];

    for (let idx = 1; idx <= 3; idx += 1) {
      const label = `VIDEO_${idx}`;
      const href = await clickNextDistinctVideo(view.webContents, visited);
      console.log(`CLICK_${label}:`, href);
      if (!href) {
        reports.push({ label, error: 'NO_DISTINCT_VIDEO_LINK_FOUND' });
        break;
      }
      const vid = extractVid(href);
      if (vid) visited.add(vid);
      await sleep(1200);
      await waitForContentPlayback(view.webContents, vid, label);
      const rep = await measureWindow(view.webContents, 8000, label);
      rep.expectedVideoId = vid;
      reports.push(rep);
    }

    console.log('SPA_3VIDEO_REPORT:', JSON.stringify(reports, null, 2));

    const allOk =
      reports.length === 3 &&
      reports.every(
        (r) =>
          !r.error &&
          r.videoId === r.expectedVideoId &&
          r.trackKind === 'CONTENT' &&
          !r.quarantined &&
          !r.paused &&
          r.progressedSec >= 5 &&
          r.videoWidth > 0 &&
          r.actualPlaybackRate <= 2.5 &&
          r.maxRateSeen <= 2.5 &&
          r.waitingCount <= 2 &&
          r.emptiedCount === 0 &&
          r.playBufferLoops === 0,
      );

    win.destroy();
    app.exit(allOk ? 0 : 1);
  } catch (err) {
    console.error('SPA_3VIDEO_ERROR:', err);
    app.exit(1);
  }
});
