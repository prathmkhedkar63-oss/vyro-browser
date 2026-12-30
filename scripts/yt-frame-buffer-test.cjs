/**
 * Mobile-specific YouTube frame-by-frame buffer & stutter test.
 * Uses requestVideoFrameCallback + HTMLMediaElement waiting/stalled events
 * to catch "1 frame plays -> buffer -> 1 frame plays -> buffer" oscillations.
 */
const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const path = require('node:path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'PreloadMediaEngagementData');

const URLS = (process.env.VYRO_YT_FRAME_URLS || 'https://m.youtube.com/watch?v=aqz-KE-bpKQ,https://m.youtube.com/watch?v=jNQXAC9IVRw,https://m.youtube.com/watch?v=YE7VzlLtp-4,https://m.youtube.com/watch?v=LXb3EKWsInQ')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const DURATION_MS = Number(process.env.VYRO_YT_FRAME_DURATION_MS || '10000');
const MAX_BUFFERS = Number(process.env.VYRO_YT_MAX_BUFFERS || '2');

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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
      title: 'VYRO Mobile YT Frame-Buffer QA',
    });

    const view = new WebContentsView({
      webPreferences: {
        partition: 'persist:vyro',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(process.cwd(), 'dist-electron/electron/webviewPreload.js'),
      },
    });
    view.webContents.setUserAgent(MOBILE_UA);
    win.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width: 412, height: 780 });

    const pageErrors = [];
    view.webContents.on('console-message', (details) => {
      if (details.level === 'error') pageErrors.push(details.message);
    });

    const results = [];

    for (const url of URLS) {
      await view.webContents.loadURL(url);
      await view.webContents.executeJavaScript(buildYouTubeShieldScript());

      // Wait up to 10s for steady autoplay / playback start
      for (let w = 0; w < 20; w += 1) {
        const ready = await view.webContents.executeJavaScript(`(() => {
          const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
          const mp = document.getElementById('movie_player');
          if (!v) return false;
          if (v.paused && ${w} >= 2) {
            try { if (mp && typeof mp.playVideo === 'function') mp.playVideo(); } catch {}
            v.play().catch(() => {});
          }
          return v.readyState >= 2 && !v.paused && v.currentTime >= 0.2;
        })()`);
        if (ready) break;
        await sleep(500);
      }

      // Attach frame-by-frame & buffer oscillation telemetry
      await view.webContents.executeJavaScript(`(() => {
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        window.__vyroFrameStats = {
          startTime: v ? Number(v.currentTime.toFixed(3)) : 0,
          frames: 0,
          lastFrameTs: 0,
          maxFrameGapMs: 0,
          stutterFrames: 0,
          waitingCount: 0,
          stalledCount: 0,
          emptiedCount: 0,
          adEvents: 0,
          playCount: 0,
          pauseCount: 0,
          playBufferLoops: 0,
          lastEvent: 'init',
          gapsSample: [],
          events: [],
        };
        const st = window.__vyroFrameStats;
        if (!v) return;

        const mp = document.getElementById('movie_player');
        if (mp) {
          new MutationObserver(() => {
            if (mp.classList.contains('ad-showing') || mp.classList.contains('ad-interrupting')) {
              st.adEvents += 1;
            }
          }).observe(mp, { attributes: true, attributeFilter: ['class'] });
        }

        ['waiting', 'stalled', 'emptied', 'playing', 'pause'].forEach((name) => {
          v.addEventListener(name, () => {
            const now = performance.now();
            st.events.push({ name, t: Number(v.currentTime.toFixed(2)), ts: Math.round(now) });
            if (name === 'waiting') {
              st.waitingCount += 1;
              if (st.lastEvent === 'playing') st.playBufferLoops += 1;
            } else if (name === 'stalled') {
              st.stalledCount += 1;
            } else if (name === 'emptied') {
              st.emptiedCount += 1;
            } else if (name === 'playing') {
              st.playCount += 1;
            } else if (name === 'pause') {
              st.pauseCount += 1;
            }
            st.lastEvent = name;
          });
        });

        const onFrame = (now) => {
          st.frames += 1;
          if (st.lastFrameTs > 0) {
            const gap = now - st.lastFrameTs;
            if (gap > st.maxFrameGapMs) st.maxFrameGapMs = gap;
            if (gap > 120) {
              st.stutterFrames += 1;
              if (st.gapsSample.length < 10) st.gapsSample.push(Math.round(gap));
            }
          }
          st.lastFrameTs = now;
          if (window.__vyroFrameActive && typeof v.requestVideoFrameCallback === 'function') {
            v.requestVideoFrameCallback(onFrame);
          }
        };
        window.__vyroFrameActive = true;
        if (typeof v.requestVideoFrameCallback === 'function') {
          v.requestVideoFrameCallback(onFrame);
        }
      })()`);

      await sleep(DURATION_MS);

      const snapshot = await view.webContents.executeJavaScript(`(() => {
        window.__vyroFrameActive = false;
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        const st = window.__vyroFrameStats || {};
        const adShowing = Boolean(document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting'));
        const enforcement = document.querySelector('ytd-enforcement-message-view-model');
        const endTime = v ? Number(v.currentTime.toFixed(3)) : 0;
        return {
          url: location.href,
          startTime: st.startTime ?? 0,
          endTime,
          progressed: Number((endTime - (st.startTime ?? 0)).toFixed(2)),
          paused: v ? v.paused : true,
          readyState: v ? v.readyState : 0,
          videoWidth: v ? v.videoWidth : 0,
          videoHeight: v ? v.videoHeight : 0,
          frames: st.frames ?? 0,
          avgFps: Number((((st.frames ?? 0) * 1000) / ${DURATION_MS}).toFixed(1)),
          maxFrameGapMs: Math.round(st.maxFrameGapMs ?? 0),
          stutterFrames: st.stutterFrames ?? 0,
          gapsSample: st.gapsSample ?? [],
          waitingCount: st.waitingCount ?? 0,
          stalledCount: st.stalledCount ?? 0,
          emptiedCount: st.emptiedCount ?? 0,
          adEvents: st.adEvents ?? 0,
          playBufferLoops: st.playBufferLoops ?? 0,
          pauseCount: st.pauseCount ?? 0,
          eventsTail: (st.events ?? []).slice(-6),
          adShowing,
          popupVisible: Boolean(enforcement && getComputedStyle(enforcement).display !== 'none'),
        };
      })()`);

      results.push(snapshot);
    }

    const report = {
      viewport: '412x780 (Pixel 9 mobile)',
      durationMs: DURATION_MS,
      pageErrorCount: pageErrors.length,
      results,
    };
    console.log('YT_FRAME_BUFFER_REPORT:', JSON.stringify(report, null, 2));

    const allOk = results.every(
      (r) =>
        r.progressed >= Math.floor((DURATION_MS / 1000) * 0.65) &&
        !r.paused &&
        !r.adShowing &&
        !r.popupVisible &&
        r.videoWidth > 0 &&
        r.videoHeight > 0 &&
        r.frames >= 60 &&
        r.waitingCount <= MAX_BUFFERS &&
        r.playBufferLoops <= 1,
    );

    win.destroy();
    app.exit(allOk ? 0 : 1);
  } catch (err) {
    console.error('YT_FRAME_BUFFER_TEST_ERROR:', err);
    app.exit(1);
  }
});
