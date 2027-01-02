import { describe, expect, it, vi } from 'vitest';
import { assertPublicUrl, isPrivateIp } from '../src/engine/ssrfGuard';
import { extractAssets, extractLinks, fastScrapePool, htmlToMarkdown, htmlToText } from '../src/engine/fastLane';

describe('VYRO-X SSRF Guard (IPv4 + IPv6 + Scheme Protection)', () => {
  it('blocks private, loopback, link-local, CGNAT, and mapped IPv6 addresses', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('10.0.0.5')).toBe(true);
    expect(isPrivateIp('172.16.0.1')).toBe(true);
    expect(isPrivateIp('192.168.1.10')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('100.64.0.1')).toBe(true);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIp('1.1.1.1')).toBe(false);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
  });

  it('rejects disallowed schemes and localhost unless allowPrivate is true', async () => {
    await expect(assertPublicUrl('file:///etc/passwd')).rejects.toThrow('DISALLOWED_SCHEME');
    await expect(assertPublicUrl('http://localhost:3000')).rejects.toThrow('SSRF_BLOCKED_HOST');
    await expect(assertPublicUrl('http://127.0.0.1:8080')).rejects.toThrow('SSRF_BLOCKED_IP');
    await expect(assertPublicUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow('SSRF_BLOCKED_IP');
    const ok = await assertPublicUrl('http://127.0.0.1:3000/api', { allowPrivate: true });
    expect(ok.hostname).toBe('127.0.0.1');
  });
});

describe('VYRO-X Fast-Lane Headless Engine', () => {
  const sampleHtml = `
    <html><head><title>VYRO Docs</title><style>body{color:red}</style><script>alert(1)</script></head>
    <body><main><h1>Fast Lane</h1><p>Read <a href="/guide">the guide</a> and <code>vyro fetch</code>.</p>
    <ul><li>Zero Chromium</li><li>SSRF Guarded</li></ul>
    <img src="https://example.com/logo.png" /></main></body></html>
  `;

  it('converts HTML to clean Markdown and readable text without script/style noise', () => {
    const md = htmlToMarkdown(sampleHtml);
    expect(md).toContain('# VYRO Docs');
    expect(md).toContain('# Fast Lane');
    expect(md).toContain('[the guide](/guide)');
    expect(md).toContain('`vyro fetch`');
    expect(md).toContain('- Zero Chromium');
    expect(md).not.toContain('alert(1)');
    expect(htmlToText(sampleHtml)).not.toContain('color:red');
  });

  it('extracts normalized HTTP(S) links and assets', () => {
    expect(extractLinks(sampleHtml, 'https://example.com/docs/')).toEqual(['https://example.com/guide']);
    expect(extractAssets(sampleHtml, 'https://example.com/docs/')).toEqual(['https://example.com/logo.png']);
  });

  it('runs bounded concurrent fastScrapePool and reports SSRF blocks cleanly', async () => {
    const mockFetch = vi.fn(async () => new Response('<html><title>OK</title><body><p>Hello</p></body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    }));
    vi.stubGlobal('fetch', mockFetch);
    try {
      const results = await fastScrapePool(
        ['http://127.0.0.1:9999/secret', 'http://1.1.1.1/a', 'http://8.8.8.8/b'],
        { concurrency: 2, dump: 'md' },
      );
      expect(results[0].ok).toBe(false);
      expect(results[0].error).toContain('SSRF_BLOCKED_IP');
      expect(results[1].ok).toBe(true);
      expect(results[1].output).toContain('# OK');
      expect(results[2].ok).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
