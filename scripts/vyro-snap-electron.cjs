/**
 * VYRO SnapDebug (Electron Worker)
 * Fast, zero-dependency interactive UI capture + DOM geometry audit + contact sheet.
 * Outputs compact JSON summary so AI agents inspect UI with ~0 vision tokens.
 */
const { app, BrowserWindow } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, '.vyro-snap');
const BASELINE_PATH = path.join(OUT_DIR, 'baseline.json');
const DIST_MOBILE = path.join(ROOT, 'dist-mobile', 'index.html');
const DIST_DESKTOP = path.join(ROOT, 'dist', 'index.html');

const makeSheet = process.env.VYRO_SNAP_SHEET !== '0';
const saveBaseline = process.env.VYRO_SNAP_UPDATE_BASELINE === '1';
const width = Number(process.env.VYRO_SNAP_WIDTH || 412);
const height = Number(process.env.VYRO_SNAP_HEIGHT || 780);
const filterScreens = (process.env.VYRO_SNAP_SCREENS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ALL_FLOWS = [
  { name: 'home', action: 'reset' },
  { name: 'omnibox', action: 'click', selectors: ['[aria-label="Search or enter address"]'] },
  { name: 'tabs', action: 'click', selectors: ['[aria-label="Open Tab Switcher"]'] },
  { name: 'menu', action: 'click', selectors: ['[aria-label="Open Menu"]'] },
  { name: 'privacy', action: 'click', textMatch: 'Blocked' },
  { name: 'agent', action: 'click', selectors: ['[aria-label="Open Agent & CLI Drawer"]'] },
];

const AUDIT_SCRIPT = `(() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const docOverflowX = document.documentElement.scrollWidth > vw + 2;
  const interactiveSel = 'button, a, input, select, textarea, [role="button"]';
  const textSel = 'button, h1, h2, h3, label, p';
  const modalRoot = Array.from(document.querySelectorAll('.fixed.inset-0')).find((el) => {
    const cs = getComputedStyle(el);
    return Number(cs.zIndex) >= 40 && cs.display !== 'none' && cs.visibility !== 'hidden';
  });
  const scopeRoot = modalRoot || document;
  const nodes = Array.from(scopeRoot.querySelectorAll(interactiveSel)).filter((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
  });

  const getClippedRect = (el) => {
    const r = el.getBoundingClientRect();
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
    let cur = el.parentElement;
    while (cur && cur !== document.body) {
      const pcs = getComputedStyle(cur);
      if (/(auto|scroll|hidden|clip)/.test(pcs.overflowY) || /(auto|scroll|hidden|clip)/.test(pcs.overflowX)) {
        const pr = cur.getBoundingClientRect();
        left = Math.max(left, pr.left);
        top = Math.max(top, pr.top);
        right = Math.min(right, pr.right);
        bottom = Math.min(bottom, pr.bottom);
      }
      cur = cur.parentElement;
    }
    return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  };

  const boxes = nodes
    .map((el) => {
      const r = getClippedRect(el);
      return {
        el,
        tag: el.tagName.toLowerCase(),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 28),
        x: Math.round(r.left),
        y: Math.round(r.top),
        r: Math.round(r.right),
        b: Math.round(r.bottom),
        w: Math.round(r.width),
        h: Math.round(r.height),
      };
    })
    .filter((b) => b.w >= 4 && b.h >= 4);

  const overlaps = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ox = Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x));
      const oy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y));
      const area = ox * oy;
      if (area > 48 && Math.min(a.w * a.h, b.w * b.h) > 0) {
        const ratio = area / Math.min(a.w * a.h, b.w * b.h);
        if (ratio > 0.25) {
          overlaps.push({ a: a.label || a.tag, b: b.label || b.tag, area });
          if (overlaps.length >= 6) break;
        }
      }
    }
    if (overlaps.length >= 6) break;
  }

  const offscreen = [];
  for (const b of boxes) {
    if (b.r < -2 || b.x > vw + 2) {
      offscreen.push({ el: b.label || b.tag, x: b.x, r: b.r });
      if (offscreen.length >= 6) break;
    }
  }

  const clipped = [];
  for (const el of document.querySelectorAll(textSel)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const hides = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
    if (hides && el.scrollWidth > el.clientWidth + 4 && !cs.textOverflow.includes('ellipsis')) {
      clipped.push((el.textContent || '').trim().slice(0, 28));
      if (clipped.length >= 6) break;
    }
  }

  return {
    checked: boxes.length,
    docOverflowX,
    overlaps,
    offscreen,
    clipped,
  };
})()`;

async function clickFirstMatching(win, flow) {
  if (flow.textMatch) {
    return win.webContents.executeJavaScript(`(() => {
      const needle = ${JSON.stringify(flow.textMatch.toLowerCase())};
      const btns = Array.from(document.querySelectorAll('button'));
      for (const el of btns) {
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4 && (el.textContent || '').toLowerCase().includes(needle)) {
          el.click();
          return 'text:' + needle;
        }
      }
      return null;
    })()`);
  }
  return win.webContents.executeJavaScript(`(() => {
    const sels = ${JSON.stringify(flow.selectors || [])};
    for (const sel of sels) {
      const candidates = Array.from(document.querySelectorAll(sel));
      for (const el of candidates) {
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4 && el instanceof HTMLElement) {
          el.click();
          return sel;
        }
      }
    }
    return null;
  })()`);
}

async function resetOverlays(win) {
  await win.webContents.executeJavaScript(`(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  })()`);
  await sleep(160);
}

async function captureFrame(win, fallbackW, fallbackH) {
  win.webContents.invalidate();
  const img = await Promise.race([
    new Promise((resolve) => {
      const onPaint = (_evt, _dirty, nativeImg) => {
        win.webContents.removeListener('paint', onPaint);
        resolve(nativeImg);
      };
      win.webContents.on('paint', onPaint);
    }),
    sleep(700).then(() => win.webContents.capturePage({ x: 0, y: 0, width: fallbackW, height: fallbackH })),
  ]);
  return img.toPNG();
}

async function buildContactSheet(shots, outPath) {
  if (shots.length === 0) return null;
  const cols = Math.min(3, shots.length);
  const rows = Math.ceil(shots.length / cols);
  const thumbW = 240;
  const thumbH = Math.round((height / width) * thumbW);
  const pad = 12;
  const labelH = 22;
  const canvasW = cols * thumbW + (cols + 1) * pad;
  const canvasH = rows * (thumbH + labelH) + (rows + 1) * pad;

  const sheetWin = new BrowserWindow({
    show: false,
    width: canvasW,
    height: canvasH,
    useContentSize: true,
    backgroundColor: '#09090b',
    webPreferences: { offscreen: true },
  });
  sheetWin.webContents.setFrameRate(30);

  const html = `<!doctype html><html><body style="margin:0;padding:${pad}px;overflow:hidden;background:#09090b;font-family:Inter,system-ui,sans-serif;display:grid;grid-template-columns:repeat(${cols},${thumbW}px);gap:${pad}px;">
    ${shots
      .map(
        (s) => `<div style="width:${thumbW}px;">
          <div style="height:${labelH}px;display:flex;align-items:center;justify-content:space-between;color:#e4e4e7;font-size:11px;font-weight:600;padding:0 4px;">
            <span>${s.name}</span>
            <span style="color:${s.issueCount > 0 ? '#fbbf24' : '#3ee6c1'};">${s.status}${s.issueCount > 0 ? ` · ${s.issueCount}` : ''}</span>
          </div>
          <img src="./${s.name}.png" width="${thumbW}" height="${thumbH}" style="display:block;border-radius:10px;border:1px solid rgba(255,255,255,0.14);object-fit:cover;"/>
        </div>`,
      )
      .join('')}
  </body></html>`;

  const sheetHtmlPath = path.join(OUT_DIR, '_sheet.html');
  fs.writeFileSync(sheetHtmlPath, html, 'utf8');
  await sheetWin.loadFile(sheetHtmlPath);
  await sheetWin.webContents.executeJavaScript('Promise.all(Array.from(document.images).map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })))');
  await sleep(220);
  const sheetImg = await sheetWin.webContents.capturePage({ x: 0, y: 0, width: canvasW, height: canvasH });
  fs.writeFileSync(outPath, sheetImg.toPNG());
  try { fs.unlinkSync(sheetHtmlPath); } catch {}
  sheetWin.destroy();
  return outPath;
}

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu-compositing');

app.whenReady().then(async () => {
  try {
  const t0 = Date.now();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const prevBaseline = fs.existsSync(BASELINE_PATH)
    ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
    : {};
  const nextBaseline = { ...prevBaseline };

  const targetHtml = fs.existsSync(DIST_MOBILE) ? DIST_MOBILE : DIST_DESKTOP;
  if (!fs.existsSync(targetHtml)) {
    console.log(JSON.stringify({ ok: false, error: 'Missing dist-mobile/index.html — run npm run build:mobile' }));
    app.exit(1);
    return;
  }

  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    backgroundColor: '#000000',
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setFrameRate(30);
  const consoleErrors = [];
  win.webContents.on('console-message', (details) => {
    if (details.level === 'error') consoleErrors.push(String(details.message).slice(0, 140));
  });

  await win.loadFile(targetHtml);
  await sleep(600);

  const flows = filterScreens.length > 0
    ? ALL_FLOWS.filter((f) => filterScreens.includes(f.name))
    : ALL_FLOWS;

  const shots = [];
  const reportScreens = [];
  let totalIssues = 0;

  for (const flow of flows) {
    await resetOverlays(win);
    let trigger = 'initial';
    if (flow.action === 'click') {
      const matched = await clickFirstMatching(win, flow);
      trigger = matched ?? 'not-found';
      await sleep(480);
    }

    const audit = await win.webContents.executeJavaScript(AUDIT_SCRIPT);
    const png = await captureFrame(win, width, height);
    const hash = crypto.createHash('sha256').update(png).digest('hex').slice(0, 16);
    const prevHash = prevBaseline[flow.name];
    const diffStatus = !prevHash ? 'NEW' : prevHash === hash ? 'SAME' : 'CHANGED';
    if (saveBaseline || !prevHash) nextBaseline[flow.name] = hash;

    const pngPath = path.join(OUT_DIR, `${flow.name}.png`);
    fs.writeFileSync(pngPath, png);

    const issueCount =
      (audit.docOverflowX ? 1 : 0) +
      audit.overlaps.length +
      audit.offscreen.length +
      audit.clipped.length;
    totalIssues += issueCount;

    shots.push({ name: flow.name, status: diffStatus, issueCount, png });
    reportScreens.push({
      screen: flow.name,
      trigger,
      diff: diffStatus,
      hash,
      bytes: png.length,
      checked: audit.checked,
      overflowX: audit.docOverflowX,
      overlaps: audit.overlaps,
      offscreen: audit.offscreen,
      clipped: audit.clipped,
    });
  }

  let sheetPath = null;
  if (makeSheet && shots.length > 0) {
    sheetPath = path.join(OUT_DIR, 'sheet.png');
    await buildContactSheet(shots, sheetPath);
  }

  fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(nextBaseline, null, 2)}\n`, 'utf8');

  const summary = {
    ok: totalIssues === 0 && consoleErrors.length === 0,
    durationMs: Date.now() - t0,
    viewport: `${width}x${height}`,
    visionTokensUsed: 0,
    screens: reportScreens.length,
    changed: reportScreens.filter((s) => s.diff === 'CHANGED').length,
    same: reportScreens.filter((s) => s.diff === 'SAME').length,
    totalIssues,
    consoleErrors,
    sheet: sheetPath ? path.relative(ROOT, sheetPath).replace(/\\/g, '/') : null,
    results: reportScreens,
  };

  console.log(JSON.stringify(summary, null, 2));
  win.destroy();
  app.exit(0);
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    app.exit(1);
  }
});
