import { describe, expect, it } from 'vitest';
import {
  clampLoudness,
  clampPlaybackSpeed,
  isSafeNavigableUrl,
  isTrustedRendererOrigin,
  isValidEqPreset,
  isValidPermissionDecision,
  isValidPermissionKind,
  isValidSleepTimer,
} from '../electron/ipcValidation';

describe('IPC Security & Validation', () => {
  it('accepts only trusted renderer origins', () => {
    expect(isTrustedRendererOrigin('http://localhost:5173/')).toBe(true);
    expect(isTrustedRendererOrigin('file:///C:/vyro/dist/index.html')).toBe(true);
    expect(isTrustedRendererOrigin('https://evil-site.example')).toBe(false);
    expect(isTrustedRendererOrigin('')).toBe(false);
  });

  it('rejects unsafe javascript/data navigation schemes', () => {
    expect(isSafeNavigableUrl('https://youtube.com')).toBe(true);
    expect(isSafeNavigableUrl('vyro://home')).toBe(true);
    expect(isSafeNavigableUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeNavigableUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
  });

  it('clamps playback speed, loudness, EQ, sleep timer, and permissions cleanly', () => {
    expect(clampPlaybackSpeed(5)).toBe(2.5);
    expect(clampPlaybackSpeed(0.1)).toBe(0.75);
    expect(clampLoudness(320)).toBe(200);
    expect(clampLoudness(50)).toBe(100);
    expect(isValidEqPreset('bass')).toBe(true);
    expect(isValidEqPreset('invalid')).toBe(false);
    expect(isValidSleepTimer(30)).toBe(true);
    expect(isValidSleepTimer(99)).toBe(false);
    expect(isValidPermissionKind('microphone')).toBe(true);
    expect(isValidPermissionDecision('allow')).toBe(true);
  });
});
