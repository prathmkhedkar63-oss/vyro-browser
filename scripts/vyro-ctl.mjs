#!/usr/bin/env node
/**
 * VYRO Mobile Control & Fast Update/Test API CLI
 * Usage:
 *   node scripts/vyro-ctl.mjs status
 *   node scripts/vyro-ctl.mjs theme ios-liquid-glass
 *   node scripts/vyro-ctl.mjs set layout.compactPillHeightPx 32
 *   node scripts/vyro-ctl.mjs check
 *   node scripts/vyro-ctl.mjs build:mobile
 *   node scripts/vyro-ctl.mjs test:yt-frames [url1,url2]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, 'vyro.config.json');

const PRESETS = {
  'ios-liquid-glass': {
    id: 'ios-liquid-glass',
    name: 'Apple iOS Liquid Glass',
    obsidian: '#000000',
    surface: 'rgba(28, 30, 38, 0.62)',
    surfaceElevated: 'rgba(40, 42, 52, 0.72)',
    surfaceSolid: '#0c0d12',
    ink: '#f5f7fa',
    inkMuted: 'rgba(235, 235, 245, 0.60)',
    border: 'rgba(255, 255, 255, 0.16)',
    specular: 'rgba(255, 255, 255, 0.34)',
    blurPx: 32,
    saturatePct: 180,
    accent: '#a5f3fc',
    accentSecondary: '#ddd6fe',
    prismGradient: 'linear-gradient(90deg, #a5f3fc 0%, #ddd6fe 25%, #fbcfe8 50%, #bbf7d0 75%, #fde68a 100%)',
    liquidChrome: 'linear-gradient(145deg, #ffffff 0%, #e4e4e7 32%, #a1a1aa 62%, #f4f4f5 100%)',
  },
};

function readConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function writeConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
}

function parseValue(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function setNested(obj, dotPath, value) {
  const keys = dotPath.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const k = keys[i];
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}

function run(cmd, envExtra = {}) {
  execSync(cmd, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...envExtra },
  });
}

const [command = 'status', arg1, arg2] = process.argv.slice(2);
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

switch (command) {
  case 'status': {
    const cfg = readConfig();
    console.log(JSON.stringify({
      version: cfg.version,
      target: cfg.target,
      theme: cfg.theme.id,
      homeMode: cfg.layout.homeMode,
      activeDockStyle: cfg.layout.activeDockStyle,
      musicButtonBesidePill: cfg.layout.musicButtonBesidePill,
      stitchProject: cfg.stitch.url,
    }, null, 2));
    break;
  }
  case 'theme': {
    if (!arg1 || !PRESETS[arg1]) {
      console.error(`Unknown theme "${arg1}". Available: ${Object.keys(PRESETS).join(', ')}`);
      process.exit(1);
    }
    const cfg = readConfig();
    cfg.theme = PRESETS[arg1];
    writeConfig(cfg);
    console.log(`Updated theme -> ${arg1}`);
    break;
  }
  case 'set': {
    if (!arg1 || arg2 === undefined) {
      console.error('Usage: node scripts/vyro-ctl.mjs set <dot.path> <value>');
      process.exit(1);
    }
    const cfg = readConfig();
    setNested(cfg, arg1, parseValue(arg2));
    writeConfig(cfg);
    console.log(`Updated ${arg1} = ${arg2}`);
    break;
  }
  case 'check': {
    run(`${npmCmd} run typecheck`);
    run(`${npmCmd} run lint`);
    run(`${npmCmd} test`);
    break;
  }
  case 'build:mobile': {
    run(`${npmCmd} run build:mobile`);
    break;
  }
  case 'test:yt-frames': {
    const cfg = readConfig();
    const urls = arg1 ? arg1.split(',').map((s) => s.trim()).filter(Boolean) : cfg.youtubeTest.urls;
    run(`${npxCmd} electron scripts/yt-frame-buffer-test.cjs`, {
      VYRO_YT_FRAME_URLS: urls.join(','),
      VYRO_YT_FRAME_DURATION_MS: String(cfg.youtubeTest.durationMs ?? 10000),
      VYRO_YT_MAX_BUFFERS: String(cfg.youtubeTest.maxAllowedBufferEvents ?? 2),
    });
    break;
  }
  default:
    console.error(`Unknown command: ${command}`);
    process.exit(1);
}
