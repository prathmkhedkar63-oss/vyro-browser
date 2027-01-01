import { describe, expect, it, vi } from 'vitest';
import { runCommand } from '../src/engine/controlApi';

describe('control API', () => {
  it('changes theme and rejects bad batches without applying them', async () => {
    const update = vi.fn();
    (window as unknown as { vyro: { settings: { update: typeof update } } }).vyro = { settings: { update } };
    await runCommand('>theme accent #ff8800');
    expect(document.documentElement.style.getPropertyValue('--mint')).toBe('#ff8800');
    await expect(runCommand('>apply {"theme":{"accent":"#000000"},"settings":{"githubRepo":"x/y"}}')).rejects.toThrow('not allowed');
    expect(document.documentElement.style.getPropertyValue('--mint')).toBe('#ff8800');
    expect(update).not.toHaveBeenCalled();
    await runCommand('>set showFloatingTabBubble true');
    expect(update).toHaveBeenCalledWith({ showFloatingTabBubble: true });
    await runCommand('>reset');
  });
});
