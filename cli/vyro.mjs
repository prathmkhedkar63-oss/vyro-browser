#!/usr/bin/env node
/* global process, console, fetch, AbortSignal, performance */
/**
 * VYRO-X CLI — Obscura-surpassing Fast-Lane fetcher, parallel scraper, MCP launcher & status check.
 * Usage:
 *   vyro fetch <url> [--dump md|text|links|assets|original] [--allow-private] [--timeout 10]
 *   vyro scrape <url1> <url2>... [--concurrency 8] [--dump md|text|links] [--json]
 *   vyro status
 *   vyro mcp
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const cmd = args[0] || 'help';

const getFlag = (name, fallback = null) => {
  const i = args.indexOf(name);
  return i !== -1 && i + 1 < args.length ? args[i + 1] : fallback;
};
const hasFlag = (name) => args.includes(name);

function loadFastLane() {
  const modPath = path.join(ROOT, 'dist-electron', 'src', 'engine', 'fastLane.js');
  if (!fs.existsSync(modPath)) {
    console.error('Fast-Lane engine not compiled yet. Run: npm run build:main');
    process.exit(1);
  }
  return require(modPath);
}

function loadHeliosStore() {
  const modPath = path.join(ROOT, 'dist-electron', 'electron', 'heliosWebStore.js');
  if (!fs.existsSync(modPath)) return null;
  return require(modPath);
}

if (cmd === 'mcp') {
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'vyro-mcp.mjs')], { stdio: 'inherit' });
  child.on('close', (code) => process.exit(code ?? 0));
} else if (cmd === 'stats') {
  const store = loadHeliosStore();
  console.log(JSON.stringify(store ? store.getHeliosTelemetry() : { ok: false, hint: 'Run npm run build:main' }, null, 2));
} else if (cmd === 'recall') {
  const query = args.slice(1).join(' ').trim();
  if (!query) { console.error('Usage: vyro recall <query>'); process.exit(1); }
  const store = loadHeliosStore();
  if (!store) { console.error('Run npm run build:main first.'); process.exit(1); }
  console.log(JSON.stringify(store.searchHeliosMemory(query, 5), null, 2));
} else if (cmd === 'status') {
  const sessFile = path.join(os.homedir(), '.vyro-agent', 'session.json');
  if (!fs.existsSync(sessFile)) {
    console.log(JSON.stringify({ ok: false, running: false, hint: 'Launch VYRO desktop to enable live MCP control.' }));
    process.exit(0);
  }
  const sess = JSON.parse(fs.readFileSync(sessFile, 'utf8'));
  fetch(`http://127.0.0.1:${sess.port}/v1/status`, {
    headers: { Authorization: `Bearer ${sess.token}` },
    signal: AbortSignal.timeout(3000),
  })
    .then(async (r) => console.log(JSON.stringify(await r.json(), null, 2)))
    .catch((e) => {
      console.log(JSON.stringify({ ok: false, running: false, error: String(e?.message || e) }));
      process.exit(1);
    });
} else if (cmd === 'fetch') {
  const url = args.slice(1).find((a) => !a.startsWith('--'));
  if (!url) { console.error('Usage: vyro fetch <url> [--dump md|text|links|assets|original]'); process.exit(1); }
  const { fastFetch } = loadFastLane();
  const query = getFlag('--query', null);
  fastFetch(url, {
    dump: getFlag('--dump', 'md'),
    allowPrivate: hasFlag('--allow-private'),
    timeoutMs: Number(getFlag('--timeout', '10')) * 1000,
    ...(query ? { query } : {}),
  }).then((res) => {
    if (!res.ok) {
      console.error(JSON.stringify({ ok: false, url: res.url, status: res.status, error: res.error }));
      process.exit(1);
    }
    const store = loadHeliosStore();
    if (store && res.output) {
      store.indexHeliosPage(res.finalUrl || res.url, res.finalUrl || res.url, res.output);
      store.recordHeliosSavings(res.output.length * 3, res.output.length, 'fastlane');
      store.flushHeliosStoreSync();
    }
    if (hasFlag('--json')) console.log(JSON.stringify(res, null, 2));
    else process.stdout.write(`${res.output || ''}\n`);
  });
} else if (cmd === 'scrape') {
  const urls = [];
  for (let i = 1; i < args.length; i += 1) {
    if (['--dump', '--timeout', '--concurrency', '--referer', '--query'].includes(args[i])) { i += 1; continue; }
    if (args[i].startsWith('--')) continue;
    urls.push(args[i]);
  }
  if (urls.length === 0) { console.error('Usage: vyro scrape <url1> <url2>... [--concurrency 8] [--dump md|text|links]'); process.exit(1); }
  const { fastScrapePool } = loadFastLane();
  const t0 = performance.now();
  const query = getFlag('--query', null);
  const referer = getFlag('--referer', null);
  fastScrapePool(urls, {
    concurrency: Number(getFlag('--concurrency', '8')),
    dump: getFlag('--dump', 'md'),
    allowPrivate: hasFlag('--allow-private'),
    autoReferer: hasFlag('--auto-referer'),
    timeoutMs: Number(getFlag('--timeout', '10')) * 1000,
    ...(query ? { query } : {}),
    ...(referer ? { referer } : {}),
  }).then((results) => {
    const store = loadHeliosStore();
    if (store) {
      let wireLen = 0;
      for (const r of results) {
        if (r.ok && r.output) {
          wireLen += r.output.length;
          store.indexHeliosPage(r.finalUrl || r.url, r.finalUrl || r.url, r.output);
        }
      }
      if (wireLen > 0) {
        store.recordHeliosSavings(wireLen * 3, wireLen, 'fastlane');
        store.flushHeliosStoreSync();
      }
    }
    const wallMs = Number((performance.now() - t0).toFixed(0));
    const okCount = results.filter((r) => r.ok).length;
    console.log(JSON.stringify({ ok: okCount === results.length, count: results.length, okCount, wallMs, results }, null, 2));
    process.exit(okCount === results.length ? 0 : 1);
  });
} else {
  console.log(`VYRO-X CLI
  vyro fetch <url> [--dump md|text|links|assets|original] [--allow-private] [--timeout 10] [--json]
  vyro scrape <url1> <url2>... [--concurrency 8] [--dump md|text|links] [--allow-private]
  vyro status
  vyro mcp`);
}
