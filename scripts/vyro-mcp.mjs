#!/usr/bin/env node
/**
 * VYRO Browser — Zero-Dependency 3-Tool Polymorphic MCP Server (~260t schema)
 * Uses RAM-cached session auth + persistent HTTP Keep-Alive over 127.0.0.1 for <2ms IPC overhead.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const SESSION_FILE = path.join(os.homedir(), '.vyro-agent', 'session.json');
const keepAliveAgent = new http.Agent({ keepAlive: true, maxSockets: 4 });
let cachedSession = null;
let cachedMtime = 0;

const TOOLS = [
  {
    name: 'vyro',
    description: 'Control VYRO tabs (waitUntilReady:true), auth.status, agent.context, privacy, library, settings, system, HELIOS-WEB memory.search/macro.run/helios.stats.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        params: { type: 'object' },
        confirm: { type: 'boolean' },
      },
      required: ['action'],
    },
  },
  {
    name: 'vyro_page',
    description: 'Fast @eN ref observation (with BM25 query slicing & since delta) + 1-call findClick/act/extract.',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['observe', 'act', 'extract', 'eval', 'screenshot'] },
        mode: { type: 'string', enum: ['refs', 'text', 'yt', 'full'] },
        since: { type: 'string' },
        budget: { type: 'number' },
        filter: { type: 'string' },
        query: { type: 'string' },
        kind: { type: 'string', enum: ['click', 'findClick', 'type', 'fill', 'select', 'press', 'scroll', 'hover', 'wait'] },
        ref: { type: 'string' },
        selector: { type: 'string' },
        text: { type: 'string' },
        key: { type: 'string' },
        dy: { type: 'number' },
        scrollDy: { type: 'number' },
        ms: { type: 'number' },
        retryMs: { type: 'number' },
        attr: { type: 'string' },
        limit: { type: 'number' },
        code: { type: 'string' },
        confirm: { type: 'boolean' },
        json: { type: 'boolean' },
      },
      required: ['op'],
    },
  },
  {
    name: 'vyro_batch',
    description: 'Execute up to 20 vyro/vyro_page steps in one round-trip.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: { type: 'array', items: { type: 'object' } },
        stopOnError: { type: 'boolean' },
      },
      required: ['steps'],
    },
  },
];

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function readSession() {
  try {
    const st = fs.statSync(SESSION_FILE);
    if (cachedSession && st.mtimeMs === cachedMtime) return cachedSession;
    cachedSession = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    cachedMtime = st.mtimeMs;
    return cachedSession;
  } catch {
    cachedSession = null;
    cachedMtime = 0;
    return null;
  }
}

function postKeepAlive(port, token, endpoint, payloadStr) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: endpoint,
        method: 'POST',
        agent: keepAliveAgent,
        timeout: 15000,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payloadStr),
          Authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { raw += c; });
        res.on('end', () => resolve({ status: res.statusCode || 500, raw }));
      },
    );
    req.on('timeout', () => { req.destroy(new Error('TIMEOUT')); });
    req.on('error', reject);
    req.write(payloadStr);
    req.end();
  });
}

async function callVyro(endpoint, body) {
  const sess = readSession();
  if (!sess?.port || !sess?.token) {
    return { ok: false, text: 'VYRO desktop is not running (no ~/.vyro-agent/session.json). Launch VYRO first.' };
  }
  const payloadStr = JSON.stringify(body);
  try {
    let { status, raw } = await postKeepAlive(sess.port, sess.token, endpoint, payloadStr);
    if (status === 401) {
      cachedSession = null;
      const fresh = readSession();
      if (fresh?.port && fresh?.token) {
        ({ status, raw } = await postKeepAlive(fresh.port, fresh.token, endpoint, payloadStr));
      }
    }
    const data = JSON.parse(raw);
    if (data && typeof data.wire === 'string' && !body.json) {
      return { ok: Boolean(data.ok), text: data.wire };
    }
    return { ok: status >= 200 && status < 300 && data?.ok !== false, text: raw };
  } catch (err) {
    cachedSession = null;
    return { ok: false, text: `VYRO connection failed: ${String(err?.message || err)}` };
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;

  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'vyro-browser', version: '1.5.0' },
      },
    });
  } else if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  } else if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    let endpoint = '';
    if (name === 'vyro') endpoint = '/v1/vyro';
    else if (name === 'vyro_page') endpoint = '/v1/page';
    else if (name === 'vyro_batch') endpoint = '/v1/batch';
    else {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } });
      return;
    }
    const out = await callVyro(endpoint, args);
    send({ jsonrpc: '2.0', id, result: { isError: !out.ok, content: [{ type: 'text', text: out.text }] } });
  } else if (id !== undefined) {
    send({ jsonrpc: '2.0', id, result: {} });
  }
});
