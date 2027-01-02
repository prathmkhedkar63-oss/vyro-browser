#!/usr/bin/env node
/**
 * VYRO Browser — Zero-Dependency 3-Tool Polymorphic MCP Server (~260t schema)
 * Connects Antigravity / Claude / any MCP client to VYRO's loopback token-auth Agent Plane.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const SESSION_FILE = path.join(os.homedir(), '.vyro-agent', 'session.json');

const TOOLS = [
  {
    name: 'vyro',
    description: 'Control VYRO tabs, media/YT DJ, privacy, library, docs, utils, settings, theme, system. Actions use dot notation (e.g. tabs.navigate, media.toggle, privacy.stats).',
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
    description: 'Compact page perception (@eN refs + delta sync) & interaction.',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['observe', 'act', 'extract', 'eval', 'screenshot'] },
        mode: { type: 'string', enum: ['refs', 'text', 'yt', 'full'] },
        since: { type: 'string' },
        budget: { type: 'number' },
        filter: { type: 'string' },
        kind: { type: 'string', enum: ['click', 'type', 'fill', 'select', 'press', 'scroll', 'hover', 'wait'] },
        ref: { type: 'string' },
        selector: { type: 'string' },
        text: { type: 'string' },
        key: { type: 'string' },
        dy: { type: 'number' },
        ms: { type: 'number' },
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
  if (!fs.existsSync(SESSION_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  } catch {
    return null;
  }
}

async function callVyro(endpoint, body) {
  const sess = readSession();
  if (!sess?.port || !sess?.token) {
    return { ok: false, text: 'VYRO desktop is not running (no ~/.vyro-agent/session.json). Launch VYRO first.' };
  }
  try {
    const res = await fetch(`http://127.0.0.1:${sess.port}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sess.token}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json();
    // Return ultra-compact wire format whenever available
    if (data && typeof data.wire === 'string' && !body.json) {
      return { ok: Boolean(data.ok), text: data.wire };
    }
    return { ok: res.ok && data?.ok !== false, text: JSON.stringify(data) };
  } catch (err) {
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
