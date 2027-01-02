/**
 * VYRO In-Tab Page Agent script builders (Trusted-Types-safe, zero forced reflows).
 * Assigns deterministic @e1..@eN refs using C++ checkVisibility() fast-path,
 * supports in-page query filtering + 1-call findClick, and reads TwinCore YouTube telemetry in <1ms.
 */

export interface ObserveScriptOptions {
  maxRefs?: number;
  maxTextChars?: number;
  mode?: 'refs' | 'text' | 'yt' | 'full';
  query?: string;
}

export interface PageActCommand {
  kind: 'click' | 'type' | 'fill' | 'select' | 'press' | 'scroll' | 'hover' | 'wait' | 'findClick';
  ref?: string;
  selector?: string;
  filter?: string;
  text?: string;
  key?: string;
  dx?: number;
  dy?: number;
  scrollDy?: number;
  ms?: number;
  retryMs?: number;
}

export interface PageExtractSpec {
  selector: string;
  attr?: string;
  limit?: number;
}

export function buildObserveScript(opts: ObserveScriptOptions = {}): string {
  const maxRefs = Math.min(100, Math.max(10, opts.maxRefs ?? 45));
  const maxTextChars = Math.min(4000, Math.max(200, opts.maxTextChars ?? 1200));
  const mode = opts.mode ?? 'full';
  const queryTerms = String(opts.query ?? '')
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 2)
    .slice(0, 6);

  return `(() => {
    const mode = ${JSON.stringify(mode)};
    const maxRefs = ${maxRefs};
    const maxText = ${maxTextChars};
    const qTerms = ${JSON.stringify(queryTerms)};
    const roleOf = (el) => {
      const tag = el.tagName.toLowerCase();
      const role = (el.getAttribute('role') || '').toLowerCase();
      if (tag === 'button' || role === 'button') return 'btn';
      if (tag === 'a' || role === 'link') return 'a';
      if (tag === 'textarea') return 'txt';
      if (tag === 'select') return 'sel';
      if (tag === 'input') {
        const tp = (el.getAttribute('type') || 'text').toLowerCase();
        if (tp === 'checkbox' || tp === 'radio') return 'chk';
        if (tp === 'range') return 'rng';
        return 'in';
      }
      if (el.isContentEditable) return 'txt';
      return tag;
    };
    const isVisFast = (el) => {
      if (typeof el.checkVisibility === 'function') {
        return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
      }
      return (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0);
    };
    const map = new Map();
    const refs = [];
    if (mode !== 'text' && mode !== 'yt') {
      const mainRoot = document.querySelector('main, article, [role="main"]') || document.body;
      const sel = 'button,a[href],input,textarea,select,[role="button"],[role="link"],[contenteditable="true"]';
      const primaryNodes = mainRoot ? mainRoot.querySelectorAll(sel) : [];
      const fallbackNodes = mainRoot !== document.body && document.body ? document.body.querySelectorAll(sel) : [];
      let idx = 1;
      let scanned = 0;
      const maxScan = 360;
      const pushNode = (el) => {
        if (refs.length >= maxRefs || scanned >= maxScan) return true;
        scanned += 1;
        if (!isVisFast(el)) return false;
        const label = (
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.getAttribute('title') ||
          el.textContent ||
          ''
        ).replace(/\\s+/g, ' ').trim().slice(0, 64);
        if (!label && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
        const href = el.tagName === 'A' ? (el.getAttribute('href') || '') : '';
        if (qTerms.length > 0) {
          const hay = (label + ' ' + href).toLowerCase();
          let matched = false;
          for (let q = 0; q < qTerms.length; q += 1) {
            if (hay.includes(qTerms[q])) { matched = true; break; }
          }
          if (!matched) return false;
        }
        const id = 'e' + idx;
        idx += 1;
        map.set(id, el);
        const bucket = el.closest('[role="dialog"],dialog')
          ? 'dlg'
          : el.closest('header,nav')
            ? 'hdr'
            : el.closest('footer,aside')
              ? 'nav'
              : 'main';
        const weight = bucket === 'dlg' ? 1.5 : bucket === 'main' ? 1.25 : bucket === 'hdr' ? 0.7 : 0.55;
        const rec = { id, role: roleOf(el), label: label || el.tagName.toLowerCase(), bucket, weight };
        if (href && !href.startsWith('javascript:')) rec.href = href.slice(0, 72);
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
          const tp = (el.getAttribute('type') || '').toLowerCase();
          if (tp !== 'password' && el.value) rec.value = String(el.value).slice(0, 32);
          if (tp === 'checkbox' || tp === 'radio') rec.checked = Boolean(el.checked);
        }
        if (el.disabled) rec.disabled = true;
        refs.push(rec);
        return false;
      };
      for (const el of primaryNodes) {
        if (pushNode(el)) break;
      }
      if (refs.length < maxRefs && scanned < maxScan) {
        for (const el of fallbackNodes) {
          if (map.size >= maxRefs || scanned >= maxScan) break;
          if (mainRoot && mainRoot.contains(el)) continue;
          if (pushNode(el)) break;
        }
      }
      window.__vyroAgentRefs = map;
    }
    let text = '';
    if (mode !== 'refs' && mode !== 'yt') {
      const root = document.querySelector('article, main, [role="main"]') || document.body;
      text = root ? String(root.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, maxText) : '';
    }
    let media = null;
    const tc = window.__vyroTwinCore && typeof window.__vyroTwinCore.getTelemetry === 'function'
      ? window.__vyroTwinCore.getTelemetry()
      : null;
    const vid = document.querySelector('video');
    if (tc) {
      media = {
        active: Boolean(vid),
        isPlaying: !tc.paused,
        isAdActive: Boolean(tc.adShowing),
        currentTime: tc.currentTime || 0,
        duration: vid && Number.isFinite(vid.duration) ? Number(vid.duration) : 0,
        bufferedAheadSec: tc.bufferedAheadSec || 0,
        adsBlocked: tc.adsBlockedSession || 0,
        resolution: (tc.videoWidth || 0) + 'x' + (tc.videoHeight || 0),
        videoId: tc.videoId || '',
      };
    } else if (vid) {
      const be = vid.buffered && vid.buffered.length ? vid.buffered.end(vid.buffered.length - 1) : 0;
      media = {
        active: true,
        isPlaying: !vid.paused,
        currentTime: Number((vid.currentTime || 0).toFixed(2)),
        duration: Number.isFinite(vid.duration) ? Number(vid.duration) : 0,
        bufferedAheadSec: Number(Math.max(0, be - (vid.currentTime || 0)).toFixed(2)),
        adsBlocked: 0,
      };
    }
    return {
      url: location.href,
      title: document.title || '',
      refs,
      text,
      media,
    };
  })()`;
}

export function buildActScript(cmd: PageActCommand): string {
  return `(async () => {
    const cmd = ${JSON.stringify(cmd)};
    const isVisFast = (el) => typeof el.checkVisibility === 'function'
      ? el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })
      : (el.offsetWidth > 0 || el.offsetHeight > 0);
    const resolveTarget = () => {
      if (cmd.ref) {
        const clean = String(cmd.ref).replace(/^@/, '');
        const el = window.__vyroAgentRefs && window.__vyroAgentRefs.get(clean);
        return el && el.isConnected ? el : null;
      }
      if (cmd.selector) return document.querySelector(cmd.selector);
      return null;
    };
    if (cmd.kind === 'wait') {
      await new Promise((r) => setTimeout(r, Math.min(5000, Math.max(20, cmd.ms || 250))));
      return { ok: true, action: 'wait' };
    }
    if (cmd.kind === 'scroll') {
      window.scrollBy(cmd.dx || 0, cmd.dy ?? 480);
      return { ok: true, action: 'scroll', scrollY: Math.round(window.scrollY) };
    }
    if (cmd.kind === 'findClick') {
      const sel = cmd.selector || 'a[href], button, [role="button"]';
      const needle = String(cmd.text || '').toLowerCase();
      const hrefRe = cmd.filter ? new RegExp(String(cmd.filter), 'i') : null;
      const retryBudget = Math.min(2500, Math.max(0, cmd.retryMs ?? 900));
      const deadline = Date.now() + retryBudget;
      const scanRoot = (r) => {
        if (!r) return null;
        const nodes = r.querySelectorAll(sel);
        let scanned = 0;
        for (const node of nodes) {
          if (scanned >= 400) break;
          scanned += 1;
          if (!isVisFast(node)) continue;
          const href = node.getAttribute('href') || '';
          const label = (node.getAttribute('aria-label') || node.getAttribute('title') || node.textContent || '').trim();
          if (hrefRe && !hrefRe.test(href)) continue;
          if (needle && !label.toLowerCase().includes(needle) && !href.toLowerCase().includes(needle)) continue;
          if (!label && !href) continue;
          return { node, label: label.slice(0, 64), href: href.slice(0, 72) };
        }
        return null;
      };
      const findNow = () => {
        const primary = document.querySelector('main, article, [role="main"]');
        return scanRoot(primary) || (primary !== document.body ? scanRoot(document.body) : null);
      };
      let picked = findNow();
      while (!picked && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 60));
        picked = findNow();
      }
      if (picked && cmd.scrollDy) {
        window.scrollBy(0, cmd.scrollDy);
        await new Promise((r) => setTimeout(r, 120));
        picked = findNow() || picked;
      }
      if (!picked) return { ok: false, error: 'FIND_TARGET_NOT_FOUND' };
      picked.node.click();
      return { ok: true, action: 'findClick', label: picked.label, href: picked.href };
    }
    if (cmd.kind === 'press') {
      const el = resolveTarget() || document.activeElement || document.body;
      const key = cmd.key || 'Enter';
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
      if (key === 'Enter' && el instanceof HTMLInputElement && el.form) el.form.requestSubmit();
      return { ok: true, action: 'press', key };
    }
    const el = resolveTarget();
    if (!el) return { ok: false, error: 'TARGET_NOT_FOUND' };
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
    if (cmd.kind === 'hover') {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      return { ok: true, action: 'hover' };
    }
    if (cmd.kind === 'click') {
      el.click();
      return { ok: true, action: 'click' };
    }
    if (cmd.kind === 'type' || cmd.kind === 'fill') {
      el.focus();
      const val = String(cmd.text || '');
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
        if (setter) setter.call(el, cmd.kind === 'fill' ? val : el.value + val);
        else el.value = cmd.kind === 'fill' ? val : el.value + val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.isContentEditable) {
        el.textContent = cmd.kind === 'fill' ? val : (el.textContent || '') + val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (cmd.key === 'Enter' && el instanceof HTMLInputElement && el.form) el.form.requestSubmit();
      return { ok: true, action: cmd.kind };
    }
    if (cmd.kind === 'select' && el instanceof HTMLSelectElement) {
      el.value = String(cmd.text || '');
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, action: 'select' };
    }
    return { ok: false, error: 'UNSUPPORTED_ACTION' };
  })()`;
}

export function buildExtractScript(spec: PageExtractSpec): string {
  const limit = Math.min(50, Math.max(1, spec.limit ?? 20));
  return `(() => {
    const nodes = Array.from(document.querySelectorAll(${JSON.stringify(spec.selector)})).slice(0, ${limit});
    const attr = ${JSON.stringify(spec.attr ?? null)};
    return nodes.map((n) => ({
      text: String(n.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 200),
      val: attr ? n.getAttribute(attr) : undefined,
    }));
  })()`;
}
