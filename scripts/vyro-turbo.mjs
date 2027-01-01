#!/usr/bin/env node
/**
 * VYRO Turbo — AI-Native Parallel Check, Diagnostics & Fast-Loop Engine
 *
 * Designed so any AI model or developer can inspect, validate, test in parallel,
 * and diagnose the entire repo in a single compact JSON call (minimum tokens, minimum latency).
 *
 * Commands:
 *   node scripts/vyro-turbo.mjs status            Compact repo/version/artifact JSON snapshot
 *   node scripts/vyro-turbo.mjs map [dir]         Compact AST/symbol skeleton repo map (~95% fewer tokens)
 *   node scripts/vyro-turbo.mjs outline <file>    Line-indexed symbols for targeted file reads
 *   node scripts/vyro-turbo.mjs diff              Compact changed-file stat summary
 *   node scripts/vyro-turbo.mjs check             Parallel typecheck + lint + vitest with JSON summary
 *   node scripts/vyro-turbo.mjs check --human     Same parallel run with concise human table
 *   node scripts/vyro-turbo.mjs diagnose          Drift, conflict-marker, staleness & toolchain audit
 *   node scripts/vyro-turbo.mjs theme <key> <val> Update src/renderer/theme.json safely (validated)
 *   node scripts/vyro-turbo.mjs batch <json>      Atomic multi-step plan (theme + check)
 *   node scripts/vyro-turbo.mjs test <pattern>    Run targeted vitest file(s) fast
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';
const THEME_JSON_PATH = path.join(ROOT, 'src', 'renderer', 'theme.json');
const VYRO_CFG_PATH = path.join(ROOT, 'vyro.config.json');
const PKG_PATH = path.join(ROOT, 'package.json');
const GRADLE_PATH = path.join(ROOT, 'android', 'app', 'build.gradle');
const DIST_MOBILE_HTML = path.join(ROOT, 'dist-mobile', 'index.html');
const APK_PATH = path.join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

const THEME_LIMITS = { glass: [0, 0.4], blur: [0, 24], glow: [0, 2], speed: [0, 3] };

function safeReadJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function safeExec(cmd) {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function newestMtime(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let max = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      max = Math.max(max, newestMtime(full));
    } else {
      max = Math.max(max, fs.statSync(full).mtimeMs);
    }
  }
  return max;
}

function parseErrors(lane, output) {
  const lines = output.split(/\r?\n/);
  const errors = [];
  if (lane === 'typecheck') {
    for (const l of lines) {
      if (/error TS\d+:/i.test(l)) errors.push(l.trim());
    }
  } else if (lane === 'lint') {
    let curFile = '';
    for (const l of lines) {
      const trimmed = l.trim();
      if (/^[A-Za-z]:\\|^\//.test(trimmed) && /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(trimmed)) {
        curFile = path.relative(ROOT, trimmed);
      } else if (/^\d+:\d+\s+error\s+/.test(trimmed)) {
        errors.push(`${curFile} ${trimmed}`);
      }
    }
  } else if (lane === 'test') {
    for (const l of lines) {
      if (/FAIL\s+/.test(l) || /AssertionError|Error:/.test(l)) errors.push(l.trim());
    }
  }
  return errors.slice(0, 20);
}

function stripAnsi(text) {
  return text.replace(new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g'), '');
}

function runLane(name, args) {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = isWin
      ? spawn('cmd.exe', ['/d', '/s', '/c', `${npmBin} ${args.join(' ')}`], {
          cwd: ROOT,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
        })
      : spawn(npmBin, args, {
          cwd: ROOT,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
        });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', (code) => {
      const combined = stripAnsi(`${stdout}\n${stderr}`);
      const durationMs = Date.now() - startedAt;
      const summaryLine =
        name === 'test'
          ? (combined.match(/Tests\s+.+/)?.[0] ?? '').trim()
          : name === 'lint'
            ? (combined.match(/\d+\s+problems?\s+\([^)]+\)/)?.[0] ?? '0 errors').trim()
            : code === 0 ? '0 errors' : 'type errors';
      resolve({
        lane: name,
        ok: code === 0,
        exitCode: code ?? 1,
        durationMs,
        summary: summaryLine,
        errors: code === 0 ? [] : parseErrors(name, combined),
      });
    });
  });
}

function findMergeConflicts(dirPath, results = []) {
  const skip = new Set(['node_modules', '.git', 'dist', 'dist-mobile', 'dist-electron', 'build', '.gradle']);
  if (!fs.existsSync(dirPath)) return results;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      findMergeConflicts(full, results);
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs|json|css|java|xml|gradle)$/.test(entry.name)) {
      const text = fs.readFileSync(full, 'utf8');
      if (/^(<{7}|={7}|>{7})(\s|$)/m.test(text)) {
        results.push(path.relative(ROOT, full));
      }
    }
  }
  return results;
}

function getGradleVersion() {
  if (!fs.existsSync(GRADLE_PATH)) return null;
  const raw = fs.readFileSync(GRADLE_PATH, 'utf8');
  return {
    versionCode: Number(raw.match(/versionCode\s+(\d+)/)?.[1] ?? 0),
    versionName: raw.match(/versionName\s+"([^"]+)"/)?.[1] ?? '',
  };
}

function collectSourceFiles(dirPath, out = []) {
  const skip = new Set(['node_modules', '.git', 'dist', 'dist-mobile', 'dist-electron', 'build', '.gradle', 'assets']);
  if (!fs.existsSync(dirPath)) return out;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, out);
    else if (/\.(ts|tsx|mjs|cjs|java)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function extractSymbols(filePath) {
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const symbols = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const m =
      l.match(/^\s*export\s+(?:default\s+)?(?:async\s+)?(function|class|const|interface|type|enum)\s+([A-Za-z0-9_]+)/) ||
      l.match(/^\s*(?:public\s+)?(?:static\s+)?(class|interface)\s+([A-Za-z0-9_]+)/);
    if (m) symbols.push({ line: i + 1, kind: m[1], name: m[2] });
  }
  return { lineCount: lines.length, symbols };
}

function estimateTokens(str) {
  return Math.ceil(str.length / 4);
}

function applyThemePatch(patch) {
  const current = safeReadJson(THEME_JSON_PATH) ?? {};
  const next = { ...current };
  for (const [key, raw] of Object.entries(patch)) {
    if (!(key in current)) throw new Error(`Unknown theme key: ${key}`);
    if (key === 'accent' || key === 'background') {
      if (!/^#[0-9a-f]{6}$/i.test(String(raw))) throw new Error(`${key} must be #rrggbb`);
      next[key] = String(raw);
    } else {
      const [min, max] = THEME_LIMITS[key];
      const num = Number(raw);
      if (!(num >= min && num <= max)) throw new Error(`${key} must be ${min}..${max}`);
      next[key] = num;
    }
  }
  fs.writeFileSync(THEME_JSON_PATH, `${JSON.stringify(next)}\n`, 'utf8');
  return next;
}

const [, , command = 'status', ...rest] = process.argv;
const human = rest.includes('--human');

async function main() {
  switch (command) {
    case 'status': {
      const pkg = safeReadJson(PKG_PATH);
      const gradle = getGradleVersion();
      const theme = safeReadJson(THEME_JSON_PATH);
      const cfg = safeReadJson(VYRO_CFG_PATH);
      const head = safeExec('git rev-parse --short HEAD');
      const branch = safeExec('git branch --show-current');
      const dirty = safeExec('git status -s').split(/\r?\n/).filter(Boolean).length;
      const distMtime = fs.existsSync(DIST_MOBILE_HTML) ? fs.statSync(DIST_MOBILE_HTML).mtimeMs : 0;
      const srcMtime = newestMtime(path.join(ROOT, 'src'));
      console.log(JSON.stringify({
        ok: true,
        repo: { branch, head, dirtyFiles: dirty },
        versions: { package: pkg?.version ?? '', android: gradle },
        themeJson: theme,
        vyroConfigTheme: cfg?.theme?.id ?? '',
        artifacts: {
          mobileBundlePresent: distMtime > 0,
          mobileBundleStale: distMtime === 0 || srcMtime > distMtime,
          debugApkPresent: fs.existsSync(APK_PATH),
        },
        testFiles: fs.readdirSync(path.join(ROOT, 'tests')).filter((f) => /\.test\./.test(f)),
      }, null, 2));
      break;
    }

    case 'map': {
      const targetDir = rest[0] ? path.resolve(ROOT, rest[0]) : path.join(ROOT, 'src');
      const files = collectSourceFiles(targetDir);
      let rawBytes = 0;
      const entries = [];
      for (const f of files) {
        rawBytes += fs.statSync(f).size;
        const { lineCount, symbols } = extractSymbols(f);
        if (symbols.length > 0) {
          entries.push({
            file: path.relative(ROOT, f).replace(/\\/g, '/'),
            lines: lineCount,
            exports: symbols.map((s) => `${s.name}:${s.line}`),
          });
        }
      }
      const payload = JSON.stringify({ ok: true, files: entries.length, map: entries });
      const rawTokens = Math.ceil(rawBytes / 4);
      const mapTokens = estimateTokens(payload);
      console.log(JSON.stringify({
        ok: true,
        rawTokensEst: rawTokens,
        mapTokensEst: mapTokens,
        savedPct: `${((1 - mapTokens / Math.max(1, rawTokens)) * 100).toFixed(1)}%`,
        files: entries,
      }, null, 2));
      break;
    }

    case 'outline': {
      const rel = rest[0];
      if (!rel) throw new Error('Usage: node scripts/vyro-turbo.mjs outline <file>');
      const full = path.resolve(ROOT, rel);
      const { lineCount, symbols } = extractSymbols(full);
      console.log(JSON.stringify({
        ok: true,
        file: path.relative(ROOT, full).replace(/\\/g, '/'),
        lines: lineCount,
        symbols,
      }, null, 2));
      break;
    }

    case 'diff': {
      const stat = safeExec('git diff --stat');
      const untracked = safeExec('git ls-files --others --exclude-standard').split(/\r?\n/).filter(Boolean);
      console.log(JSON.stringify({
        ok: true,
        stat: stat ? stat.split(/\r?\n/) : [],
        untracked,
      }, null, 2));
      break;
    }

    case 'check': {
      const t0 = Date.now();
      const lanes = await Promise.all([
        runLane('typecheck', ['run', 'typecheck']),
        runLane('lint', ['run', 'lint']),
        runLane('test', ['test']),
      ]);
      const wallMs = Date.now() - t0;
      const sequentialMs = lanes.reduce((sum, l) => sum + l.durationMs, 0);
      const ok = lanes.every((l) => l.ok);
      const report = {
        ok,
        mode: 'parallel',
        wallMs,
        sequentialMs,
        speedup: `${(sequentialMs / Math.max(1, wallMs)).toFixed(2)}x`,
        savedMs: Math.max(0, sequentialMs - wallMs),
        lanes,
      };
      if (human) {
        console.log(`VYRO Turbo Check: ${ok ? 'PASS' : 'FAIL'} | wall=${wallMs}ms vs seq=${sequentialMs}ms (${report.speedup})`);
        for (const l of lanes) {
          console.log(`  - ${l.lane.padEnd(10)} ${l.ok ? 'OK  ' : 'FAIL'} ${String(l.durationMs).padStart(5)}ms  ${l.summary}`);
          for (const e of l.errors) console.log(`      ${e}`);
        }
      } else {
        console.log(JSON.stringify(report, null, 2));
      }
      process.exit(ok ? 0 : 1);
    }

    case 'test': {
      const pattern = rest.find((a) => !a.startsWith('--')) ?? '';
      const args = pattern ? ['test', '--', pattern] : ['test'];
      const res = await runLane('test', args);
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.ok ? 0 : 1);
    }

    case 'diagnose': {
      const pkg = safeReadJson(PKG_PATH);
      const gradle = getGradleVersion();
      const theme = safeReadJson(THEME_JSON_PATH);
      const cfg = safeReadJson(VYRO_CFG_PATH);
      const conflicts = findMergeConflicts(ROOT);
      const issues = [];
      if (pkg?.version && gradle?.versionName && pkg.version !== gradle.versionName) {
        issues.push(`Version drift: package.json (${pkg.version}) != android/app/build.gradle (${gradle.versionName})`);
      }
      if (theme?.accent && cfg?.theme?.accent && theme.accent.toLowerCase() !== cfg.theme.accent.toLowerCase()) {
        issues.push(`Theme accent drift: theme.json (${theme.accent}) != vyro.config.json (${cfg.theme.accent})`);
      }
      if (theme?.background && cfg?.theme?.obsidian && theme.background.toLowerCase() !== cfg.theme.obsidian.toLowerCase()) {
        issues.push(`Theme bg drift: theme.json (${theme.background}) != vyro.config.json (${cfg.theme.obsidian})`);
      }
      const distMtime = fs.existsSync(DIST_MOBILE_HTML) ? fs.statSync(DIST_MOBILE_HTML).mtimeMs : 0;
      const srcMtime = newestMtime(path.join(ROOT, 'src'));
      if (distMtime === 0 || srcMtime > distMtime) {
        issues.push('dist-mobile is stale relative to src/ (run npm run build:mobile)');
      }
      if (conflicts.length > 0) {
        issues.push(`Merge conflict markers found in: ${conflicts.join(', ')}`);
      }
      console.log(JSON.stringify({
        ok: issues.length === 0,
        issueCount: issues.length,
        issues,
        dualControlApisPresent:
          fs.existsSync(path.join(ROOT, 'src', 'engine', 'controlApi.ts')) &&
          fs.existsSync(path.join(ROOT, 'src', 'engine', 'vyroControlApi.ts')),
      }, null, 2));
      break;
    }

    case 'theme': {
      const [key, value] = rest;
      if (!key || value === undefined) {
        throw new Error('Usage: node scripts/vyro-turbo.mjs theme <key> <value>');
      }
      const next = applyThemePatch({ [key]: value });
      console.log(JSON.stringify({ ok: true, theme: next }));
      break;
    }

    case 'batch': {
      const raw = rest.join(' ');
      if (!raw) throw new Error('Usage: node scripts/vyro-turbo.mjs batch \'{"theme":{"accent":"#3ee6c1"},"check":true}\'');
      const plan = JSON.parse(raw);
      const result = { ok: true, steps: [] };
      if (plan.theme) {
        const updated = applyThemePatch(plan.theme);
        result.steps.push({ step: 'theme', ok: true, theme: updated });
      }
      if (plan.check) {
        const t0 = Date.now();
        const lanes = await Promise.all([
          runLane('typecheck', ['run', 'typecheck']),
          runLane('lint', ['run', 'lint']),
          runLane('test', ['test']),
        ]);
        const ok = lanes.every((l) => l.ok);
        result.ok = ok;
        result.steps.push({ step: 'check', ok, wallMs: Date.now() - t0, lanes });
      }
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.ok ? 0 : 1);
    }

    default:
      console.error(`Unknown command: ${command}`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
