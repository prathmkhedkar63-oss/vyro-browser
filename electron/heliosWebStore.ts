/**
 * RAM-first, write-behind persistence for HELIOS-WEB Memory Index, Action Macros, and Telemetry.
 * Reads happen in <0.1ms from in-memory caches; disk flushes to ~/.vyro-agent/ are debounced async.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ActionMacro, HeliosWebTelemetry, MemoryPageEntry } from '../src/engine/heliosWeb';
import { estimateTokensSaved, recallMemoryPages, simhash32 } from '../src/engine/heliosWeb';

const AGENT_DIR = path.join(os.homedir(), '.vyro-agent');
const MEMORY_FILE = path.join(AGENT_DIR, 'memory.json');
const MACROS_FILE = path.join(AGENT_DIR, 'macros.json');
const METRICS_FILE = path.join(AGENT_DIR, 'metrics.json');

let memCache: MemoryPageEntry[] | null = null;
let macrosCache: ActionMacro[] | null = null;
let metricsCache: HeliosWebTelemetry | null = null;
const dirty = new Set<'mem' | 'macros' | 'metrics'>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function readJson<T>(file: string, fallback: T): T {
  try {
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T) : fallback;
  } catch {
    return fallback;
  }
}

function ensureLoaded(): void {
  if (!memCache) memCache = readJson<MemoryPageEntry[]>(MEMORY_FILE, []);
  if (!macrosCache) macrosCache = readJson<ActionMacro[]>(MACROS_FILE, []);
  if (!metricsCache) {
    const m = readJson<Partial<HeliosWebTelemetry>>(METRICS_FILE, {});
    metricsCache = {
      rawBytes: m.rawBytes ?? 0,
      wireBytes: m.wireBytes ?? 0,
      tokensSaved: m.tokensSaved ?? 0,
      deltaHits: m.deltaHits ?? 0,
      fastLaneCalls: m.fastLaneCalls ?? 0,
      macroHits: m.macroHits ?? 0,
      memoryHits: m.memoryHits ?? 0,
      memoryPages: memCache.length,
      macroCount: macrosCache.length,
    };
  }
}

function scheduleFlush(kind: 'mem' | 'macros' | 'metrics'): void {
  dirty.add(kind);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushAsync();
  }, 1200);
  if (typeof flushTimer.unref === 'function') flushTimer.unref();
}

async function flushAsync(): Promise<void> {
  if (dirty.size === 0) return;
  try {
    await fsp.mkdir(AGENT_DIR, { recursive: true });
    const jobs: Array<Promise<void>> = [];
    if (dirty.delete('mem') && memCache) {
      jobs.push(fsp.writeFile(MEMORY_FILE, JSON.stringify(memCache), 'utf8'));
    }
    if (dirty.delete('macros') && macrosCache) {
      jobs.push(fsp.writeFile(MACROS_FILE, JSON.stringify(macrosCache), 'utf8'));
    }
    if (dirty.delete('metrics') && metricsCache) {
      jobs.push(fsp.writeFile(METRICS_FILE, JSON.stringify(metricsCache), 'utf8'));
    }
    await Promise.all(jobs);
  } catch {
    // Ignore sandbox/read-only errors
  }
}

export function flushHeliosStoreSync(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (dirty.size === 0) return;
  try {
    fs.mkdirSync(AGENT_DIR, { recursive: true });
    if (dirty.delete('mem') && memCache) fs.writeFileSync(MEMORY_FILE, JSON.stringify(memCache), 'utf8');
    if (dirty.delete('macros') && macrosCache) fs.writeFileSync(MACROS_FILE, JSON.stringify(macrosCache), 'utf8');
    if (dirty.delete('metrics') && metricsCache) fs.writeFileSync(METRICS_FILE, JSON.stringify(metricsCache), 'utf8');
  } catch {
    // Ignore read-only errors
  }
}

export function getHeliosTelemetry(): HeliosWebTelemetry {
  ensureLoaded();
  return {
    ...metricsCache!,
    memoryPages: memCache!.length,
    macroCount: macrosCache!.length,
  };
}

export function recordHeliosSavings(
  rawBytes: number,
  wireBytes: number,
  kind: 'observe' | 'delta' | 'fastlane' | 'macro' | 'memory',
): HeliosWebTelemetry {
  ensureLoaded();
  const cur = metricsCache!;
  cur.rawBytes += Math.max(0, rawBytes);
  cur.wireBytes += Math.max(0, wireBytes);
  cur.tokensSaved += estimateTokensSaved(rawBytes, wireBytes);
  if (kind === 'delta') cur.deltaHits += 1;
  else if (kind === 'fastlane') cur.fastLaneCalls += 1;
  else if (kind === 'macro') cur.macroHits += 1;
  else if (kind === 'memory') cur.memoryHits += 1;
  scheduleFlush('metrics');
  return { ...cur, memoryPages: memCache!.length, macroCount: macrosCache!.length };
}

export function indexHeliosPage(url: string, title: string, content: string): void {
  if (!url || url.startsWith('vyro://') || !content.trim()) return;
  ensureLoaded();
  const snippet = content.replace(/\s+/g, ' ').trim().slice(0, 1200);
  const entry: MemoryPageEntry = {
    url,
    title: title || url,
    snippet,
    simhash: simhash32(snippet),
    ts: Date.now(),
  };
  memCache = [entry, ...memCache!.filter((p) => p.url !== url)].slice(0, 200);
  scheduleFlush('mem');
}

export function searchHeliosMemory(query: string, limit = 5): Array<MemoryPageEntry & { score: number }> {
  ensureLoaded();
  const hits = recallMemoryPages(memCache!, query, limit);
  if (hits.length > 0) recordHeliosSavings(hits.length * 4000, JSON.stringify(hits).length, 'memory');
  return hits;
}

export function saveHeliosMacro(domain: string, intent: string, steps: Array<Record<string, unknown>>): ActionMacro {
  ensureLoaded();
  const id = `${domain}:${intent}`.toLowerCase().replace(/[^a-z0-9:_-]+/g, '-');
  const existing = macrosCache!.find((m) => m.id === id);
  const macro: ActionMacro = {
    id,
    domain,
    intent,
    steps,
    hits: (existing?.hits ?? 0) + 1,
    updatedAt: Date.now(),
  };
  macrosCache = [macro, ...macrosCache!.filter((m) => m.id !== id)].slice(0, 100);
  scheduleFlush('macros');
  return macro;
}

export function listHeliosMacros(domain?: string): ActionMacro[] {
  ensureLoaded();
  return domain ? macrosCache!.filter((m) => m.domain === domain) : [...macrosCache!];
}

export function findHeliosMacro(idOrDomain: string, intent?: string): ActionMacro | null {
  ensureLoaded();
  if (intent) {
    const id = `${idOrDomain}:${intent}`.toLowerCase().replace(/[^a-z0-9:_-]+/g, '-');
    return macrosCache!.find((m) => m.id === id) ?? null;
  }
  return macrosCache!.find((m) => m.id === idOrDomain || m.domain === idOrDomain) ?? null;
}
