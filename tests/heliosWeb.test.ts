import { describe, expect, it } from 'vitest';
import {
  bm25Scores,
  dedupScrapeDocs,
  estimateTokensSaved,
  hamming32,
  recallMemoryPages,
  selectMmrIndices,
  simhash32,
  sliceDocumentByQuery,
} from '../src/engine/heliosWeb';
import { encodePageSnapshot, type PageSnapshot } from '../src/engine/agentProtocol';

describe('HELIOS-WEB Pure-Math Engine', () => {
  it('ranks query-relevant items higher via Okapi BM25 + MMR', () => {
    const docs = [
      'Navigation home about contact footer cookie policy',
      'Checkout payment credit card billing address submit order',
      'Sidebar newsletter subscribe promo banner',
    ];
    const scores = bm25Scores(docs, 'checkout submit order');
    expect(scores[1]).toBeGreaterThan(scores[0]);
    expect(scores[1]).toBeGreaterThan(scores[2]);

    const picked = selectMmrIndices(
      docs.map((text, i) => ({ text, baseScore: 0.1, weight: i === 1 ? 1.25 : 0.7 })),
      'checkout submit order',
      120,
      2,
    );
    expect(picked[0]).toBe(1);
  });

  it('strips cross-page boilerplate and near-duplicates via 32-bit SimHash', () => {
    const h1 = simhash32('Accept all cookies privacy policy terms of service navigation menu');
    const h2 = simhash32('Accept all cookies privacy policy terms of service navigation menu');
    expect(hamming32(h1, h2)).toBe(0);

    const boiler = 'Accept all cookies and privacy notice banner across every page footer.';
    const res = dedupScrapeDocs([
      { url: 'https://a.com/1', markdown: `# Page 1\n\n${boiler}\n\nUnique alpha content about Rust.` },
      { url: 'https://a.com/2', markdown: `# Page 2\n\n${boiler}\n\nUnique beta content about TypeScript.` },
    ]);
    expect(res[0].markdown).not.toContain('Accept all cookies');
    expect(res[0].markdown).toContain('Unique alpha content');
    expect(res[1].markdown).toContain('Unique beta content');
  });

  it('slices long documents by query and prioritizes query-matched refs in encodePageSnapshot', () => {
    const longDoc = [
      '# Intro\n\nGeneral overview.',
      'Navigation links and legal disclaimers.',
      'HELIOS-WEB uses Okapi BM25 and SimHash for ultra-low AI token usage.',
    ].join('\n\n');
    const sliced = sliceDocumentByQuery(longDoc, 'BM25 SimHash token', 140);
    expect(sliced).toContain('BM25');

    const snap: PageSnapshot = {
      hash: '1234abcd',
      tabId: 't1',
      url: 'https://example.com',
      title: 'Example',
      refs: [
        { id: 'e1', role: 'a', label: 'Privacy Policy', weight: 0.55 },
        { id: 'e2', role: 'btn', label: 'Deploy Release Build', weight: 1.25 },
      ],
      text: 'Welcome to Example',
      untrusted: true,
    };
    const wire = encodePageSnapshot(snap, 120, undefined, 'deploy build');
    expect(wire.indexOf('@e2')).toBeLessThan(wire.indexOf('@e1') === -1 ? 99999 : wire.indexOf('@e1'));
  });

  it('recalls indexed pages by BM25 + recency and estimates token savings', () => {
    const now = Date.now();
    const hits = recallMemoryPages(
      [
        { url: 'https://a.com', title: 'Cooking', snippet: 'Pasta recipe', simhash: 1, ts: now },
        { url: 'https://b.com', title: 'VYRO', snippet: 'HELIOS-WEB pure math browser engine', simhash: 2, ts: now },
      ],
      'HELIOS-WEB pure math',
    );
    expect(hits[0].url).toBe('https://b.com');
    expect(estimateTokensSaved(4000, 400)).toBe(900);
  });
});
