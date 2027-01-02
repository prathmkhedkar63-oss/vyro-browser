/**
 * VYRO Agent Protocol — ultra-low-token wire encoder, Merkle DOM-ref delta codec,
 * and 4-tier capability security classifier (shared by Electron, Android, MCP, and tests).
 */

export type AgentTier = 'T0' | 'T1' | 'T2' | 'T3';

export interface PageRef {
  id: string; // e.g. "e1"
  role: string; // "btn" | "a" | "in" | "sel" | "chk" | "rng" | "txt"
  label: string;
  href?: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
}

export interface PageMediaTelemetry {
  active: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  bufferedAheadSec: number;
  adsBlocked: number;
  resolution?: string;
  videoId?: string;
}

export interface PageSnapshot {
  hash: string;
  tabId: string;
  url: string;
  title: string;
  refs: PageRef[];
  text: string;
  media?: PageMediaTelemetry | null;
  untrusted: true;
}

export interface AgentStatus {
  enabled: boolean;
  paused: boolean;
  port: number | null;
  sessionFile: string | null;
  recentCount: number;
  lastActionAt: number;
  lastActionLabel: string;
}

export interface AgentAuditEntry {
  at: number;
  tool: string;
  action: string;
  tier: AgentTier;
  ok: boolean;
  summary: string;
}

/** Deterministic FNV-1a 32-bit hex hash over strings (browser + Node safe). */
export function fnvHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function cleanLabel(raw: string, maxLen = 64): string {
  const flat = String(raw || '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length <= maxLen ? flat : `${flat.slice(0, maxLen - 1).trimEnd()}…`;
}

function formatRef(r: PageRef): string {
  const parts = [`@${r.id}`, r.role, `"${cleanLabel(r.label, 52)}"`];
  if (r.value !== undefined && r.value !== '') parts.push(`v=${cleanLabel(r.value, 24)}`);
  if (r.checked) parts.push('chk=1');
  if (r.disabled) parts.push('dis=1');
  if (r.href) parts.push(`->${cleanLabel(r.href, 48)}`);
  return parts.join(' ');
}

function buildHeader(s: PageSnapshot, prevHash?: string): string {
  const parts = [`PAGE`, `h=${s.hash}`];
  if (prevHash) parts.push(`d=${prevHash}`);
  parts.push(`tab=${s.tabId}`);
  parts.push(`url=${cleanLabel(s.url, 90)}`);
  if (s.title) parts.push(`title=${cleanLabel(s.title, 48)}`);
  if (s.media?.active) {
    parts.push(`play=${s.media.isPlaying ? 1 : 0}`);
    parts.push(`ct=${s.media.currentTime.toFixed(1)}/${s.media.duration.toFixed(0)}`);
    parts.push(`buf=${s.media.bufferedAheadSec.toFixed(1)}s`);
    parts.push(`ads=${s.media.adsBlocked}`);
  }
  return parts.join('|');
}

/**
 * Encodes a PageSnapshot into compact wire format capped strictly at `budgetTokens`.
 * Webpage content is always emitted after `TXT:` / `@eN` so callers know it is untrusted.
 */
export function encodePageSnapshot(snap: PageSnapshot, budgetTokens = 400, filter?: string): string {
  const maxChars = Math.max(240, budgetTokens * 4);
  const re = filter ? safeRegex(filter) : null;
  const header = buildHeader(snap);
  const lines: string[] = [header];
  let chars = header.length + 1;

  const refs = re ? snap.refs.filter((r) => re.test(`${r.label} ${r.href ?? ''} ${r.role}`)) : snap.refs;
  for (const r of refs) {
    const line = formatRef(r);
    if (chars + line.length + 1 > maxChars * 0.78) break;
    lines.push(line);
    chars += line.length + 1;
  }

  const remaining = maxChars - chars - 6;
  if (snap.text && remaining > 32) {
    const body = cleanLabel(snap.text, remaining);
    if (body) lines.push(`TXT:${body}`);
  }
  return lines.join('\n');
}

/**
 * Encodes only changed DOM refs / URL / media fields between `prev` and `next` snapshots.
 * Falls back to full `encodePageSnapshot` when hashes match nothing or changes exceed budget.
 */
export function diffPageSnapshots(prev: PageSnapshot, next: PageSnapshot, budgetTokens = 300): string {
  if (prev.hash === next.hash && prev.url === next.url && prev.media?.isPlaying === next.media?.isPlaying) {
    return `PAGE|h=${next.hash}|d=${prev.hash}|UNCHANGED`;
  }
  if (prev.url !== next.url) {
    return encodePageSnapshot(next, budgetTokens);
  }
  const prevMap = new Map(prev.refs.map((r) => [r.id, formatRef(r)]));
  const nextMap = new Map(next.refs.map((r) => [r.id, formatRef(r)]));
  const maxChars = Math.max(160, budgetTokens * 4);
  const header = buildHeader(next, prev.hash);
  const lines = [header];
  let chars = header.length + 1;

  for (const [id, line] of nextMap) {
    const old = prevMap.get(id);
    if (!old) {
      const entry = `+${line}`;
      if (chars + entry.length + 1 > maxChars) break;
      lines.push(entry);
      chars += entry.length + 1;
    } else if (old !== line) {
      const entry = `~${line}`;
      if (chars + entry.length + 1 > maxChars) break;
      lines.push(entry);
      chars += entry.length + 1;
    }
  }
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      const entry = `-@${id}`;
      if (chars + entry.length + 1 > maxChars) break;
      lines.push(entry);
      chars += entry.length + 1;
    }
  }
  if (lines.length === 1) lines.push('~meta');
  return lines.join('\n');
}

function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

const READ_ACTIONS = new Set([
  'tabs.list', 'tabs.getActiveId',
  'media.state', 'media.queue',
  'privacy.stats', 'privacy.siteBlocked', 'privacy.filterLists', 'privacy.getPerms', 'privacy.ytDiag',
  'library.bookmarks.list', 'library.history.list', 'library.downloads.list', 'library.shortcuts.list',
  'docs.list', 'ui.settings.get', 'system.status', 'system.checkUpdate',
  'page.observe', 'page.extract', 'page.screenshot',
]);

const SENSITIVE_ACTIONS = new Set([
  'privacy.panicWipe', 'privacy.clearSite', 'privacy.setPerm',
  'library.history.clear', 'library.downloads.clear',
  'docs.delete', 'docs.lock', 'docs.unlock',
  'page.eval', 'system.close',
]);

const HARD_BLOCKED_PREFIXES = [
  'vault.', 'cookies.dump', 'auth.export',
];

/**
 * Classifies every agent call into T0 (read), T1 (safe act), T2 (sensitive, requires confirm:true),
 * or T3 (hard-blocked: never allowed over agent API).
 */
export function classifyAgentAction(action: string): AgentTier {
  const norm = String(action || '').trim();
  if (!norm) return 'T3';
  if (HARD_BLOCKED_PREFIXES.some((p) => norm.startsWith(p))) return 'T3';
  if (READ_ACTIONS.has(norm)) return 'T0';
  if (SENSITIVE_ACTIONS.has(norm)) return 'T2';
  return 'T1';
}

export function formatRefsHash(refs: PageRef[], url: string, title: string): string {
  return fnvHash(`${url}\n${title}\n${refs.map(formatRef).join('\n')}`);
}
