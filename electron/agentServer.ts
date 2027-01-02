/**
 * VYRO Local Loopback Agent Server (127.0.0.1 only, ephemeral 256-bit Bearer token).
 * Routes the 3-tool MCP plane (`vyro`, `vyro_page`, `vyro_batch`) straight into Electron handlers
 * with T0/T1/T2/T3 capability gating, kill-switch pause, rate limiting, and audit ring buffer.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AgentAuditEntry, AgentStatus, PageSnapshot } from '../src/engine/agentProtocol';
import {
  classifyAgentAction,
  diffPageSnapshots,
  encodePageSnapshot,
  formatRefsHash,
} from '../src/engine/agentProtocol';
import type { PageActCommand, PageExtractSpec } from './pageAgent';
import {
  findHeliosMacro,
  flushHeliosStoreSync,
  getHeliosTelemetry,
  indexHeliosPage,
  listHeliosMacros,
  recordHeliosSavings,
  saveHeliosMacro,
  searchHeliosMemory,
} from './heliosWebStore';

export interface AgentHost {
  runBrowserAction: (action: string, params: Record<string, unknown>) => Promise<unknown>;
  observeActivePage: (opts: {
    mode?: 'refs' | 'text' | 'yt' | 'full';
    maxRefs?: number;
    maxTextChars?: number;
    query?: string;
  }) => Promise<Omit<PageSnapshot, 'hash' | 'untrusted'>>;
  actActivePage: (cmd: PageActCommand) => Promise<unknown>;
  extractActivePage: (spec: PageExtractSpec) => Promise<unknown>;
  evalActivePage: (code: string) => Promise<unknown>;
  screenshotActivePage: () => Promise<unknown>;
  onStatusChange?: (status: AgentStatus) => void;
}

const SESSION_DIR = path.join(os.homedir(), '.vyro-agent');
const SESSION_FILE = path.join(SESSION_DIR, 'session.json');

let server: http.Server | null = null;
let authToken = '';
let activePort: number | null = null;
let paused = false;
let lastActionAt = 0;
let lastActionLabel = '';
let statusCb: ((s: AgentStatus) => void) | undefined;
const auditRing: AgentAuditEntry[] = [];
const snapCache = new Map<string, PageSnapshot>();
const rateWindow: number[] = [];

export function getAgentStatus(): AgentStatus {
  return {
    enabled: Boolean(server && activePort),
    paused,
    port: activePort,
    sessionFile: server ? SESSION_FILE : null,
    recentCount: auditRing.length,
    lastActionAt,
    lastActionLabel,
  };
}

export function setAgentPaused(nextPaused: boolean): AgentStatus {
  paused = nextPaused;
  const st = getAgentStatus();
  statusCb?.(st);
  return st;
}

function recordAudit(entry: AgentAuditEntry): void {
  auditRing.unshift(entry);
  if (auditRing.length > 200) auditRing.length = 200;
  lastActionAt = entry.at;
  lastActionLabel = entry.summary;
  statusCb?.(getAgentStatus());
}

function checkRateLimit(): boolean {
  const now = Date.now();
  while (rateWindow.length && now - rateWindow[0] > 10_000) rateWindow.shift();
  if (rateWindow.length >= 40) return false;
  rateWindow.push(now);
  return true;
}

function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8');
      if (raw.length > 256_000) {
        req.destroy();
        reject(new Error('PAYLOAD_TOO_LARGE'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, code: number, data: unknown): void {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function handleVyroAction(
  host: AgentHost,
  action: string,
  params: Record<string, unknown>,
  confirm: boolean,
): Promise<{ code: number; payload: unknown }> {
  const tier = classifyAgentAction(action);
  if (tier === 'T3') {
    recordAudit({ at: Date.now(), tool: 'vyro', action, tier, ok: false, summary: `BLOCKED ${action}` });
    return { code: 403, payload: { ok: false, error: `HARD_BLOCKED_T3: ${action}` } };
  }
  if (paused && tier !== 'T0') {
    return { code: 423, payload: { ok: false, error: 'AGENT_PAUSED_BY_USER' } };
  }
  if (tier === 'T2' && !confirm) {
    recordAudit({ at: Date.now(), tool: 'vyro', action, tier, ok: false, summary: `CONFIRM_REQUIRED ${action}` });
    return { code: 409, payload: { ok: false, error: `CONFIRM_REQUIRED_T2: pass confirm:true for ${action}`, tier } };
  }
  if (action === 'helios.stats') {
    return { code: 200, payload: { ok: true, tier, action, data: getHeliosTelemetry() } };
  }
  if (action === 'memory.search') {
    const q = String(params.query ?? '');
    const limit = Math.min(20, Math.max(1, Number(params.limit ?? 5) || 5));
    const hits = searchHeliosMemory(q, limit);
    recordAudit({ at: Date.now(), tool: 'vyro', action, tier, ok: true, summary: `recall:${q.slice(0, 24)}` });
    return { code: 200, payload: { ok: true, tier, action, data: hits } };
  }
  if (action === 'macro.list') {
    const dom = typeof params.domain === 'string' ? params.domain : undefined;
    return { code: 200, payload: { ok: true, tier, action, data: listHeliosMacros(dom) } };
  }
  if (action === 'macro.save') {
    const macro = saveHeliosMacro(
      String(params.domain ?? ''),
      String(params.intent ?? 'default'),
      Array.isArray(params.steps) ? (params.steps as Array<Record<string, unknown>>) : [],
    );
    return { code: 200, payload: { ok: true, tier, action, data: macro } };
  }
  if (action === 'macro.run') {
    const macro = findHeliosMacro(
      String(params.id ?? params.domain ?? ''),
      typeof params.intent === 'string' ? params.intent : undefined,
    );
    if (!macro) return { code: 404, payload: { ok: false, error: 'MACRO_NOT_FOUND' } };
    const results: unknown[] = [];
    for (const step of macro.steps.slice(0, 20)) {
      const tool = String(step.tool || 'vyro');
      const r = tool === 'vyro_page'
        ? await handlePageOp(host, String(step.op || 'observe'), step)
        : await handleVyroAction(host, String(step.action || ''), (step.params as Record<string, unknown> | undefined) ?? {}, true);
      results.push({ tool, ok: r.code < 400, out: r.payload });
      if (r.code >= 400) break;
    }
    recordHeliosSavings(2400, 120, 'macro');
    recordAudit({ at: Date.now(), tool: 'vyro', action, tier, ok: true, summary: `macro:${macro.id}` });
    return { code: 200, payload: { ok: true, tier, action, macro: macro.id, results } };
  }
  const result = await host.runBrowserAction(action, params);
  recordAudit({ at: Date.now(), tool: 'vyro', action, tier, ok: true, summary: action });
  return { code: 200, payload: { ok: true, tier, action, data: result } };
}

async function handlePageOp(
  host: AgentHost,
  op: string,
  body: Record<string, unknown>,
): Promise<{ code: number; payload: unknown }> {
  const actionName = `page.${op}`;
  const tier = classifyAgentAction(actionName);
  const confirm = Boolean(body.confirm);
  if (tier === 'T3') return { code: 403, payload: { ok: false, error: `HARD_BLOCKED_T3: ${actionName}` } };
  if (paused && tier !== 'T0') return { code: 423, payload: { ok: false, error: 'AGENT_PAUSED_BY_USER' } };
  if (tier === 'T2' && !confirm) return { code: 409, payload: { ok: false, error: `CONFIRM_REQUIRED_T2: pass confirm:true for ${actionName}`, tier } };

  if (op === 'observe') {
    const mode = (body.mode as 'refs' | 'text' | 'yt' | 'full' | undefined) ?? 'full';
    const budget = Math.min(2000, Math.max(120, Number(body.budget ?? 400) || 400));
    const sinceHash = typeof body.since === 'string' ? body.since : undefined;
    const filter = typeof body.filter === 'string' ? body.filter : undefined;
    const query = typeof body.query === 'string' ? body.query : undefined;
    const raw = await host.observeActivePage({ mode, query });
    const hash = formatRefsHash(raw.refs, raw.url, raw.title);
    const snap: PageSnapshot = { ...raw, hash, untrusted: true };
    const prev = sinceHash ? snapCache.get(sinceHash) : undefined;
    snapCache.set(hash, snap);
    if (snapCache.size > 24) {
      const oldest = snapCache.keys().next().value;
      if (oldest) snapCache.delete(oldest);
    }
    const wire = prev ? diffPageSnapshots(prev, snap, budget) : encodePageSnapshot(snap, budget, filter, query);
    if (mode !== 'yt') indexHeliosPage(snap.url, snap.title, snap.text || snap.refs.map((r) => r.label).join(' '));
    const estRawBytes = Math.max(wire.length, raw.refs.length * 90 + raw.text.length);
    recordHeliosSavings(estRawBytes, wire.length, prev ? 'delta' : 'observe');
    recordAudit({ at: Date.now(), tool: 'vyro_page', action: actionName, tier, ok: true, summary: `observe ${hash}` });
    return {
      code: 200,
      payload: body.json ? { ok: true, snapshot: snap, wire } : { ok: true, hash, wire, untrusted: true },
    };
  }
  if (op === 'act') {
    const cmd = body as unknown as PageActCommand;
    const result = await host.actActivePage(cmd);
    recordAudit({ at: Date.now(), tool: 'vyro_page', action: actionName, tier, ok: true, summary: `act ${cmd.kind} ${cmd.ref ?? cmd.selector ?? ''}` });
    return { code: 200, payload: result };
  }
  if (op === 'extract') {
    const result = await host.extractActivePage({
      selector: String(body.selector || 'a'),
      attr: typeof body.attr === 'string' ? body.attr : undefined,
      limit: Number(body.limit ?? 20) || 20,
    });
    recordAudit({ at: Date.now(), tool: 'vyro_page', action: actionName, tier, ok: true, summary: `extract ${String(body.selector || '')}` });
    return { code: 200, payload: result };
  }
  if (op === 'eval') {
    const result = await host.evalActivePage(String(body.code || ''));
    recordAudit({ at: Date.now(), tool: 'vyro_page', action: actionName, tier, ok: true, summary: 'eval' });
    return { code: 200, payload: { ok: true, result, untrusted: true } };
  }
  if (op === 'screenshot') {
    const result = await host.screenshotActivePage();
    recordAudit({ at: Date.now(), tool: 'vyro_page', action: actionName, tier, ok: true, summary: 'screenshot' });
    return { code: 200, payload: result };
  }
  return { code: 400, payload: { ok: false, error: `UNKNOWN_PAGE_OP: ${op}` } };
}

export function startAgentServer(host: AgentHost): Promise<AgentStatus> {
  if (server) return Promise.resolve(getAgentStatus());
  statusCb = host.onStatusChange;
  authToken = crypto.randomBytes(32).toString('hex');

  server = http.createServer(async (req, res) => {
    const remote = req.socket.remoteAddress || '';
    if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') {
      return sendJson(res, 403, { ok: false, error: 'LOOPBACK_ONLY' });
    }
    if (req.headers.origin) {
      return sendJson(res, 403, { ok: false, error: 'BROWSER_ORIGINS_BLOCKED' });
    }
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${authToken}`) {
      return sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    }
    if (!checkRateLimit()) {
      return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' });
    }

    try {
      const urlPath = (req.url || '/').split('?')[0];
      if (req.method === 'GET' && urlPath === '/v1/status') {
        return sendJson(res, 200, { ok: true, ...getAgentStatus() });
      }
      if (req.method === 'GET' && urlPath === '/v1/log') {
        return sendJson(res, 200, { ok: true, entries: auditRing.slice(0, 50) });
      }
      if (req.method === 'POST' && urlPath === '/v1/pause') {
        const body = await readBody(req);
        return sendJson(res, 200, { ok: true, ...setAgentPaused(Boolean(body.paused)) });
      }
      if (req.method === 'POST' && urlPath === '/v1/vyro') {
        const body = await readBody(req);
        const r = await handleVyroAction(
          host,
          String(body.action || ''),
          (body.params as Record<string, unknown> | undefined) ?? {},
          Boolean(body.confirm),
        );
        return sendJson(res, r.code, r.payload);
      }
      if (req.method === 'POST' && urlPath === '/v1/page') {
        const body = await readBody(req);
        const r = await handlePageOp(host, String(body.op || 'observe'), body);
        return sendJson(res, r.code, r.payload);
      }
      if (req.method === 'POST' && urlPath === '/v1/batch') {
        const body = await readBody(req);
        const steps = Array.isArray(body.steps) ? (body.steps as Array<Record<string, unknown>>) : [];
        const stopOnError = body.stopOnError !== false;
        const results: unknown[] = [];
        for (const step of steps.slice(0, 20)) {
          const tool = String(step.tool || 'vyro');
          const r = tool === 'vyro_page'
            ? await handlePageOp(host, String(step.op || 'observe'), step)
            : await handleVyroAction(host, String(step.action || ''), (step.params as Record<string, unknown> | undefined) ?? {}, Boolean(step.confirm));
          results.push({ tool, step: step.action ?? step.op, ok: r.code < 400, out: r.payload });
          if (stopOnError && r.code >= 400) break;
        }
        return sendJson(res, 200, { ok: true, steps: results.length, results });
      }
      sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String((err as Error)?.message || err) });
    }
  });

  return new Promise((resolve) => {
    server?.listen(0, '127.0.0.1', () => {
      const addr = server?.address();
      activePort = addr && typeof addr === 'object' ? addr.port : null;
      fs.mkdirSync(SESSION_DIR, { recursive: true });
      fs.writeFileSync(
        SESSION_FILE,
        JSON.stringify({ port: activePort, token: authToken, pid: process.pid, startedAt: Date.now() }, null, 2),
        { encoding: 'utf8', mode: 0o600 },
      );
      const st = getAgentStatus();
      statusCb?.(st);
      resolve(st);
    });
  });
}

export function stopAgentServer(): void {
  flushHeliosStoreSync();
  if (server) {
    try { server.close(); } catch { /* ignore close error */ }
    server = null;
  }
  activePort = null;
  authToken = '';
  try { fs.unlinkSync(SESSION_FILE); } catch { /* ignore missing session */ }
}
