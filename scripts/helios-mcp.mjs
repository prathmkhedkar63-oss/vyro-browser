#!/usr/bin/env node
/**
 * HELIOS-G v5.0 Universal — Zero-Dependency stdio JSON-RPC 2.0 MCP Server
 * Works with either vyro-helios.mjs (inside VYRO) or helios.mjs (standalone).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const HELIOS_BIN = fs.existsSync(path.join(DIR, 'helios.mjs'))
  ? path.join(DIR, 'helios.mjs')
  : path.join(DIR, 'vyro-helios.mjs');

const TOOLS = [
  { name: 'helios_init', description: 'Detect repo languages/toolchains and generate helios.config.json', inputSchema: { type: 'object', properties: {} } },
  { name: 'helios_pack', description: 'Universal BM25+CSR-PPR MMR context pack across 35+ languages', inputSchema: { type: 'object', properties: { query: { type: 'string' }, budget: { type: 'number' }, compact: { type: 'boolean' }, since: { type: 'string' } }, required: ['query'] } },
  { name: 'helios_diff_pack', description: 'Hunk-level git diff pack mapped to enclosing symbols', inputSchema: { type: 'object', properties: { budget: { type: 'number' } } } },
  { name: 'helios_analyze', description: 'Universal parallel analyzer (stubs + guards + Tarjan cycles + unused + LSH dups + cached toolchain checks)', inputSchema: { type: 'object', properties: { full: { type: 'boolean' }, onFail: { type: 'boolean' } } } },
  { name: 'helios_guard', description: 'Cross-language static sentinel (template regex, Python bare except, Rust todo!, IPC deadlock, learned invariants)', inputSchema: { type: 'object', properties: {} } },
  { name: 'helios_contracts', description: 'IPC contract parity and Tarjan SCC dependency cycle check', inputSchema: { type: 'object', properties: {} } },
  { name: 'helios_solve', description: 'Root-cause brief combining BM25+PPR + git churn + guards', inputSchema: { type: 'object', properties: { symptom: { type: 'string' } }, required: ['symptom'] } },
  { name: 'helios_tune', description: 'Auto-tune BM25/PPR/hub math parameters on current repo', inputSchema: { type: 'object', properties: {} } },
  { name: 'helios_build', description: 'Merkle-cached parallel build (auto-detects toolchain)', inputSchema: { type: 'object', properties: { force: { type: 'boolean' } } } },
  { name: 'helios_impact', description: 'Transitive reverse-dependency blast radius + impacted tests', inputSchema: { type: 'object', properties: { file: { type: 'string' } }, required: ['file'] } },
  { name: 'helios_stats', description: 'Cumulative token and latency savings ledger', inputSchema: { type: 'object', properties: {} } },
];

function send(obj) { process.stdout.write(`${JSON.stringify(obj)}\n`); }

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let req; try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;

  if (method === 'initialize') {
    send({ jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'helios-g', version: '5.0.0' } } });
  } else if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  } else if (method === 'tools/call') {
    const name = params?.name;
    const a = params?.arguments || {};
    let args = [];
    if (name === 'helios_init') args = ['init'];
    else if (name === 'helios_pack') args = ['pack', a.query || '', '--budget', String(a.budget || 600), ...(a.compact ? ['--fmt', 'compact'] : []), ...(a.since ? ['--since', a.since] : [])];
    else if (name === 'helios_diff_pack') args = ['diff-pack', '--budget', String(a.budget || 600)];
    else if (name === 'helios_analyze') args = ['analyze', ...(a.full ? ['--full'] : []), ...(a.onFail ? ['--on-fail'] : [])];
    else if (name === 'helios_guard') args = ['guard'];
    else if (name === 'helios_contracts') args = ['contracts'];
    else if (name === 'helios_solve') args = ['solve', a.symptom || ''];
    else if (name === 'helios_tune') args = ['tune'];
    else if (name === 'helios_build') args = ['build', ...(a.force ? ['--force'] : [])];
    else if (name === 'helios_impact') args = ['impact', a.file || ''];
    else if (name === 'helios_stats') args = ['stats'];
    else { send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } }); return; }

    const res = spawnSync(process.execPath, [HELIOS_BIN, ...args], { cwd: process.cwd(), encoding: 'utf8' });
    send({ jsonrpc: '2.0', id, result: { isError: res.status !== 0, content: [{ type: 'text', text: (res.stdout || res.stderr || '').trim() }] } });
  } else if (id !== undefined) {
    send({ jsonrpc: '2.0', id, result: {} });
  }
});
