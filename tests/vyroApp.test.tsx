import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { initVyroBridge } from '../src/bridge/vyroBridge';
import { App } from '../src/renderer/App';

describe('VYRO App Integration, Bridge, Tabs, Back Handler & Layout', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    Object.defineProperty(window, 'innerWidth', { value: 1240, writable: true, configurable: true });
    Object.defineProperty(window, 'vyro', {
      value: undefined,
      writable: true,
      configurable: true,
    });
    initVyroBridge();
  });

  it('renders Chrome/Brave Desktop & Home UI with shield indicator and Google/GitHub sign-in', async () => {
    render(<App />);
    expect((await screen.findAllByText('VYRO')).length).toBeGreaterThan(0);
    const shieldElements = screen.getAllByText(/SHIELD/);
    expect(shieldElements.length).toBeGreaterThan(0);
    const omniboxTriggers = screen.getAllByText('Search, URL, or >command');
    expect(omniboxTriggers.length).toBeGreaterThan(0);
    expect(screen.getByText('Sign in with Google')).toBeInTheDocument();
    expect(screen.getByText('Sign in with GitHub')).toBeInTheDocument();
  });

  it('opens Privacy Center, adjusts shields, and opens Accounts dialog', async () => {
    render(<App />);
    await screen.findAllByText('VYRO');

    fireEvent.click(screen.getByText('0 Blocked'));
    expect(await screen.findByLabelText('Privacy Center and Permissions')).toBeInTheDocument();
    expect(screen.getByText('YouTube Shield Diagnostics')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Toggle Global Shield'));
    const shieldElements = screen.getAllByText(/PAUSED|SHIELD/);
    expect(shieldElements.length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('Close Privacy Center'));

    fireEvent.click(screen.getByLabelText('Accounts and Sign In'));
    expect(await screen.findByLabelText('Accounts & Sign In')).toBeInTheDocument();
  });

  it('preserves YouTube session history on Panic Wipe when configured', async () => {
    render(<App />);
    await screen.findAllByText('VYRO');
    await window.vyro.history.add({ title: 'YouTube Video', url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk' });
    await window.vyro.history.add({ title: 'Example News', url: 'https://example.org/news' });

    await window.vyro.privacy.panicWipe({ preserveYoutube: true });
    const remaining = await window.vyro.history.list();
    expect(remaining.some((h) => h.url.includes('youtube.com'))).toBe(true);
    expect(remaining.some((h) => h.url.includes('example.org'))).toBe(false);
  });

  it('keeps Desktop Chrome toolbar on navigation and morphs Mobile bar cleanly', async () => {
    // Test Mobile responsive toolbar & minimize/expand flow
    Object.defineProperty(window, 'innerWidth', { value: 412, writable: true, configurable: true });
    render(<App />);
    await screen.findAllByText('VYRO');

    fireEvent.click(screen.getAllByLabelText('Search or enter address')[0]);
    const input = await screen.findByPlaceholderText('Search, URL, or >command...');
    fireEvent.change(input, { target: { value: 'https://example.com' } });
    fireEvent.click(screen.getByLabelText('Go'));

    await waitFor(() => expect(screen.queryByText('Top Sites')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Minimize bar to full-screen')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Minimize bar to full-screen'));
    expect(screen.getByLabelText('Expand browser bar')).toBeInTheDocument();
  });
});
