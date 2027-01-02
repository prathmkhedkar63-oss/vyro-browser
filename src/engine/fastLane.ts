/**
 * VYRO-X Fast-Lane Headless Engine (zero Chromium overhead, DNS-time SSRF protected).
 * Supports --dump md | text | links | assets | original + bounded parallel scrape pools.
 */
import { assertPublicUrl, type SsrfOptions } from './ssrfGuard';
import { dedupScrapeDocs, sliceDocumentByQuery } from './heliosWeb';

export type DumpMode = 'md' | 'text' | 'links' | 'assets' | 'original';

export interface FastFetchOptions extends SsrfOptions {
  dump?: DumpMode;
  timeoutMs?: number;
  maxBytes?: number;
  userAgent?: string;
  referer?: string;
  autoReferer?: boolean;
  query?: string;
  budgetChars?: number;
}

export interface FastFetchResult {
  ok: boolean;
  url: string;
  finalUrl?: string;
  status?: number;
  contentType?: string;
  elapsedMs: number;
  output?: string;
  error?: string;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function stripNoise(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

export function htmlToMarkdown(html: string): string {
  const clean = stripNoise(html);
  const titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const mainMatch = clean.match(/<(?:main|article)[^>]*>([\s\S]*?)<\/(?:main|article)>/i);
  let body = mainMatch ? mainMatch[1] : clean;

  body = body
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl, txt) => `\n\n${'#'.repeat(Number(lvl))} ${txt}\n\n`)
    .replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, txt) => {
      const label = txt.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      return label && !href.startsWith('javascript:') ? `[${label}](${href})` : label;
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<(?:p|div|section|br|tr)[^>]*>/gi, '\n')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(body)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';
  return title && !text.startsWith(`# ${title}`) ? `# ${title}\n\n${text}` : text;
}

export function htmlToText(html: string): string {
  return decodeEntities(stripNoise(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function extractLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)) {
    const raw = m[1].trim();
    if (!raw || raw.startsWith('javascript:') || raw.startsWith('mailto:')) continue;
    try {
      const u = new URL(raw, baseUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.add(u.href);
    } catch { /* ignore malformed href */ }
  }
  return [...out];
}

export function extractAssets(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<(?:img|script|link|source|video|audio)[^>]+(?:src|href)=["']([^"']+)["']/gi)) {
    try {
      const u = new URL(m[1].trim(), baseUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.add(u.href);
    } catch { /* ignore malformed asset url */ }
  }
  return [...out];
}

export async function fastFetch(rawUrl: string, options: FastFetchOptions = {}): Promise<FastFetchResult> {
  const t0 = performance.now();
  const dump = options.dump ?? 'md';
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 2_000_000;

  try {
    const safeUrl = await assertPublicUrl(rawUrl, { allowPrivate: options.allowPrivate });
    const reqHeaders: Record<string, string> = {
      'User-Agent': options.userAgent ?? 'Mozilla/5.0 (compatible; VYRO-X-FastLane/2.0)',
      Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    };
    if (options.referer) reqHeaders.Referer = options.referer;
    else if (options.autoReferer) reqHeaders.Referer = `${safeUrl.origin}/`;

    const res = await fetch(safeUrl.href, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: reqHeaders,
    });
    // Re-validate final URL after redirects to stop open-redirect SSRF bypass
    if (res.url && res.url !== safeUrl.href) {
      await assertPublicUrl(res.url, { allowPrivate: options.allowPrivate });
    }
    const contentType = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    const raw = buf.subarray(0, maxBytes).toString('utf8');
    const finalUrl = res.url || safeUrl.href;

    let output = raw;
    if (dump === 'md') output = htmlToMarkdown(raw);
    else if (dump === 'text') output = htmlToText(raw);
    else if (dump === 'links') output = extractLinks(raw, finalUrl).join('\n');
    else if (dump === 'assets') output = extractAssets(raw, finalUrl).join('\n');

    if (options.query && (dump === 'md' || dump === 'text')) {
      output = sliceDocumentByQuery(output, options.query, options.budgetChars ?? 2400);
    }

    return {
      ok: res.ok,
      url: rawUrl,
      finalUrl,
      status: res.status,
      contentType,
      elapsedMs: Number((performance.now() - t0).toFixed(1)),
      output,
    };
  } catch (err) {
    return {
      ok: false,
      url: rawUrl,
      elapsedMs: Number((performance.now() - t0).toFixed(1)),
      error: String((err as Error)?.message || err),
    };
  }
}

export async function fastScrapePool(
  urls: string[],
  options: FastFetchOptions & { concurrency?: number } = {},
): Promise<FastFetchResult[]> {
  const limit = Math.max(1, Math.min(32, options.concurrency ?? 8));
  const results = new Array<FastFetchResult>(urls.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < urls.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await fastFetch(urls[idx], options);
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, urls.length) }, () => worker()));

  const dump = options.dump ?? 'md';
  if ((dump === 'md' || dump === 'text') && results.filter((r) => r.ok && r.output).length >= 2) {
    const okEntries = results
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => r.ok && typeof r.output === 'string' && r.output.length > 0);
    const deduped = dedupScrapeDocs(okEntries.map(({ r }) => ({ url: r.url, markdown: r.output! })));
    okEntries.forEach(({ idx }, di) => {
      results[idx].output = deduped[di].markdown;
    });
  }
  return results;
}
