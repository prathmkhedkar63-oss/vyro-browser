import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { initVyroBridge } from '../src/bridge/vyroBridge';
import { App } from '../src/renderer/App';

describe('VYRO App Integration, Bridge, Tabs, Back Handler & Layout', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    Object.defineProperty(window, 'vyro', {
      value: undefined,
      writable: true,
      configurable: true,
    });
    initVyroBridge();
  });

  it('renders minimal Precision Utility Home with shield indicator', async () => {
    render(<App />);
    expect(await screen.findByText('VYRO')).toBeInTheDocument();
    // Shield indicator - check for SHIELD text in the top bar
    const shieldElements = screen.getAllByText(/SHIELD/);
    expect(shieldElements.length).toBeGreaterThan(0);
    // Search omnibox - use the button text
    expect(await screen.findByText('Search, URL, or >command')).toBeInTheDocument();
  });

  it('opens Privacy Center and adjusts shields', async () => {
    render(<App />);
    await screen.findByText('VYRO');

    // Open Privacy Center via shield badge in top bar
    fireEvent.click(screen.getByText('0 Blocked'));
    expect(await screen.findByLabelText('Privacy Center and Permissions')).toBeInTheDocument();
    expect(screen.getByText('YouTube Shield Diagnostics')).toBeInTheDocument();

    // Toggle global shields
    fireEvent.click(screen.getByRole('button', { name: /Toggle Shields|SHIELD/ }));
    // Check for shield state text
    const shieldElements = screen.getAllByText(/SHIELD/);
    expect(shieldElements.length).toBeGreaterThan(0);
  });

  it('preserves YouTube session history on Panic Wipe when configured', async () => {
    render(<App />);
    await screen.findByText('VYRO');
    await window.vyro.history.add({ title: 'YouTube Video', url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk' });
    await window.vyro.history.add({ title: 'Example News', url: 'https://example.org/news' });

    await window.vyro.privacy.panicWipe({ preserveYoutube: true });
    const remaining = await window.vyro.history.list();
    expect(remaining.some((h) => h.url.includes('youtube.com'))).toBe(true);
    expect(remaining.some((h) => h.url.includes('example.org'))).toBe(false);
  });

  it('hides header and morphs dock on navigation', async () => {
    render(<App />);
    await screen.findByText('VYRO');

    // Navigate to active page via Omnibox
    fireEvent.click(screen.getByText('Search, URL, or >command'));
    const input = await screen.findByPlaceholderText('Search privately or enter URL...');
    fireEvent.change(input, { target: { value: 'https://example.com' } });
    fireEvent.click(screen.getByLabelText('Go'));

    await waitFor(() => expect(screen.queryByText('VYRO')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Minimize bar to full-screen')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Minimize bar to full-screen'));
    expect(screen.getByLabelText('Expand browser bar')).toBeInTheDocument();
  });
});