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

  it('renders iOS Liquid Glass Home with Apple Music YouTube player and songs, and handles 3D Tabs', async () => {
    render(<App />);
    expect(await screen.findByText('VYRO')).toBeInTheDocument();
    expect(screen.getByLabelText('YouTube Home Music Player')).toBeInTheDocument();
    expect(screen.getByText('Songs from YouTube')).toBeInTheDocument();
    expect(screen.getByLabelText('Pinned Sites')).toBeInTheDocument();
    expect(screen.getByLabelText('Browser Navigation Dock')).toBeInTheDocument();

    // Create a second tab & open 3D Tab Switcher
    fireEvent.click(screen.getByLabelText('New Tab'));
    await waitFor(() => expect(screen.getByText('2 Open Tabs · 3D View')).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('Open 3D Tab Switcher'));
    expect(screen.getByLabelText('3D Tab Switcher')).toBeInTheDocument();

    // Toggle 3D Grid and close switcher via Escape (hardware back)
    fireEvent.click(screen.getByText('3D Grid'));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByLabelText('3D Tab Switcher')).not.toBeInTheDocument());
  });

  it('opens YouTube DJ Deck, switches Speed/EQ/Stealth 144p, and handles Privacy Center & Back', async () => {
    render(<App />);
    await screen.findByText('VYRO');

    fireEvent.click(screen.getByLabelText('YouTube DJ Deck'));
    expect(screen.getByLabelText('YouTube DJ Audio Deck')).toBeInTheDocument();

    fireEvent.click(screen.getByText('1.5x'));
    fireEvent.click(screen.getByText('Bass+'));
    fireEvent.click(screen.getByText('Stealth 144p'));

    expect(await screen.findByLabelText('Stealth Curtain 144p OLED Blackout')).toBeInTheDocument();

    // Open Privacy Center via Escape reset -> click Privacy Shield badge
    await window.vyro.tabs.execMedia({ type: 'setStealth144p', enabled: false });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getAllByText(/Blocked/)[0]);
    expect(await screen.findByLabelText('Privacy Center and Permissions')).toBeInTheDocument();
    expect(screen.getByText('YouTube Shield Diagnostics')).toBeInTheDocument();

    // Close via popstate (Android hardware back)
    fireEvent(window, new PopStateEvent('popstate'));
    await waitFor(() => expect(screen.queryByLabelText('Privacy Center and Permissions')).not.toBeInTheDocument());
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

  it('hides upside header on active webpage and morphs downside bar to compact pill', async () => {
    render(<App />);
    await screen.findByText('VYRO');

    // Navigate to active page via Omnibox
    fireEvent.click(screen.getByText('Search privately or enter URL'));
    const input = await screen.findByPlaceholderText('Search privately or enter URL...');
    fireEvent.change(input, { target: { value: 'https://example.com' } });
    fireEvent.click(screen.getByLabelText('Go'));

    await waitFor(() => expect(screen.queryByText('VYRO')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Minimize bar to full-screen')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Minimize bar to full-screen'));
    expect(screen.getByLabelText('Expand browser bar')).toBeInTheDocument();
    expect(screen.getByLabelText('Open iPhone Music Player')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Expand browser bar'));
    expect(screen.getByLabelText('Minimize bar to full-screen')).toBeInTheDocument();
  });
});
