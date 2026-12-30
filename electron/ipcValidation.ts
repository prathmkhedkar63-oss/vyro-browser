import type { EqPreset, PermissionDecision, PermissionKind, SleepTimerMinutes } from '../src/shared/types';

export function isTrustedRendererOrigin(senderUrl: string): boolean {
  if (!senderUrl) return false;
  return (
    senderUrl.startsWith('http://localhost:5173') ||
    senderUrl.startsWith('http://127.0.0.1:5173') ||
    senderUrl.startsWith('file://')
  );
}

export function isSafeNavigableUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('vyro://') || trimmed.startsWith('about:blank')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function clampPlaybackSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  return Math.min(2.5, Math.max(0.75, Math.round(speed * 20) / 20));
}

export function clampLoudness(loudness: number): number {
  if (!Number.isFinite(loudness)) return 100;
  return Math.min(200, Math.max(100, Math.round(loudness)));
}

export function isValidEqPreset(eq: string): eq is EqPreset {
  return eq === 'flat' || eq === 'warm' || eq === 'bass' || eq === 'vocal';
}

export function isValidSleepTimer(min: number): min is SleepTimerMinutes {
  return min === 0 || min === 15 || min === 30 || min === 60;
}

export function isValidPermissionKind(kind: string): kind is PermissionKind {
  return kind === 'camera' || kind === 'microphone' || kind === 'location' || kind === 'notifications';
}

export function isValidPermissionDecision(decision: string): decision is PermissionDecision {
  return decision === 'allow' || decision === 'deny' || decision === 'ask';
}
