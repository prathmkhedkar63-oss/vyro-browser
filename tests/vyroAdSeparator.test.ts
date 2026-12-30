import { describe, expect, it } from 'vitest';
import {
  TWINCORE_CONSTANTS,
  clampUserSpeed,
  classifyMediaTrack,
  createTwinCoreContext,
  resetContextForVideo,
  transitionTwinCoreContext,
  type AdSignalSnapshot,
} from '../src/engine/vyroAdSeparator';

function makeSignals(overrides: Partial<AdSignalSnapshot> = {}): AdSignalSnapshot {
  return {
    urlVideoId: 'video1',
    playerVideoId: 'video1',
    playerAdState: 0,
    hasAdClass: false,
    hasVisibleSkipButton: false,
    hasVisibleAdBadgeElement: false,
    hasScopedSponsoredLabel: false,
    hasYellowAdProgressBar: false,
    durationSec: 600,
    isPlayingMode: true,
    ...overrides,
  };
}

describe('VYRO TwinCore Dual-Channel Ad Separator', () => {
  it('clamps user playback rates strictly to [0.75, 2.5]', () => {
    expect(clampUserSpeed(16)).toBe(TWINCORE_CONSTANTS.MAX_USER_SPEED);
    expect(clampUserSpeed(8)).toBe(TWINCORE_CONSTANTS.MAX_USER_SPEED);
    expect(clampUserSpeed(0.1)).toBe(TWINCORE_CONSTANTS.MIN_USER_SPEED);
    expect(clampUserSpeed(Number.NaN)).toBe(1);
    expect(clampUserSpeed(1.5)).toBe(1.5);
  });

  it('classifies real content as CONTENT and resists playlist/long-video false positives', () => {
    const clean = classifyMediaTrack(makeSignals());
    expect(clean.kind).toBe('CONTENT');
    expect(clean.reasons).toContain('identity-verified-content');

    // Only a lone sponsored text label on a long video with verified matching ID must not quarantine
    const loneLabel = classifyMediaTrack(makeSignals({ hasScopedSponsoredLabel: true, durationSec: 420 }));
    expect(loneLabel.kind).toBe('CONTENT');
    expect(loneLabel.reasons).toContain('identity-verified-content');

    // Short video with matching ID and zero ad signals stays CONTENT
    const shortReal = classifyMediaTrack(makeSignals({ durationSec: 19 }));
    expect(shortReal.kind).toBe('CONTENT');
  });

  it('detects mobile m.youtube.com Sponsored + yellow bar ads even without .ad-showing', () => {
    const mobileAd = classifyMediaTrack(
      makeSignals({
        playerAdState: -1,
        hasAdClass: false,
        hasScopedSponsoredLabel: true,
        hasYellowAdProgressBar: true,
        durationSec: 15,
        playerVideoId: 'ad_xyz',
      }),
    );
    expect(mobileAd.kind).toBe('AD');
    expect(mobileAd.score).toBeGreaterThanOrEqual(TWINCORE_CONSTANTS.AD_ENTER_THRESHOLD);

    const badgeOnlyAd = classifyMediaTrack(
      makeSignals({
        hasVisibleAdBadgeElement: true,
        durationSec: 15,
      }),
    );
    expect(badgeOnlyAd.kind).toBe('AD');
  });

  it('enforces hysteresis on AD -> CONTENT exit and prevents 8x/16x speed leaks', () => {
    let ctx = createTwinCoreContext('video1');

    // User genuinely watches Video 1 at 1.25x unmuted
    const enter = transitionTwinCoreContext(
      ctx,
      { kind: 'AD', score: 100, reasons: ['player-ad-state-1'] },
      { muted: false, playbackRate: 1.25, nowMs: 1000 },
    );
    expect(enter.action).toBe('ENTER_AD_QUARANTINE');
    expect(enter.context.quarantined).toBe(true);
    expect(enter.context.userPlaybackRate).toBe(1.25);
    expect(enter.context.adsBlockedSession).toBe(1);
    ctx = enter.context;

    // First clean tick holds quarantine (hysteresis prevents veil flicker)
    const clean1 = transitionTwinCoreContext(
      ctx,
      { kind: 'CONTENT', score: 0, reasons: ['clean-content'] },
      { muted: true, playbackRate: 8, nowMs: 1090 },
    );
    expect(clean1.action).toBe('CONTINUE_AD_QUARANTINE');
    expect(clean1.context.quarantined).toBe(true);
    ctx = clean1.context;

    // Second clean tick restores exact user rate (1.25x) and unmuted state
    const clean2 = transitionTwinCoreContext(
      ctx,
      { kind: 'CONTENT', score: 0, reasons: ['clean-content'] },
      { muted: true, playbackRate: 8, nowMs: 1180 },
    );
    expect(clean2.action).toBe('EXIT_AD_QUARANTINE');
    expect(clean2.context.quarantined).toBe(false);
    expect(clean2.restorePlaybackRate).toBe(1.25);
    expect(clean2.restoreMuted).toBe(false);
    ctx = clean2.context;

    // If a leaked 16x rate somehow hits CONTENT directly, ENFORCE_CONTENT snaps back
    const leak = transitionTwinCoreContext(
      ctx,
      { kind: 'CONTENT', score: 0, reasons: ['clean-content'] },
      { muted: false, playbackRate: 16, nowMs: 1500 },
    );
    expect(leak.action).toBe('ENFORCE_CONTENT');
    expect(leak.restorePlaybackRate).toBe(1.25);
  });

  it('resets atomically on Video 1 -> Video 2 switch while preserving session count', () => {
    const duringAd = {
      ...createTwinCoreContext('video1'),
      trackKind: 'AD' as const,
      quarantined: true,
      userPlaybackRate: 16,
      userMuted: false,
      adsBlockedSession: 3,
      emptiedRecoveriesLeft: 0,
      adStartedAtMs: 5000,
    };

    const next = resetContextForVideo(duringAd, 'video2');
    expect(next.videoId).toBe('video2');
    expect(next.quarantined).toBe(false);
    expect(next.trackKind).toBe('UNKNOWN');
    expect(next.userPlaybackRate).toBe(TWINCORE_CONSTANTS.MAX_USER_SPEED);
    expect(next.userMuted).toBe(false);
    expect(next.adsBlockedSession).toBe(3);
    expect(next.emptiedRecoveriesLeft).toBe(TWINCORE_CONSTANTS.MAX_EMPTIED_RECOVERIES_PER_VIDEO);
    expect(next.adStartedAtMs).toBe(0);
  });
});
