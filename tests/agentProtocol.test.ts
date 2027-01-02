import { describe, expect, it } from 'vitest';
import {
  classifyAgentAction,
  diffPageSnapshots,
  encodePageSnapshot,
  estimateTokens,
  formatRefsHash,
  type PageSnapshot,
} from '../src/engine/agentProtocol';
import { HELP } from '../src/engine/controlApi';

function makeSnap(over: Partial<PageSnapshot> = {}): PageSnapshot {
  const refs = over.refs ?? [
    { id: 'e1', role: 'btn', label: 'Pause' },
    { id: 'e2', role: 'in', label: 'Search YouTube' },
  ];
  const url = over.url ?? 'https://m.youtube.com/watch?v=JgDNFQ2RaLQ';
  const title = over.title ?? 'Ed Sheeran - Sapphire';
  return {
    hash: formatRefsHash(refs, url, title),
    tabId: 'tab-1',
    url,
    title,
    refs,
    text: over.text ?? 'Official Music Video with smooth playback.',
    media: over.media ?? {
      active: true,
      isPlaying: true,
      currentTime: 12.4,
      duration: 183,
      bufferedAheadSec: 19.8,
      adsBlocked: 4,
    },
    untrusted: true,
  };
}

describe('VYRO Agent Protocol (low-token wire + security tiers)', () => {
  it('encodes compact wire snapshot within budget and includes media telemetry', () => {
    const snap = makeSnap();
    const wire = encodePageSnapshot(snap, 200);
    expect(wire).toContain('PAGE|h=');
    expect(wire).toContain('play=1');
    expect(wire).toContain('buf=19.8s');
    expect(wire).toContain('@e1 btn "Pause"');
    expect(wire).toContain('TXT:');
    expect(estimateTokens(wire)).toBeLessThanOrEqual(210);
  });

  it('produces tiny Merkle ref delta (+e, ~e, -e) and UNCHANGED shortcut', () => {
    const prev = makeSnap();
    expect(diffPageSnapshots(prev, prev)).toContain('UNCHANGED');

    const next = makeSnap({
      refs: [
        { id: 'e1', role: 'btn', label: 'Play' },
        { id: 'e3', role: 'a', label: 'Next Video', href: '/watch?v=abc' },
      ],
      media: { active: true, isPlaying: false, currentTime: 12.4, duration: 183, bufferedAheadSec: 19.8, adsBlocked: 4 },
    });
    const delta = diffPageSnapshots(prev, next, 200);
    expect(delta).toContain('~@e1 btn "Play"');
    expect(delta).toContain('+@e3 a "Next Video"');
    expect(delta).toContain('-@e2');
    expect(delta.length).toBeLessThan(encodePageSnapshot(next, 400).length);
  });

  it('enforces T0/T1/T2/T3 capability guard', () => {
    expect(classifyAgentAction('tabs.list')).toBe('T0');
    expect(classifyAgentAction('page.observe')).toBe('T0');
    expect(classifyAgentAction('tabs.navigate')).toBe('T1');
    expect(classifyAgentAction('media.toggle')).toBe('T1');
    expect(classifyAgentAction('privacy.panicWipe')).toBe('T2');
    expect(classifyAgentAction('page.eval')).toBe('T2');
    expect(classifyAgentAction('vault.listItems')).toBe('T3');
    expect(classifyAgentAction('cookies.dump')).toBe('T3');
  });

  it('advertises youtube, media, privacy, and agent commands in controlApi HELP', () => {
    expect(HELP).toContain('youtube');
    expect(HELP).toContain('>media');
    expect(HELP).toContain('>privacy');
    expect(HELP).toContain('>agent');
  });
});
