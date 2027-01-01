#!/usr/bin/env node
/**
 * VYRO SnapDebug CLI — Near-Zero-Token UI Screenshot & Geometry Debugger
 *
 * Usage:
 *   npm.cmd run vyro:snap                              Capture all flows + DOM audit + 1 contact sheet
 *   npm.cmd run vyro:snap -- --screens home,tabs,dj    Capture only specific screens
 *   npm.cmd run vyro:snap -- --baseline                Update SHA-256 visual baselines
 *   npm.cmd run vyro:snap -- --no-sheet                Skip contact sheet (pure 0-token DOM/hash audit)
 *   npm.cmd run vyro:snap -- --human                   Compact one-line-per-screen summary
 */
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const human = args.includes('--human');
const env = { ...process.env };

if (args.includes('--baseline')) env.VYRO_SNAP_UPDATE_BASELINE = '1';
if (args.includes('--no-sheet')) env.VYRO_SNAP_SHEET = '0';

const screensIdx = args.indexOf('--screens');
if (screensIdx !== -1 && args[screensIdx + 1]) {
  env.VYRO_SNAP_SCREENS = args[screensIdx + 1];
}

const isWin = process.platform === 'win32';
const electronExe = isWin
  ? path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
  : path.join(ROOT, 'node_modules', '.bin', 'electron');
const scriptPath = path.join(ROOT, 'scripts', 'vyro-snap-electron.cjs');

const child = spawn(electronExe, [scriptPath], {
  cwd: ROOT,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let out = '';
let err = '';
child.stdout.on('data', (d) => { out += d.toString(); });
child.stderr.on('data', (d) => { err += d.toString(); });
child.on('close', (code) => {
  const jsonStart = out.indexOf('{');
  if (jsonStart === -1) {
    console.error(out || err || `SnapDebug exited with code ${code}`);
    process.exit(code || 1);
  }
  const report = JSON.parse(out.slice(jsonStart));
  if (report.error || !Array.isArray(report.results)) {
    console.error(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  if (human) {
    console.log(
      `VYRO SnapDebug: ${report.ok ? 'CLEAN' : 'ISSUES'} | ${report.durationMs}ms | ${report.screens} screens | same=${report.same} changed=${report.changed} | issues=${report.totalIssues} | visionTokens=0`,
    );
    for (const s of report.results) {
      const flags = [
        s.overflowX ? 'overflowX' : '',
        s.overlaps.length ? `overlaps:${s.overlaps.length}` : '',
        s.offscreen.length ? `offscreen:${s.offscreen.length}` : '',
        s.clipped.length ? `clipped:${s.clipped.length}` : '',
      ].filter(Boolean).join(', ');
      console.log(`  - ${s.screen.padEnd(9)} ${s.diff.padEnd(7)} ${String(s.checked).padStart(2)} els  ${flags || 'OK'}${s.trigger === 'not-found' ? ' (trigger not found)' : ''}`);
    }
    if (report.sheet) console.log(`  Sheet: ${report.sheet}`);
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
  process.exit(code || 0);
});
