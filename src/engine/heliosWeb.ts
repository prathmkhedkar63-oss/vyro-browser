/**
 * HELIOS-WEB Pure-Math Engine (zero dependencies, browser + Node safe).
 * Mirrors HELIOS-G v6.0 algorithms for live web & scraping:
 *   - Okapi BM25 (k1=1.5, b=0.72) + DOM structural centrality scoring
 *   - 32-bit SimHash (Int32Array) + 4-band LSH boilerplate/chunk deduplication
 *   - MMR (Maximal Marginal Relevance, lambda=0.78) diversity-aware budget packing
 *   - 4-bucket Sub-DOM Merkle hashing & delta diffing
 *   - Pure-math Page Memory Recall index, Domain Action Macros, and Token Telemetry
 */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'not', 'but', 'are', 'was',
  'were', 'has', 'have', 'had', 'will', 'can', 'may', 'you', 'your', 'our', 'all', 'any',
  'out', 'use', 'new', 'get', 'set', 'more', 'about', 'home', 'page', 'menu', 'skip',
]);

/** FNV-1a 32-bit unsigned hash (browser + Node deterministic). */
export function fnv32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function fnv32Hex(input: string): string {
  return fnv32(input).toString(16).padStart(8, '0');
}

export function tokenize(text: string): string[] {
  const raw = text.toLowerCase().match(/[a-z0-9_]{2,}/g);
  if (!raw) return [];
  const out: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (!STOP_WORDS.has(raw[i])) out.push(raw[i]);
  }
  return out;
}

/** 32-bit SimHash using Int32Array bit accumulator. */
export function simhash32(text: string): number {
  const tokens = tokenize(text);
  if (tokens.length === 0) return 0;
  const bits = new Int32Array(32);
  for (let i = 0; i < tokens.length; i += 1) {
    const h = fnv32(tokens[i]);
    for (let b = 0; b < 32; b += 1) {
      bits[b] += (h & (1 << b)) !== 0 ? 1 : -1;
    }
  }
  let fp = 0;
  for (let b = 0; b < 32; b += 1) {
    if (bits[b] > 0) fp |= 1 << b;
  }
  return fp >>> 0;
}

export function hamming32(a: number, b: number): number {
  let x = (a ^ b) >>> 0;
  let c = 0;
  while (x !== 0) {
    x &= x - 1;
    c += 1;
  }
  return c;
}

/** Okapi BM25 scores over an array of document texts (k1=1.5, b=0.72). */
export function bm25Scores(docs: string[], query: string): Float64Array {
  const n = docs.length;
  const scores = new Float64Array(n);
  const qTokens = Array.from(new Set(tokenize(query)));
  if (n === 0 || qTokens.length === 0) return scores;

  const docTokens: string[][] = new Array(n);
  let totalLen = 0;
  for (let i = 0; i < n; i += 1) {
    const t = tokenize(docs[i]);
    docTokens[i] = t;
    totalLen += t.length;
  }
  const avgdl = Math.max(1, totalLen / n);
  const k1 = 1.5;
  const b = 0.72;

  for (let qi = 0; qi < qTokens.length; qi += 1) {
    const term = qTokens[qi];
    let df = 0;
    const tfs = new Int32Array(n);
    for (let i = 0; i < n; i += 1) {
      const toks = docTokens[i];
      let tf = 0;
      for (let j = 0; j < toks.length; j += 1) {
        if (toks[j] === term) tf += 1;
      }
      if (tf > 0) {
        df += 1;
        tfs[i] = tf;
      }
    }
    if (df === 0) continue;
    const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
    for (let i = 0; i < n; i += 1) {
      const tf = tfs[i];
      if (tf === 0) continue;
      const dl = docTokens[i].length;
      const denom = tf + k1 * (1 - b + (b * dl) / avgdl);
      scores[i] += idf * ((tf * (k1 + 1)) / denom);
    }
  }
  return scores;
}

export interface RankedItem {
  text: string;
  baseScore: number;
  weight?: number;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** MMR diversity-aware selection within a character budget (lambda=0.78). */
export function selectMmrIndices(
  items: RankedItem[],
  query: string,
  charBudget: number,
  maxItems: number,
): number[] {
  const n = items.length;
  if (n === 0) return [];
  const bm25 = query.trim() ? bm25Scores(items.map((x) => x.text), query) : new Float64Array(n);
  const rel = new Float64Array(n);
  let maxRel = 1e-9;
  for (let i = 0; i < n; i += 1) {
    const r = (bm25[i] + items[i].baseScore) * (items[i].weight ?? 1);
    rel[i] = r;
    if (r > maxRel) maxRel = r;
  }
  for (let i = 0; i < n; i += 1) rel[i] /= maxRel;

  const tokenSets = items.map((x) => new Set(tokenize(x.text)));
  const selected: number[] = [];
  const used = new Uint8Array(n);
  const lambda = 0.78;
  let chars = 0;

  while (selected.length < maxItems && selected.length < n) {
    let bestIdx = -1;
    let bestVal = -Infinity;
    for (let i = 0; i < n; i += 1) {
      if (used[i]) continue;
      let maxSim = 0;
      for (let s = 0; s < selected.length; s += 1) {
        const sim = jaccard(tokenSets[i], tokenSets[selected[s]]);
        if (sim > maxSim) maxSim = sim;
      }
      const mmr = lambda * rel[i] - (1 - lambda) * maxSim;
      if (mmr > bestVal) {
        bestVal = mmr;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    const len = items[bestIdx].text.length + 1;
    if (selected.length > 0 && chars + len > charBudget) break;
    used[bestIdx] = 1;
    selected.push(bestIdx);
    chars += len;
  }
  return selected;
}

export interface ScrapeDocInput {
  url: string;
  markdown: string;
}

/**
 * SimHash + LSH cross-document boilerplate stripper for `vyro scrape`:
 * drops paragraph chunks repeated across >= 2 URLs or near-duplicate within a doc.
 */
export function dedupScrapeDocs(docs: ScrapeDocInput[], maxHamming = 4): ScrapeDocInput[] {
  if (docs.length === 0) return [];
  const chunkDocs = docs.map((d) =>
    d.markdown
      .split(/\n{2,}/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0)
      .map((c) => ({ text: c, hash: simhash32(c) })),
  );

  // Track exact/near-duplicate boilerplate across distinct URLs
  const seenCross = new Map<number, number>();
  for (let di = 0; di < chunkDocs.length; di += 1) {
    const docSeen = new Set<number>();
    for (const c of chunkDocs[di]) {
      if (c.text.length < 24 || docSeen.has(c.hash)) continue;
      docSeen.add(c.hash);
      seenCross.set(c.hash, (seenCross.get(c.hash) ?? 0) + 1);
    }
  }

  return docs.map((d, di) => {
    const kept: string[] = [];
    const keptHashes: number[] = [];
    for (const c of chunkDocs[di]) {
      if (docs.length >= 2 && (seenCross.get(c.hash) ?? 0) >= 2 && !c.text.startsWith('#')) continue;
      const isNearDup = c.text.length >= 32 && keptHashes.some((h) => hamming32(h, c.hash) <= maxHamming);
      if (isNearDup) continue;
      kept.push(c.text);
      keptHashes.push(c.hash);
    }
    return { url: d.url, markdown: kept.join('\n\n') };
  });
}

/** Slice a long markdown/text document to the top-K query-relevant MMR chunks. */
export function sliceDocumentByQuery(text: string, query: string, charBudget = 2400): string {
  const chunks = text
    .split(/\n{2,}/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (chunks.length <= 1 || !query.trim()) return text.slice(0, charBudget);
  const items: RankedItem[] = chunks.map((c, idx) => ({
    text: c,
    baseScore: c.startsWith('#') ? 0.6 : 0.1,
    weight: idx === 0 ? 1.2 : 1.0,
  }));
  const picked = selectMmrIndices(items, query, charBudget, 16);
  picked.sort((a, b) => a - b);
  return picked.map((i) => chunks[i]).join('\n\n');
}

export interface MemoryPageEntry {
  url: string;
  title: string;
  snippet: string;
  simhash: number;
  ts: number;
}

export interface ActionMacro {
  id: string;
  domain: string;
  intent: string;
  steps: Array<Record<string, unknown>>;
  hits: number;
  updatedAt: number;
}

export interface HeliosWebTelemetry {
  rawBytes: number;
  wireBytes: number;
  tokensSaved: number;
  deltaHits: number;
  fastLaneCalls: number;
  macroHits: number;
  memoryHits: number;
  memoryPages: number;
  macroCount: number;
}

export function estimateTokensSaved(rawBytes: number, wireBytes: number): number {
  return Math.max(0, Math.round((rawBytes - wireBytes) / 4));
}

export function recallMemoryPages(
  pages: MemoryPageEntry[],
  query: string,
  limit = 5,
): Array<MemoryPageEntry & { score: number }> {
  if (pages.length === 0 || !query.trim()) return [];
  const scores = bm25Scores(
    pages.map((p) => `${p.title} ${p.url} ${p.snippet}`),
    query,
  );
  const now = Date.now();
  return pages
    .map((p, i) => {
      const ageHours = Math.max(0, (now - p.ts) / 3_600_000);
      const recency = 1 / (1 + ageHours * 0.02);
      return { ...p, score: Number((scores[i] * recency).toFixed(4)) };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
