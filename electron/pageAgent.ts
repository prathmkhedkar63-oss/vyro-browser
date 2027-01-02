/**
 * VYRO In-Tab Page Agent script builders (Trusted-Types-safe, zero global pollution).
 * Assigns deterministic @e1..@eN refs to visible interactive elements, distills readable text,
 * extracts live YouTube TwinCore telemetry, and executes actions cleanly by ref or selector.
 */

export interface ObserveScriptOptions {
  maxRefs?: number;
  maxTextChars?: number;
  mode?: 'refs' | 'text' | 'yt' | 'full';
}

export interface PageActCommand {
  kind: 'click' | 'type' | 'fill' | 'select' | 'press' | 'scroll' | 'hover' | 'wait';
  ref?: string;
  selector?: string;
  text?: string;
  key?: string;
  dx?: number;
  dy?: number;
  ms?: number;
}

export interface PageExtractSpec {
  selector: string;
  attr?: string;
  limit?: number;
}

export function buildObserveScript(opts: ObserveScriptOptions = {}): string {
  const maxRefs = Math.min(120, Math.max(10, opts.maxRefs ?? 60));
  const maxTextChars = Math.min(4000, Math.max(200, opts.maxTextChars ?? 1600));
  const mode = opts.mode ?? 'full';
  return `(() => {
    const mode = ${JSON.stringify(mode)};
    const maxRefs = ${maxRefs};
    const maxText = ${maxTextChars};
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
    const isVis = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity || 1) > 0.05;
    };
    const map = new Map();
    const refs = [];
    if (mode !== 'text' && mode !== 'yt') {
      const sel = 'button,a[href],input,textarea,select,[role="button"],[role="link"],[contenteditable="true"]';
      const nodes = document.querySelectorAll(sel);
      let idx = 1;
      for (const el of nodes) {
        if (idx > maxRefs) break;
        if (!isVis(el)) continue;
        const label = (
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.getAttribute('title') ||
          el.textContent ||
          ''
        ).replace(/\\s+/g, ' ').trim().slice(0, 64);
        if (!label && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') continue;
        const id = 'e' + idx;
        idx += 1;
        map.set(id, el);
        const rec = { id, role: roleOf(el), label: label || el.tagName.toLowerCase() };
        if (el.tagName === 'A') {
          const href = el.getAttribute('href') || '';
          if (href && !href.startsWith('javascript:')) rec.href = href.slice(0, 72);
        }
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
          const tp = (el.getAttribute('type') || '').toLowerCase();
          if (tp !== 'password' && el.value) rec.value = String(el.value).slice(0, 32);
          if (tp === 'checkbox' || tp === 'radio') rec.checked = Boolean(el.checked);
        }
        if (el.disabled) rec.disabled = true;
        refs.push(rec);
      }
      window.__vyroAgentRefs = map;
    }
    let text = '';
    if (mode !== 'refs' && mode !== 'yt') {
      const root = document.querySelector('article, main, [role="main"]') || document.body;
      text = root ? String(root.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, maxText) : '';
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
      await new Promise((r) => setTimeout(r, Math.min(5000, Math.max(50, cmd.ms || 400))));
      return { ok: true, action: 'wait' };
    }
    if (cmd.kind === 'scroll') {
      window.scrollBy({ left: cmd.dx || 0, top: cmd.dy ?? 480, behavior: 'instant' });
      return { ok: true, action: 'scroll', scrollY: Math.round(window.scrollY) };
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
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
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
    return {
      ok: true,
      count: nodes.length,
      items: nodes.map((el) => (attr ? (el.getAttribute(attr) || '') : (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 160))),
      untrusted: true,
    };
  })()`;
}
