/** VYRO Control API: one-line commands typed in the address bar (they start with ">"). See VYRO_CONTROL.md. */
import defaults from '../renderer/theme.json';
import type { VyroAPI, VyroSettings } from '../shared/types';

type Theme = typeof defaults;
const KEY = 'vyro.theme';
const LIMITS = { glass: [0, 0.4], blur: [0, 24], glow: [0, 2], speed: [0, 3] } as const;
const SETTINGS: Record<string, readonly unknown[] | 'boolean' | 'number'> = {
  searchEngine: ['duckduckgo', 'startpage', 'brave', 'google', 'youtube'],
  reducedMotionOverride: ['system', 'reduce', 'motion'],
  defaultSpeed: 'number',
  preserveYoutubeOnWipe: 'boolean',
  doubleClickVolumeTrackSkip: 'boolean',
  backgroundAudioEnabled: 'boolean',
  showFloatingHeadphones: 'boolean',
  showFloatingTabBubble: 'boolean',
};
export const HELP = '>theme accent #ff8800 | >set searchEngine youtube | >open site.com | >media play|pause|next|prev|144p|reset | >privacy on|off | >agent pause|resume|status | >newtab | >closetab | >reopen | >reset';

function readTheme(): Theme {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
}

export function applyTheme(theme: Theme = readTheme()) {
  const style = document.documentElement.style;
  style.setProperty('--mint', theme.accent);
  style.setProperty('--bg', theme.background);
  style.setProperty('--glass', `rgba(255,255,255,${theme.glass})`);
  style.setProperty('--blur', `${theme.blur}px`);
  style.setProperty('--glow', String(theme.glow));
  style.setProperty('--speed', String(theme.speed));
}

function setTheme(patch: Record<string, unknown>) {
  const next = readTheme() as Record<string, unknown>;
  for (const [key, raw] of Object.entries(patch)) {
    if (!Object.prototype.hasOwnProperty.call(defaults, key)) throw new Error(`Unknown theme key: ${key}`);
    if (key === 'accent' || key === 'background') {
      if (!/^#[0-9a-f]{6}$/i.test(String(raw))) throw new Error(`${key} needs a color like #ff8800`);
      next[key] = raw;
    } else {
      const [min, max] = LIMITS[key as keyof typeof LIMITS];
      const value = Number(raw);
      if (!(value >= min && value <= max)) throw new Error(`${key} must be ${min} to ${max}`);
      next[key] = value;
    }
  }
  localStorage.setItem(KEY, JSON.stringify(next));
  applyTheme(next as Theme);
}

function checkSettings(patch: Record<string, unknown>): Partial<VyroSettings> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(patch)) {
    const rule = Object.prototype.hasOwnProperty.call(SETTINGS, key) ? SETTINGS[key] : undefined;
    if (!rule) throw new Error(`Setting not allowed: ${key}`);
    const text = String(raw);
    const value = rule === 'boolean' ? { true: true, false: false }[text] : rule === 'number' ? Number(text) : text;
    const valid = rule === 'boolean' ? value !== undefined : rule === 'number' ? Number(value) >= 0.25 && Number(value) <= 3 : rule.includes(value);
    if (!valid) throw new Error(`Bad value for ${key}`);
    out[key] = value;
  }
  return out as Partial<VyroSettings>;
}

/** Runs one command and returns a short message. Only call this with text the user typed. */
export async function runCommand(line: string): Promise<string> {
  const text = line.trim().replace(/^>\s*/, '');
  const [name, ...args] = text.split(/\s+/);
  const api = (window as unknown as { vyro: VyroAPI }).vyro;
  switch (name.toLowerCase()) {
    case 'theme':
      setTheme({ [args[0]]: args[1] });
      return 'Theme updated';
    case 'set':
      await api.settings.update(checkSettings({ [args[0]]: args[1] }));
      return 'Setting saved';
    case 'apply': {
      // Validate everything first, so a bad batch changes nothing
      const batch = JSON.parse(text.slice(name.length));
      const settings = checkSettings(batch.settings ?? {});
      if (batch.theme) setTheme(batch.theme);
      await api.settings.update(settings);
      return 'Changes applied';
    }
    case 'reset':
      localStorage.removeItem(KEY);
      applyTheme();
      return 'Theme reset';
    case 'open':
      await api.tabs.navigate(args.join(' '));
      return 'Opening';
    case 'newtab':
      await api.tabs.create({ url: args[0] || 'vyro://home', activate: true });
      return 'New tab';
    case 'closetab': {
      const id = await api.tabs.getActiveId();
      if (id) await api.tabs.close(id);
      return 'Tab closed';
    }
    case 'reopen':
      return (await api.tabs.restoreClosed()) ? 'Tab reopened' : 'Nothing to reopen';
    case 'media': {
      const sub = (args[0] || 'toggle').toLowerCase();
      if (sub === 'play') await api.tabs.execMedia({ type: 'play' });
      else if (sub === 'pause') await api.tabs.execMedia({ type: 'pause' });
      else if (sub === 'next') await api.tabs.execMedia({ type: 'next' });
      else if (sub === 'prev') await api.tabs.execMedia({ type: 'prev' });
      else if (sub === '144p') await api.tabs.execMedia({ type: 'setStealth144p', enabled: args[1] !== 'off' });
      else if (sub === 'reset') await api.tabs.execMedia({ type: 'resetStream' });
      else await api.tabs.execMedia({ type: 'togglePlay' });
      return `Media: ${sub}`;
    }
    case 'privacy': {
      const sub = (args[0] || 'on').toLowerCase();
      await api.privacy.toggleGlobalShields(sub !== 'off');
      return `Shields ${sub !== 'off' ? 'ON' : 'OFF'}`;
    }
    case 'agent': {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'pause' && api.system.setAgentPaused) { await api.system.setAgentPaused(true); return 'Agent paused'; }
      if (sub === 'resume' && api.system.setAgentPaused) { await api.system.setAgentPaused(false); return 'Agent resumed'; }
      if (api.system.getAgentStatus) {
        const st = await api.system.getAgentStatus();
        return `Agent ${st.enabled ? (st.paused ? 'PAUSED' : 'ON') : 'OFF'} (${st.recentCount} ops)`;
      }
      return 'Agent unavailable on web';
    }
    default:
      return HELP;
  }
}
