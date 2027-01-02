#!/usr/bin/env node
/**
 * HELIOS-G v5.0 — Universal Hyper-Efficient Linear Information-Optimal Symbol Graph
 *
 * Works on ANY programming language, ANY folder layout (flat, nested, monorepo),
 * and ANY toolchain (Node/TS/JS/Vue/Svelte, Python, Go, Rust, Java, Kotlin, C/C++,
 * C#, Swift, Dart, PHP, Ruby, Lua, Shell, SQL, etc.) with ZERO required dependencies.
 *
 * Core Math & Algorithms:
 *   - Root-to-leaf universal discovery (respects .gitignore + binary/build skip list)
 *   - Dirty-only SHA-256 Merkle incremental cache (writes only when changed)
 *   - 32-bit Split Murmur/FNV SimHash (Int32Array) + 4-band 16-bit LSH dedup (O(N))
 *   - Language-aware symbol/import/edge extractors (TypeScript AST + 12+ lang parsers)
 *   - Full-body Okapi BM25 inverted index + Hub-damped CSR Personalized PageRank
 *   - MMR entropy packer + --fmt compact wire notation + --since <root> delta cursor
 *   - Hunk-level diff-pack (git diff -U0 -> enclosing symbols + callers)
 *   - Content-addressed task cache for typecheck/lint/test/build + --on-fail error slices
 *   - Tarjan SCC cycle detector, cross-language stub & guard sentinels, IPC contract parity
 *   - Self-tuning coordinate-search optimizer (auto-generates gold eval suite on ANY repo)
 *   - Local + global learned invariant brain (~/.helios-g/knowledge.json)
 *   - Auto-detected language adapters (Node/Pytest/Go/Cargo/Gradle/.NET/RSpec/PHPUnit/CMake)
 *   - Native zero-dependency stdio MCP server (`helios mcp`)
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
// Prefer existing .vyro-helios/ in VYRO repos for continuity; use .helios/ everywhere else.
const CACHE_DIR = path.join(ROOT, fs.existsSync(path.join(ROOT, '.vyro-helios')) ? '.vyro-helios' : '.helios');
const CACHE_FILE = path.join(CACHE_DIR, 'merkle-graph-v5.json');
const TASK_CACHE_FILE = path.join(CACHE_DIR, 'task-cache.json');
const BUILD_CACHE_FILE = path.join(CACHE_DIR, 'build-cache.json');
const CURSORS_FILE = path.join(CACHE_DIR, 'cursors.json');
const LEDGER_FILE = path.join(CACHE_DIR, 'metrics.json');
const TUNED_FILE = path.join(CACHE_DIR, 'tuned-params.json');
const INVARIANTS_FILE = path.join(CACHE_DIR, 'invariants.json');
const EVAL_FILE = path.join(CACHE_DIR, 'eval.json');
const GLOBAL_DIR = path.join(os.homedir(), '.helios-g');
const GLOBAL_KNOWLEDGE_FILE = path.join(GLOBAL_DIR, 'knowledge.json');

const CONFIG_PATH = path.join(ROOT, 'helios.config.json');
const USER_CFG = readJsonSafe(CONFIG_PATH, {});

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'dist-mobile', 'dist-electron', 'build',
  'out', 'target', 'bin', 'obj', '.gradle', '.idea', '.vscode', '.vite', '.next', '.nuxt',
  '.svelte-kit', '.turbo', '.cache', '.parcel-cache', 'coverage', '__pycache__', '.pytest_cache',
  '.mypy_cache', '.ruff_cache', '.venv', 'venv', 'env', 'vendor', 'Pods', '.dart_tool',
  '.vyro-helios', '.helios', '.vyro-snap', 'tmp', 'temp',
  ...(USER_CFG.skipDirs || []),
]);

const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro',
  '.py', '.pyi', '.go', '.rs', '.zig',
  '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh',
  '.java', '.kt', '.kts', '.scala', '.groovy',
  '.cs', '.fs', '.swift', '.m', '.mm', '.dart',
  '.php', '.rb', '.lua', '.r', '.jl', '.ex', '.exs', '.clj',
  '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd',
  '.sql', '.graphql', '.gql', '.proto',
  ...(USER_CFG.extraExts || []),
]);

const DOC_CONFIG_EXTS = new Set(['.css', '.scss', '.sass', '.less', '.html', '.xml', '.yml', '.yaml', '.toml']);

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'not', 'but', 'are', 'was',
  'were', 'has', 'have', 'had', 'will', 'can', 'may', 'new', 'get', 'set', 'let', 'var',
  'const', 'function', 'return', 'true', 'false', 'null', 'none', 'nil', 'undefined', 'self',
  'import', 'export', 'type', 'interface', 'class', 'struct', 'enum', 'impl', 'trait', 'pub',
  'def', 'async', 'await', 'try', 'catch', 'except', 'finally', 'else', 'elif', 'case', 'match',
  'break', 'continue', 'switch', 'default', 'void', 'int', 'float', 'double', 'bool', 'boolean',
  'str', 'string', 'number', 'object', 'any', 'readonly', 'static', 'final', 'private', 'public',
  'protected', 'override', 'virtual', 'package', 'module', 'namespace', 'using', 'require', 'include',
]);

const DEFAULT_PARAMS = { k1: 1.5, b: 0.72, alpha: 0.24, hubExp: 0.65, mmrLambda: 0.78 };
const PARAMS = { ...DEFAULT_PARAMS, ...readJsonSafe(TUNED_FILE, {}) };

const MAX_FILE_BYTES = Number(USER_CFG.maxFileBytes || 768 * 1024);
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

// Optional TypeScript AST compiler (auto-detected locally or globally)
let tsLib = null;
try {
  const req = createRequire(import.meta.url);
  for (const cand of [path.join(ROOT, 'node_modules', 'typescript'), 'typescript']) {
    try { tsLib = req(cand); break; } catch {}
  }
} catch {}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function readJsonSafe(file, fallback) {
  try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback; }
  catch { return fallback; }
}

function writeJsonSafe(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function hasCmd(bin) {
  const probe = spawnSync(isWin ? 'where' : 'which', [bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return probe.status === 0;
}

function extToLang(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if (['.ts', '.tsx', '.mts', '.cts'].includes(ext)) return 'typescript';
  if (['.js', '.jsx', '.mjs', '.cjs'].includes(ext)) return 'javascript';
  if (['.vue', '.svelte', '.astro'].includes(ext)) return ext.slice(1);
  if (['.py', '.pyi'].includes(ext)) return 'python';
  if (ext === '.go') return 'go';
  if (ext === '.rs') return 'rust';
  if (['.c', '.h'].includes(ext)) return 'c';
  if (['.cc', '.cpp', '.cxx', '.hpp', '.hh'].includes(ext)) return 'cpp';
  if (ext === '.java') return 'java';
  if (['.kt', '.kts'].includes(ext)) return 'kotlin';
  if (ext === '.cs') return 'csharp';
  if (ext === '.swift') return 'swift';
  if (ext === '.dart') return 'dart';
  if (ext === '.php') return 'php';
  if (ext === '.rb') return 'ruby';
  if (ext === '.lua') return 'lua';
  if (['.sh', '.bash', '.zsh'].includes(ext)) return 'shell';
  if (ext === '.ps1') return 'powershell';
  if (ext === '.sql') return 'sql';
  if (ext === '.proto') return 'proto';
  if (ext === '.graphql' || ext === '.gql') return 'graphql';
  return ext.slice(1) || 'text';
}

/** Parse simple .gitignore patterns so root discovery stays fast and clean in any repo */
function loadIgnoreRules() {
  const rules = [...(USER_CFG.ignore || [])];
  const gi = path.join(ROOT, '.gitignore');
  if (fs.existsSync(gi)) {
    for (const raw of fs.readFileSync(gi, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('!')) continue;
      rules.push(line.replace(/^\//, '').replace(/\/$/, ''));
    }
  }
  const exactNames = new Set();
  const prefixes = [];
  const exts = new Set();
  for (const r of rules) {
    if (r.startsWith('*.') && !r.includes('/')) exts.add(r.slice(1).toLowerCase());
    else if (!r.includes('*') && !r.includes('/')) exactNames.add(r);
    else if (!r.includes('*')) prefixes.push(r.replace(/\\/g, '/'));
  }
  return { exactNames, prefixes, exts };
}

function collectFilesUniversal(dirRel, ignore, out = []) {
  const fullDir = dirRel ? path.join(ROOT, dirRel) : ROOT;
  if (!fs.existsSync(fullDir)) return out;
  let entries;
  try { entries = fs.readdirSync(fullDir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const name = entry.name;
    if (SKIP_DIRS.has(name) || ignore.exactNames.has(name)) continue;
    const rel = dirRel ? `${dirRel}/${name}` : name;
    if (ignore.prefixes.some((p) => rel === p || rel.startsWith(`${p}/`))) continue;
    if (entry.isDirectory()) {
      collectFilesUniversal(rel, ignore, out);
    } else if (entry.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (ignore.exts.has(ext)) continue;
      if (name.endsWith('.min.js') || name.endsWith('.min.css') || name.endsWith('.map')) continue;
      if (!CODE_EXTS.has(ext) && !(USER_CFG.includeStyles && DOC_CONFIG_EXTS.has(ext))) continue;
      try {
        const st = fs.statSync(path.join(ROOT, rel));
        if (st.size <= MAX_FILE_BYTES) out.push(rel);
      } catch {}
    }
  }
  return out;
}

/** Auto-detect project languages, package manager, test/lint/typecheck/build adapters */
function detectAdapters(files = []) {
  const exists = (f) => fs.existsSync(path.join(ROOT, f));
  const pkg = readJsonSafe(path.join(ROOT, 'package.json'), null);
  const scripts = pkg?.scripts || {};
  const langSet = new Set(files.map((f) => extToLang(f)));

  let pm = npmCmd;
  if (exists('bun.lockb') || exists('bun.lock')) pm = 'bun';
  else if (exists('pnpm-lock.yaml')) pm = isWin ? 'pnpm.cmd' : 'pnpm';
  else if (exists('yarn.lock')) pm = isWin ? 'yarn.cmd' : 'yarn';
  const runScript = (name) => (pm === 'bun' ? `bun run ${name}` : `${pm} run ${name}`);

  const checks = [];
  const builds = [];
  const kinds = [];

  if (pkg) {
    kinds.push('node');
    if (scripts.typecheck) checks.push({ label: 'typecheck', cmd: runScript('typecheck'), exts: ['.ts', '.tsx', '.vue', '.svelte'], extras: ['tsconfig.json', 'tsconfig.main.json', 'tsconfig.renderer.json', 'tsconfig.test.json', 'package.json'] });
    if (scripts.lint) checks.push({ label: 'lint', cmd: runScript('lint'), exts: ['.ts', '.tsx', '.js', '.jsx', '.vue', '.svelte'], extras: ['eslint.config.js', '.eslintrc.json', 'package.json'] });
    if (scripts.test) checks.push({ label: 'test', cmd: runScript('test'), exts: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'], extras: ['package.json', 'vitest.config.ts'] });
    if (exists('vite.config.ts') || exists('vite.config.js')) kinds.push('vite');
    if (exists('electron/main.ts') || exists('electron/main.js') || pkg.devDependencies?.electron) kinds.push('electron');
    if (exists('capacitor.config.ts') || exists('capacitor.config.json')) kinds.push('capacitor');
  }
  if (exists('pyproject.toml') || exists('requirements.txt') || exists('setup.py') || langSet.has('python')) {
    kinds.push('python');
    if (hasCmd('ruff')) checks.push({ label: 'ruff', cmd: 'ruff check .', exts: ['.py', '.pyi'], extras: ['pyproject.toml'] });
    if (hasCmd('mypy')) checks.push({ label: 'mypy', cmd: 'mypy .', exts: ['.py', '.pyi'], extras: ['pyproject.toml'] });
    if (hasCmd('pytest') && files.some((f) => /(^|\/)(test_.*\.py|.*_test\.py)$/.test(f))) {
      checks.push({ label: 'pytest', cmd: 'pytest -q', exts: ['.py', '.pyi'], extras: ['pyproject.toml', 'pytest.ini'] });
    }
  }
  if (exists('go.mod') || langSet.has('go')) {
    kinds.push('go');
    if (hasCmd('go')) {
      checks.push({ label: 'go-vet', cmd: 'go vet ./...', exts: ['.go'], extras: ['go.mod'] });
      checks.push({ label: 'go-test', cmd: 'go test ./...', exts: ['.go'], extras: ['go.mod'] });
      builds.push({ label: 'go-build', cmd: 'go build ./...', exts: ['.go'], extras: ['go.mod', 'go.sum'] });
    }
  }
  if (exists('Cargo.toml') || langSet.has('rust')) {
    kinds.push('rust');
    if (hasCmd('cargo')) {
      checks.push({ label: 'cargo-check', cmd: 'cargo check', exts: ['.rs'], extras: ['Cargo.toml', 'Cargo.lock'] });
      checks.push({ label: 'cargo-test', cmd: 'cargo test', exts: ['.rs'], extras: ['Cargo.toml', 'Cargo.lock'] });
      builds.push({ label: 'cargo-build', cmd: 'cargo build', exts: ['.rs'], extras: ['Cargo.toml', 'Cargo.lock'] });
    }
  }
  if (exists('build.gradle') || exists('build.gradle.kts') || exists('android/build.gradle') || exists('pom.xml')) {
    kinds.push(exists('android/build.gradle') ? 'android' : 'jvm');
  }
  if (files.some((f) => f.endsWith('.csproj') || f.endsWith('.sln')) || langSet.has('csharp')) {
    kinds.push('dotnet');
    if (hasCmd('dotnet')) {
      checks.push({ label: 'dotnet-test', cmd: 'dotnet test --no-restore', exts: ['.cs'], extras: [] });
      builds.push({ label: 'dotnet-build', cmd: 'dotnet build --no-restore', exts: ['.cs'], extras: [] });
    }
  }
  if (exists('Gemfile')) kinds.push('ruby');
  if (exists('composer.json')) kinds.push('php');
  if (exists('CMakeLists.txt') || exists('Makefile')) kinds.push('c-cpp');

  // Allow custom overrides from helios.config.json
  if (Array.isArray(USER_CFG.checks)) checks.splice(0, checks.length, ...USER_CFG.checks);
  if (Array.isArray(USER_CFG.builds)) builds.splice(0, builds.length, ...USER_CFG.builds);

  return {
    kinds: kinds.length ? [...new Set(kinds)] : [...langSet].slice(0, 6),
    languages: [...langSet].sort(),
    packageManager: pkg ? pm : null,
    checks,
    builds,
    hasVyroLayout: exists('tsconfig.main.json') && exists('capacitor.config.ts') && exists('electron/main.ts'),
  };
}

/** Fast 32-bit split Murmur/FNV hash pair (zero BigInt overhead) */
function hashPair32(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 ^= c; h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i; h2 = Math.imul(h2, 0x85ebca6b);
  }
  h1 ^= h1 >>> 16; h1 = Math.imul(h1, 0x7feb352d); h1 ^= h1 >>> 15;
  h2 ^= h2 >>> 13; h2 = Math.imul(h2, 0xc2b2ae35); h2 ^= h2 >>> 16;
  return [h1 >>> 0, h2 >>> 0];
}

function computeSimHash32(tokens) {
  if (tokens.length === 0) return [0, 0];
  const weights = new Int32Array(64);
  const limit = Math.min(tokens.length, 4000);
  for (let i = 0; i < limit; i += 1) {
    const shingle = i + 1 < limit ? `${tokens[i]}:${tokens[i + 1]}` : tokens[i];
    const [lo, hi] = hashPair32(shingle);
    for (let b = 0; b < 32; b += 1) {
      weights[b] += ((lo >>> b) & 1) ? 1 : -1;
      weights[b + 32] += ((hi >>> b) & 1) ? 1 : -1;
    }
  }
  let loOut = 0;
  let hiOut = 0;
  for (let b = 0; b < 32; b += 1) {
    if (weights[b] > 0) loOut |= (1 << b);
    if (weights[b + 32] > 0) hiOut |= (1 << b);
  }
  return [loOut >>> 0, hiOut >>> 0];
}

function popcount32(x) {
  let v = x >>> 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function hamming64(a, b) {
  return popcount32((a[0] ^ b[0]) >>> 0) + popcount32((a[1] ^ b[1]) >>> 0);
}

/** O(N) 4-band 16-bit LSH near-duplicate detector */
function findNearDuplicatesLSH(index, maxHamming = 12) {
  const bands = [new Map(), new Map(), new Map(), new Map()];
  const candidateSet = new Set();
  for (const f of index.files) {
    const sh = index.nodes[f].simhash32 || [0, 0];
    const keys = [sh[0] & 0xffff, (sh[0] >>> 16) & 0xffff, sh[1] & 0xffff, (sh[1] >>> 16) & 0xffff];
    for (let bi = 0; bi < 4; bi += 1) {
      const bucket = bands[bi].get(keys[bi]);
      if (bucket) {
        for (const other of bucket) candidateSet.add(f < other ? `${f}\0${other}` : `${other}\0${f}`);
        bucket.push(f);
      } else {
        bands[bi].set(keys[bi], [f]);
      }
    }
  }
  const pairs = [];
  for (const key of candidateSet) {
    const [a, b] = key.split('\0');
    const d = hamming64(index.nodes[a].simhash32 || [0, 0], index.nodes[b].simhash32 || [0, 0]);
    if (d <= maxHamming) pairs.push({ a, b, hamming: d, similarity: `${(((64 - d) / 64) * 100).toFixed(1)}%` });
  }
  pairs.sort((x, y) => x.hamming - y.hamming);
  return pairs;
}

function tokenizeBody(text) {
  const raw = text.match(/[A-Za-z_][A-Za-z0-9_]{1,}/g) || [];
  const out = [];
  for (const tok of raw) {
    const lower = tok.toLowerCase();
    if (lower.length >= 2 && !STOP_WORDS.has(lower)) out.push(lower);
    const parts = tok.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/);
    if (parts.length > 1) {
      for (const p of parts) {
        const pl = p.toLowerCase();
        if (pl.length >= 3 && pl !== lower && !STOP_WORDS.has(pl)) out.push(pl);
      }
    }
  }
  return out;
}

function buildTopTf(tokens, limit = 600) {
  const freq = new Map();
  for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
  const n = tokens.length;
  let H = 0;
  if (n > 0) {
    for (const c of freq.values()) { const p = c / n; H -= p * Math.log2(p); }
  }
  const entropy = Number(Math.min(1, H / Math.max(1, Math.log2(freq.size + 1))).toFixed(3));
  const tf = Object.create(null);
  for (const [k, v] of [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)) tf[k] = v;
  return { tf, allIdents: [...freq.keys()].slice(0, 600), entropy, docLen: n };
}

/** TypeScript/JavaScript (+ Vue/Svelte/Astro <script> blocks) AST extractor */
function extractTsAstInfo(relPath, content, lang) {
  if (!tsLib) return null;
  let code = content;
  if (['vue', 'svelte', 'astro'].includes(lang)) {
    const m = content.match(/<script[^>]*>([\s\S]*?)<\/script>/i) || content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return null;
    code = m[1];
  } else if (lang !== 'typescript' && lang !== 'javascript') {
    return null;
  }
  const isTsx = relPath.endsWith('.tsx') || relPath.endsWith('.jsx');
  const sf = tsLib.createSourceFile(relPath, code, tsLib.ScriptTarget.Latest, true, isTsx ? tsLib.ScriptKind.TSX : tsLib.ScriptKind.TS);
  const symbols = [];
  const rawImports = [];
  const ipcProvides = [];
  const ipcCalls = [];
  const guardHits = [];
  const getLine = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const isExp = (n) => Boolean(n.modifiers && n.modifiers.some((m) => m.kind === tsLib.SyntaxKind.ExportKeyword));
  const pushSym = (name, kind, n, exported, isType = false) => {
    if (name) symbols.push({ name, kind, line: getLine(n.getStart(sf)), endLine: getLine(n.getEnd()), exported: Boolean(exported), isType });
  };

  const visit = (node, depth = 0) => {
    if (tsLib.isImportDeclaration(node) && tsLib.isStringLiteral(node.moduleSpecifier)) rawImports.push(node.moduleSpecifier.text);
    else if (tsLib.isExportDeclaration(node) && node.moduleSpecifier && tsLib.isStringLiteral(node.moduleSpecifier)) rawImports.push(node.moduleSpecifier.text);
    else if (tsLib.isFunctionDeclaration(node) && node.name && depth <= 2) pushSym(node.name.text, 'fn', node, isExp(node));
    else if (tsLib.isClassDeclaration(node) && node.name && depth <= 2) pushSym(node.name.text, 'class', node, isExp(node));
    else if (tsLib.isInterfaceDeclaration(node) && depth <= 2) pushSym(node.name.text, 'iface', node, isExp(node), true);
    else if (tsLib.isTypeAliasDeclaration(node) && depth <= 2) pushSym(node.name.text, 'type', node, isExp(node), true);
    else if (tsLib.isEnumDeclaration(node) && depth <= 2) pushSym(node.name.text, 'enum', node, isExp(node));
    else if (tsLib.isVariableStatement(node) && depth <= 1) {
      const exp = isExp(node);
      for (const decl of node.declarationList.declarations) {
        if (tsLib.isIdentifier(decl.name)) {
          const isFn = decl.initializer && (tsLib.isArrowFunction(decl.initializer) || tsLib.isFunctionExpression(decl.initializer));
          if (exp || isFn) pushSym(decl.name.text, isFn ? 'fn' : 'const', node, exp);
        }
      }
    } else if (tsLib.isCallExpression(node)) {
      const exprText = node.expression.getText(sf);
      if (exprText === 'require' && node.arguments.length >= 1 && tsLib.isStringLiteral(node.arguments[0])) rawImports.push(node.arguments[0].text);
      if ((exprText === 'ipcMain.handle' || exprText === 'ipcMain.on' || exprText === 'handle') &&
          node.arguments.length >= 1 && tsLib.isStringLiteral(node.arguments[0])) {
        if (node.arguments[0].text.startsWith('vyro:') || exprText.startsWith('ipcMain.')) ipcProvides.push({ ch: node.arguments[0].text, line: getLine(node.getStart(sf)) });
      }
      if ((exprText === 'ipcRenderer.invoke' || exprText === 'ipcRenderer.sendSync' || exprText === 'ipcRenderer.send') &&
          node.arguments.length >= 1 && tsLib.isStringLiteral(node.arguments[0])) {
        ipcCalls.push({ ch: node.arguments[0].text, sync: exprText === 'ipcRenderer.sendSync', line: getLine(node.getStart(sf)) });
      }
      if (exprText.endsWith('executeJavaScript') && !node.parent?.getText(sf).includes('.catch') && !isTestFile(relPath) && !relPath.startsWith('scripts/')) {
        let inTry = false;
        let cur = node.parent;
        while (cur) { if (tsLib.isTryStatement(cur)) { inTry = true; break; } cur = cur.parent; }
        if (!inTry) guardHits.push({ kind: 'unhandled-execjs', line: getLine(node.getStart(sf)), msg: `${exprText} without try/catch or .catch()` });
      }
    } else if (tsLib.isNoSubstitutionTemplateLiteral(node) || tsLib.isTemplateExpression(node)) {
      const rawTxt = node.getText(sf);
      if (/\/[^/\n]*?(?<!\\)\\[dwsDWS][^/\n]*?\//.test(rawTxt) && /test\(|match\(|replace\(|new RegExp/.test(rawTxt)) {
        guardHits.push({ kind: 'template-regex-escape', line: getLine(node.getStart(sf)), msg: 'Single-escaped \\d/\\w/\\s inside template literal (use \\\\d)' });
      }
    }
    tsLib.forEachChild(node, (child) => visit(child, depth + 1));
  };
  visit(sf, 0);
  return { symbols, rawImports, ipcProvides, ipcCalls, guardHits };
}

/** Universal multi-language extractor (Python, Go, Rust, C/C++, Java, Kotlin, C#, Swift, Dart, PHP, Ruby, Lua, SQL, Shell) */
function extractUniversalLangInfo(relPath, lines, lang) {
  const symbols = [];
  const rawImports = [];
  const guardHits = [];
  let inGoImport = false;

  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const t = l.trim();
    if (!t || t.startsWith('//') || t.startsWith('#!') || t.startsWith('/*')) continue;
    const ln = i + 1;

    if (lang === 'python') {
      const s = l.match(/^(?:async\s+)?(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (s) symbols.push({ name: s[2], kind: s[1] === 'def' ? 'fn' : 'class', line: ln, endLine: ln, exported: !s[2].startsWith('_'), isType: false });
      const fi = t.match(/^from\s+([.\w]+)\s+import\b/); if (fi) rawImports.push(fi[1]);
      const im = t.match(/^import\s+([\w.,\s]+)/); if (im) for (const part of im[1].split(',')) rawImports.push(part.trim().split(/\s+as\s+/)[0]);
      if (/^except\s*:\s*pass\b/.test(t)) guardHits.push({ kind: 'py-bare-except-pass', line: ln, msg: 'Bare except: pass silently swallows errors' });
      if (/\beval\s*\(/.test(t) && !isTestFile(relPath)) guardHits.push({ kind: 'py-eval', line: ln, msg: 'Avoid eval() on untrusted input' });
    } else if (lang === 'go') {
      const fn = t.match(/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (fn) symbols.push({ name: fn[1], kind: 'fn', line: ln, endLine: ln, exported: /^[A-Z]/.test(fn[1]), isType: false });
      const ty = t.match(/^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/);
      if (ty) symbols.push({ name: ty[1], kind: ty[2] === 'interface' ? 'iface' : 'struct', line: ln, endLine: ln, exported: /^[A-Z]/.test(ty[1]), isType: ty[2] === 'interface' });
      if (/^import\s*\($/.test(t)) { inGoImport = true; continue; }
      if (inGoImport && t === ')') { inGoImport = false; continue; }
      if (inGoImport || /^import\s+"/.test(t)) {
        const q = t.match(/"([^"]+)"/); if (q) rawImports.push(q[1]);
      }
      if (/panic\(\s*"(?:todo|TODO|not implemented)"/.test(t)) guardHits.push({ kind: 'go-todo-panic', line: ln, msg: 'Unimplemented panic stub' });
    } else if (lang === 'rust') {
      const rs = t.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(fn|struct|enum|trait|mod)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (rs) {
        symbols.push({ name: rs[2], kind: rs[1], line: ln, endLine: ln, exported: /^pub\b/.test(t), isType: rs[1] === 'trait' });
        if (rs[1] === 'mod' && t.endsWith(';')) rawImports.push(`./${rs[2]}.rs`);
      }
      const us = t.match(/^use\s+(?:crate|super|self)::([A-Za-z0-9_:]+)/);
      if (us) rawImports.push(us[1].split('::')[0]);
      if (/\b(?:todo|unimplemented)!\s*\(/.test(t)) guardHits.push({ kind: 'rust-todo-macro', line: ln, msg: 'todo!()/unimplemented!() macro found' });
    } else if (lang === 'c' || lang === 'cpp') {
      const inc = t.match(/^#include\s+"([^"]+)"/);
      if (inc) rawImports.push(inc[1]);
      const cls = t.match(/^(?:class|struct)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (cls) symbols.push({ name: cls[1], kind: 'struct', line: ln, endLine: ln, exported: true, isType: false });
      const fn = t.match(/^(?:static\s+|inline\s+|virtual\s+|extern\s+)*[A-Za-z0-9_:<>&*]+\s+([A-Za-z_][A-Za-z0-9_:]*)\s*\([^;]*\)\s*(?:\{|const\s*\{)?$/);
      if (fn && !['if', 'for', 'while', 'switch', 'return'].includes(fn[1])) symbols.push({ name: fn[1].split('::').pop(), kind: 'fn', line: ln, endLine: ln, exported: !/^static\b/.test(t), isType: false });
    } else if (['java', 'kotlin', 'csharp', 'swift', 'dart', 'php'].includes(lang)) {
      const cl = t.match(/^(?:public\s+|private\s+|protected\s+|internal\s+|open\s+|abstract\s+|final\s+|sealed\s+|data\s+)*(class|interface|object|enum|struct|protocol|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (cl) symbols.push({ name: cl[2], kind: cl[1] === 'interface' || cl[1] === 'protocol' ? 'iface' : 'class', line: ln, endLine: ln, exported: !/^(?:private|protected)\b/.test(t), isType: cl[1] === 'interface' || cl[1] === 'protocol' });
      const fn = t.match(/^(?:public\s+|private\s+|protected\s+|static\s+|async\s+|override\s+|suspend\s+)*(?:fun|func|function)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (fn) symbols.push({ name: fn[1], kind: 'fn', line: ln, endLine: ln, exported: !/^private\b/.test(t), isType: false });
      const im = t.match(/^(?:import|using|package)\s+['"]?([A-Za-z0-9_./:-]+)/);
      if (im) rawImports.push(im[1]);
      if (lang === 'php') {
        const rq = t.match(/require(?:_once)?\s*\(?\s*['"]([^'"]+)['"]/);
        if (rq) rawImports.push(rq[1]);
      }
      if (/NotImplementedException|UnimplementedError|fatalError\s*\(\s*"todo/i.test(t)) guardHits.push({ kind: 'unimplemented-stub', line: ln, msg: 'Unimplemented exception/fatalError stub' });
    } else if (lang === 'ruby' || lang === 'lua' || lang === 'shell' || lang === 'powershell' || lang === 'sql') {
      const m =
        t.match(/^(?:def|class|module|function)\s+([A-Za-z_][A-Za-z0-9_.:-]*)/i) ||
        t.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|FUNCTION|PROCEDURE)\s+([A-Za-z0-9_."]+)/i);
      if (m) symbols.push({ name: m[1].replace(/"/g, ''), kind: 'fn', line: ln, endLine: ln, exported: true, isType: false });
      const rq = t.match(/^(?:require(?:_relative)?|source|\.)\s+['"]?([^'";\s]+)/);
      if (rq) rawImports.push(rq[1]);
    } else {
      const ex = t.match(/^(?:export\s+)?(?:async\s+)?(?:function|class|const|interface|type)\s+([A-Za-z0-9_]+)/);
      if (ex) symbols.push({ name: ex[1], kind: 'fn', line: ln, endLine: ln, exported: true, isType: false });
      const im = t.match(/from\s+['"]([^'"]+)['"]/);
      if (im) rawImports.push(im[1]);
    }
  }
  return { symbols, rawImports, ipcProvides: [], ipcCalls: [], guardHits };
}

function scanStaticStubs(relPath, lines, lang) {
  if (isTestFile(relPath) || relPath.startsWith('scripts/')) return [];
  const patterns = [
    { id: 'fake-ok-stub', re: /async\s*\([^)]*\)\s*=>\s*\(\{\s*ok:\s*true\b/ },
    ...(lang === 'typescript' ? [{ id: 'explicit-any', re: /:\s*any\b|\bas\s+any\b/ }] : []),
    { id: 'todo-fixme', re: /\b(?:TODO|FIXME|HACK|PLACEHOLDER)\b/ },
    { id: 'not-implemented', re: /\b(?:NotImplementedError|NotImplementedException|UnimplementedError|todo!\(|unimplemented!\()/ },
  ];
  const hits = [];
  for (let i = 0; i < lines.length; i += 1) {
    for (const p of patterns) {
      if (p.re.test(lines[i])) hits.push({ kind: p.id, file: relPath, line: i + 1, snippet: lines[i].trim().slice(0, 100) });
    }
  }
  return hits;
}

function isTestFile(relPath) {
  return /(^|\/)(tests?|__tests__|spec|specs)\//i.test(relPath) ||
    /(\.(?:test|spec)\.[a-z]+$|_test\.(?:py|go|rs|rb)$|(?:^|\/)test_[^/]+\.py$|(?:Test|Tests)\.(?:java|kt|cs|swift)$)/i.test(relPath);
}

/** Universal import resolver: handles relative paths, Python dotted modules, C/C++ headers, Go/Rust/Java names */
function resolveImportUniversal(fromFile, spec, fileSet, basenameMap) {
  if (!spec) return null;
  if (spec.startsWith('.') || spec.startsWith('/')) {
    const dir = path.posix.dirname(fromFile);
    const cleaned = spec.replace(/^\.\//, '');
    const base = spec.startsWith('/') ? path.posix.normalize(spec.slice(1)) : path.posix.normalize(path.posix.join(dir, spec));
    const cands = [
      base, cleaned,
      ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.rs', '.go', '.h', '.hpp', '.c', '.cpp', '.rb', '.php', '.lua'].map((e) => `${base}${e}`),
      `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`, `${base}/__init__.py`, `${base}/mod.rs`,
    ];
    for (const c of cands) if (fileSet.has(c)) return c;
  }
  // Python dotted / Go tail / Rust mod / Java class tail / C++ local header
  const tail = spec.replace(/::/g, '/').replace(/\./g, '/').split('/').filter(Boolean).pop();
  if (tail && tail.length >= 2) {
    const matches = basenameMap.get(tail.toLowerCase());
    if (matches && matches.length === 1 && matches[0] !== fromFile) return matches[0];
    if (matches) {
      const sameDir = matches.find((m) => path.posix.dirname(m) === path.posix.dirname(fromFile) && m !== fromFile);
      if (sameDir) return sameDir;
    }
  }
  return null;
}

function parseFileNode(relPath, content, fileHash, mtimeMs, size) {
  const lang = extToLang(relPath);
  const lines = content.split(/\r?\n/);
  const ast = extractTsAstInfo(relPath, content, lang) || extractUniversalLangInfo(relPath, lines, lang);
  const tokens = tokenizeBody(content);
  const { tf, allIdents, entropy, docLen } = buildTopTf(tokens);
  const simhash32 = computeSimHash32(tokens);
  const stubs = scanStaticStubs(relPath, lines, lang);
  return {
    file: relPath,
    lang,
    hash: fileHash,
    mtimeMs,
    size,
    lines: lines.length,
    rawTokens: Math.ceil(size / 4),
    docLen,
    entropy,
    simhash32,
    tf,
    allIdents,
    symbols: ast.symbols.slice(0, 80),
    rawImports: [...new Set(ast.rawImports)],
    ipcProvides: ast.ipcProvides,
    ipcCalls: ast.ipcCalls,
    stubs,
    guardHits: ast.guardHits.map((g) => ({ ...g, file: relPath })),
  };
}

function buildOrUpdateIndex({ forceWrite = false } = {}) {
  const t0 = performance.now();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const prev = readJsonSafe(CACHE_FILE, { nodes: {} });
  const prevNodes = prev.nodes || {};
  const ignore = loadIgnoreRules();
  const scanRoots = Array.isArray(USER_CFG.scanDirs) && USER_CFG.scanDirs.length ? USER_CFG.scanDirs : [''];
  const files = [...new Set(scanRoots.flatMap((d) => collectFilesUniversal(d, ignore)))].sort();
  const fileSet = new Set(files);

  const nodes = {};
  let hits = 0;
  let misses = 0;
  let deleted = 0;
  for (const oldF of Object.keys(prevNodes)) if (!fileSet.has(oldF)) deleted += 1;

  for (const rel of files) {
    const full = path.join(ROOT, rel);
    const stat = fs.statSync(full);
    const cached = prevNodes[rel];
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size && cached.simhash32) {
      nodes[rel] = cached; hits += 1; continue;
    }
    const content = fs.readFileSync(full, 'utf8');
    const hash = sha256(content);
    if (cached && cached.hash === hash && cached.simhash32) {
      nodes[rel] = { ...cached, mtimeMs: stat.mtimeMs }; hits += 1; continue;
    }
    nodes[rel] = parseFileNode(rel, content, hash, stat.mtimeMs, stat.size);
    misses += 1;
  }

  const dirty = forceWrite || misses > 0 || deleted > 0 || !prev.merkleRoot;
  let edges = prev.edges || {};
  let reverseEdges = prev.reverseEdges || {};
  let merkleRoot = prev.merkleRoot || '';

  if (dirty) {
    edges = {};
    reverseEdges = {};
    const basenameMap = new Map();
    const ipcProviders = new Map();
    for (const rel of files) {
      edges[rel] = [];
      reverseEdges[rel] = [];
      const base = path.posix.basename(rel, path.posix.extname(rel)).toLowerCase();
      if (!basenameMap.has(base)) basenameMap.set(base, []);
      basenameMap.get(base).push(rel);
      for (const p of nodes[rel].ipcProvides || []) ipcProviders.set(p.ch, rel);
    }
    for (const rel of files) {
      for (const spec of nodes[rel].rawImports || []) {
        const target = resolveImportUniversal(rel, spec, fileSet, basenameMap);
        if (target && target !== rel && !edges[rel].includes(target)) {
          edges[rel].push(target);
          reverseEdges[target].push(rel);
        }
      }
      for (const c of nodes[rel].ipcCalls || []) {
        const prov = ipcProviders.get(c.ch);
        if (prov && prov !== rel && !edges[rel].includes(prov)) {
          edges[rel].push(prov);
          reverseEdges[prov].push(rel);
        }
      }
    }
    merkleRoot = sha256(files.map((f) => `${f}:${nodes[f].hash}`).join('\n')).slice(0, 16);
    fs.writeFileSync(CACHE_FILE, JSON.stringify({ version: 5, merkleRoot, updatedAt: Date.now(), files, nodes, edges, reverseEdges }), 'utf8');
  }

  const langCounts = {};
  for (const f of files) langCounts[nodes[f].lang] = (langCounts[nodes[f].lang] || 0) + 1;
  const adapters = detectAdapters(files);
  return {
    index: { merkleRoot, files, nodes, edges, reverseEdges, adapters },
    stats: {
      merkleRoot,
      projectKinds: adapters.kinds,
      languages: langCounts,
      astEngine: tsLib ? 'typescript-ast+universal' : 'universal-polyglot',
      files: files.length,
      cacheHits: hits,
      reparsed: misses,
      deleted,
      dirty,
      edgeCount: Object.values(edges).reduce((s, a) => s + a.length, 0),
      latencyMs: Number((performance.now() - t0).toFixed(2)),
    },
  };
}

function scoreBm25(index, query, k1 = PARAMS.k1, b = PARAMS.b) {
  const qTerms = tokenizeBody(query);
  if (qTerms.length === 0) return new Map();
  const N = index.files.length;
  const avgLen = index.files.reduce((s, f) => s + (index.nodes[f].docLen || 1), 0) / Math.max(1, N);
  const df = new Map();
  for (const t of new Set(qTerms)) {
    let c = 0;
    for (const f of index.files) {
      const node = index.nodes[f];
      if (node.tf?.[t] || f.toLowerCase().includes(t) || node.symbols?.some((s) => s.name.toLowerCase().includes(t))) c += 1;
    }
    df.set(t, c);
  }
  const scores = new Map();
  for (const f of index.files) {
    const node = index.nodes[f];
    const dl = node.docLen || 1;
    const fLower = f.toLowerCase();
    const symStr = (node.symbols || []).map((s) => s.name.toLowerCase()).join(' ');
    let s = 0;
    for (const t of qTerms) {
      const docFreq = df.get(t) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      let tf = node.tf?.[t] || 0;
      if (fLower.includes(t)) tf += 6;
      if (symStr.includes(t)) tf += 5;
      if (tf > 0) s += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgLen))));
    }
    if (isTestFile(f)) s *= 0.65;
    if (s > 0) scores.set(f, s);
  }
  return scores;
}

function hybridRank(index, query, opts = {}) {
  const k1 = opts.k1 ?? PARAMS.k1;
  const b = opts.b ?? PARAMS.b;
  const alpha = opts.alpha ?? PARAMS.alpha;
  const hubExp = opts.hubExp ?? PARAMS.hubExp;
  const files = index.files;
  const n = files.length;
  if (n === 0) return { seeds: [], ranked: [] };

  const bm25 = scoreBm25(index, query, k1, b);
  const sortedBm = [...bm25.entries()].sort((a, c) => c[1] - a[1]);
  const seeds = opts.seedFiles || sortedBm.slice(0, 6).map(([f]) => f);

  const idxMap = new Map(files.map((f, i) => [f, i]));
  const seedVec = new Float64Array(n);
  if (seeds.length === 0) {
    seedVec.fill(1 / n);
  } else {
    let sum = 0;
    for (const f of seeds) {
      if (!idxMap.has(f)) continue;
      const w = bm25.get(f) || 1;
      seedVec[idxMap.get(f)] = w;
      sum += w;
    }
    if (sum > 0) for (let i = 0; i < n; i += 1) seedVec[i] /= sum;
    else seedVec.fill(1 / n);
  }

  const deg = new Float64Array(n);
  const adj = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const f = files[i];
    const nbrs = [...new Set([...(index.edges[f] || []), ...(index.reverseEdges[f] || [])])];
    adj[i] = nbrs.map((nb) => idxMap.get(nb)).filter((v) => v !== undefined);
    deg[i] = adj[i].length;
  }

  let r = Float64Array.from(seedVec);
  const next = new Float64Array(n);
  for (let iter = 0; iter < 18; iter += 1) {
    next.fill(0);
    let dangling = 0;
    for (let i = 0; i < n; i += 1) {
      const nbrs = adj[i];
      if (nbrs.length === 0) { dangling += r[i]; continue; }
      let wSum = 0;
      for (const j of nbrs) wSum += 1 / Math.pow(2 + deg[j], hubExp);
      for (const j of nbrs) next[j] += r[i] * ((1 / Math.pow(2 + deg[j], hubExp)) / wSum);
    }
    let diff = 0;
    for (let i = 0; i < n; i += 1) {
      const val = alpha * seedVec[i] + (1 - alpha) * (next[i] + dangling * seedVec[i]);
      diff += Math.abs(val - r[i]);
      r[i] = val;
    }
    if (diff < 1e-5) break;
  }

  const maxBm = sortedBm.length ? sortedBm[0][1] : 1;
  const ranked = files
    .map((f, i) => {
      const bmNorm = (bm25.get(f) || 0) / Math.max(1e-6, maxBm);
      const fused = 0.58 * r[i] + 0.42 * bmNorm * 0.22;
      return { file: f, score: Number(fused.toFixed(5)), ppr: Number(r[i].toFixed(5)), bm25: Number((bm25.get(f) || 0).toFixed(3)) };
    })
    .sort((a, c) => c.score - a.score);
  return { seeds, ranked };
}

function packMmr(index, ranked, budgetTokens, opts = {}) {
  const lambda = opts.mmrLambda ?? PARAMS.mmrLambda;
  const compact = Boolean(opts.compact);
  const sinceSet = opts.sinceSet || null;
  const pool = ranked.slice(0, 50).filter((item) => !sinceSet || sinceSet.has(item.file));
  const selected = [];
  let usedTokens = 0;
  let rawTokensSaved = 0;

  while (pool.length > 0) {
    let bestIdx = -1;
    let bestObj = -1;
    for (let i = 0; i < pool.length; i += 1) {
      const item = pool[i];
      const node = index.nodes[item.file];
      let maxSim = 0;
      for (const s of selected) maxSim = Math.max(maxSim, 1 - hamming64(node.simhash32 || [0, 0], index.nodes[s.file].simhash32 || [0, 0]) / 64);
      const syms = (node.symbols || []).slice(0, 10).map((sy) => `${sy.name}:${sy.line}`).join(',');
      const line = compact
        ? `${item.file}(${node.lines}L|${node.lang})|${syms}|s=${item.score}`
        : `${item.file} (${node.lines}L, ${node.lang}) [${(node.symbols || []).slice(0, 10).map((sy) => `${sy.exported ? '' : '~'}${sy.name}:${sy.line}`).join(', ')}]`;
      const cost = Math.ceil(line.length / 4);
      if (usedTokens + cost > budgetTokens) continue;
      const obj = ((lambda * item.score - (1 - lambda) * maxSim * 0.08) * (0.65 + 0.35 * (node.entropy || 0.5))) / Math.max(1, cost);
      if (obj > bestObj) { bestObj = obj; bestIdx = i; item._line = line; item._cost = cost; }
    }
    if (bestIdx === -1) break;
    const [picked] = pool.splice(bestIdx, 1);
    const node = index.nodes[picked.file];
    selected.push({ file: picked.file, lang: node.lang, score: picked.score, tokens: picked._cost, rawTokens: node.rawTokens, entropy: node.entropy, summary: picked._line });
    usedTokens += picked._cost;
    rawTokensSaved += node.rawTokens;
  }

  return {
    budgetTokens, usedTokens, rawEquivalentTokens: rawTokensSaved,
    compressionRatio: `${(rawTokensSaved / Math.max(1, usedTokens)).toFixed(1)}x`,
    savedPct: `${((1 - usedTokens / Math.max(1, rawTokensSaved)) * 100).toFixed(1)}%`,
    packed: selected,
  };
}

function transitiveImpact(index, targetFile) {
  const norm = targetFile.replace(/\\/g, '/');
  const visited = new Set([norm]);
  const queue = [norm];
  const affected = [];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const caller of index.reverseEdges[cur] || []) {
      if (!visited.has(caller)) { visited.add(caller); affected.push(caller); queue.push(caller); }
    }
  }
  return {
    target: norm,
    directCallers: index.reverseEdges[norm] || [],
    transitiveAffected: affected,
    impactedTests: affected.filter((f) => isTestFile(f)),
  };
}

function findDependencyCycles(index) {
  let idx = 0;
  const indices = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const cycles = [];
  const dfs = (v) => {
    indices.set(v, idx); low.set(v, idx); idx += 1; stack.push(v); onStack.add(v);
    for (const w of index.edges[v] || []) {
      if (!indices.has(w)) { dfs(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v), indices.get(w)));
    }
    if (low.get(v) === indices.get(v)) {
      const comp = []; let w;
      do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1) cycles.push(comp);
    }
  };
  for (const f of index.files) if (!indices.has(f)) dfs(f);
  return cycles;
}

function loadAllInvariants() {
  return [...readJsonSafe(INVARIANTS_FILE, []), ...(readJsonSafe(GLOBAL_KNOWLEDGE_FILE, { invariants: [] }).invariants || [])];
}

function runGuardAudit(index) {
  const findings = [];
  const ipcProviders = new Set();
  for (const f of index.files) {
    for (const p of index.nodes[f].ipcProvides || []) ipcProviders.add(p.ch);
    for (const g of index.nodes[f].guardHits || []) findings.push(g);
  }
  for (const f of index.files) {
    for (const c of index.nodes[f].ipcCalls || []) {
      if (!ipcProviders.has(c.ch)) {
        findings.push({ kind: c.sync ? 'ipc-deadlock-sendSync' : 'ipc-missing-handler', file: f, line: c.line, msg: `IPC "${c.ch}" missing matching handler` });
      }
    }
  }
  for (const rule of loadAllInvariants()) {
    if (!rule.pattern) continue;
    let re; try { re = new RegExp(rule.pattern, rule.flags || ''); } catch { continue; }
    for (const f of index.files) {
      if (rule.scope && !f.includes(rule.scope)) continue;
      if (rule.lang && index.nodes[f].lang !== rule.lang) continue;
      const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        if (re.test(lines[i])) findings.push({ kind: `invariant:${rule.id}`, file: f, line: i + 1, msg: rule.message || rule.id });
      }
    }
  }
  return findings;
}

function findUnusedExports(index) {
  const inverted = new Map();
  for (const f of index.files) {
    for (const id of index.nodes[f].allIdents || []) {
      const k = id.toLowerCase();
      let set = inverted.get(k); if (!set) { set = new Set(); inverted.set(k, set); }
      set.add(f);
    }
  }
  const unused = [];
  for (const f of index.files) {
    if (isTestFile(f) || f.startsWith('scripts/') || f.endsWith('.d.ts')) continue;
    for (const sym of index.nodes[f].symbols || []) {
      if (!sym.exported || sym.isType || sym.name.length < 3 || ['App', 'default', 'main', 'Main', 'init'].includes(sym.name)) continue;
      const refs = inverted.get(sym.name.toLowerCase());
      if (!refs || ![...refs].some((other) => other !== f)) {
        unused.push({ file: f, lang: index.nodes[f].lang, line: sym.line, symbol: sym.name, kind: sym.kind });
      }
    }
  }
  return unused;
}

/** Auto-generate gold eval queries from ANY repo's rarest high-signal symbols for self-tuning */
function autoGenerateEvalSuite(index, maxQueries = 8) {
  const df = new Map();
  const candidates = index.files.filter((f) => !isTestFile(f) && (index.nodes[f].symbols || []).length > 0 && !f.startsWith('scripts/'));
  for (const f of candidates) {
    for (const t of Object.keys(index.nodes[f].tf || {})) df.set(t, (df.get(t) || 0) + 1);
  }
  const suite = [];
  for (const f of candidates) {
    const rare = Object.entries(index.nodes[f].tf || {})
      .filter(([tok]) => tok.length >= 4 && (df.get(tok) || 0) <= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([tok]) => tok);
    if (rare.length >= 2) suite.push({ q: rare.join(' '), expected: f });
    if (suite.length >= maxQueries) break;
  }
  return suite;
}

function sliceErrorContext(linesOut) {
  const slices = [];
  const seen = new Set();
  for (const line of linesOut) {
    const m = line.match(/([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+)[:(](\d+)[,:]/);
    if (!m) continue;
    const rel = m[1].replace(/\\/g, '/').replace(`${ROOT.replace(/\\/g, '/')}/`, '');
    const ln = Number(m[2]);
    const key = `${rel}:${ln}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const srcLines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    const start = Math.max(0, ln - 5);
    const end = Math.min(srcLines.length, ln + 4);
    slices.push({ file: rel, line: ln, error: line.trim().slice(0, 140), excerpt: srcLines.slice(start, end).map((t, i) => `${start + i + 1}: ${t}`) });
    if (slices.length >= 6) break;
  }
  return slices;
}

function runShellAsync(label, cmdLine) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const child = spawn(isWin ? 'cmd.exe' : 'sh', isWin ? ['/d', '/s', '/c', cmdLine] : ['-c', cmdLine], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      const clean = out.replace(/\x1b\[[0-9;]*m/g, '').trim();
      const lines = clean.split(/\r?\n/);
      const errors = lines.filter((l) => /error\s+TS|error\s+@|FAIL|Error:|\d+:\d+\s+error\b|panic:/i.test(l)).slice(0, 10);
      resolve({ label, ok: code === 0, code: code ?? 1, ms: Number((performance.now() - t0).toFixed(0)), errors, tail: lines.slice(-3), allLines: lines });
    });
  });
}

function hashGroup(index, files, extraFiles = []) {
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort()) if (index.nodes[f]) h.update(`${f}:${index.nodes[f].hash}\n`);
  for (const ef of extraFiles) {
    const full = path.join(ROOT, ef);
    if (fs.existsSync(full)) h.update(`${ef}:${sha256(fs.readFileSync(full, 'utf8'))}\n`);
  }
  return h.digest('hex').slice(0, 16);
}

function recordLedger(deltaTokensSaved, wallMs) {
  const prev = readJsonSafe(LEDGER_FILE, { runs: 0, tokensSavedEst: 0, lastWallMs: 0 });
  prev.runs += 1;
  prev.tokensSavedEst += Math.max(0, deltaTokensSaved);
  prev.lastWallMs = wallMs;
  prev.updatedAt = new Date().toISOString();
  writeJsonSafe(LEDGER_FILE, prev);
}

// --- Seed universal global cross-project brain ---
if (!fs.existsSync(GLOBAL_KNOWLEDGE_FILE)) {
  writeJsonSafe(GLOBAL_KNOWLEDGE_FILE, {
    version: 5,
    invariants: [
      { id: 'electron-no-disable-quic', scope: 'electron/', pattern: "appendSwitch\\(['\"]disable-quic['\"]\\)", message: 'Disabling QUIC causes TCP head-of-line stalling on HTTP/3 media streams.' },
    ],
  });
}

// --- CLI ---
const [, , cmd = 'index', ...args] = process.argv;
const getFlag = (flag, fallback = null) => { const i = args.indexOf(flag); return i !== -1 && i + 1 < args.length ? args[i + 1] : fallback; };
const hasFlag = (flag) => args.includes(flag);
const budget = Number(getFlag('--budget', '600')) || 600;
const compact = getFlag('--fmt') === 'compact';
const sinceRoot = getFlag('--since');
const onFailSlice = hasFlag('--on-fail');
const VALUE_FLAGS = new Set(['--budget', '--fmt', '--since', '--query', '--count', '--duration', '--id', '--pattern', '--message', '--scope', '--lang', '--vid']);
const positional = [];
for (let i = 0; i < args.length; i += 1) {
  if (VALUE_FLAGS.has(args[i])) { i += 1; continue; }
  if (args[i].startsWith('--')) continue;
  positional.push(args[i]);
}
const queryText = positional.join(' ');

if (cmd === 'mcp') {
  const mcpPath = path.join(SCRIPT_DIR, 'helios-mcp.mjs');
  const child = spawn(process.execPath, [mcpPath], { cwd: ROOT, stdio: 'inherit' });
  child.on('close', (code) => process.exit(code ?? 0));
} else if (['stats', 'parallel', 'learn', 'yt-probe', 'diff-env'].includes(cmd)) {
  if (cmd === 'stats') {
    const data = readJsonSafe(LEDGER_FILE, { runs: 0, tokensSavedEst: 0, lastWallMs: 0 });
    const g = readJsonSafe(GLOBAL_KNOWLEDGE_FILE, { invariants: [] });
    console.log(JSON.stringify({ ok: true, engine: 'HELIOS-G v5.0 Universal', cacheDir: path.basename(CACHE_DIR), globalInvariants: g.invariants.length, ...data }, null, 2));
  } else if (cmd === 'parallel') {
    if (!positional.length) { console.error('Usage: helios parallel "<cmd1>" "<cmd2>" ...'); process.exit(1); }
    const tWall = performance.now();
    Promise.all(positional.map((c, i) => runShellAsync(`task-${i + 1}`, c))).then((results) => {
      const wallMs = Number((performance.now() - tWall).toFixed(0));
      const seqMs = results.reduce((s, r) => s + r.ms, 0);
      console.log(JSON.stringify({ ok: results.every((r) => r.ok), engine: 'HELIOS-G v5.0 Parallel', wallMs, seqEquivalentMs: seqMs, speedup: `${(seqMs / Math.max(1, wallMs)).toFixed(2)}x`, results: results.map((r) => ({ label: r.label, ok: r.ok, ms: r.ms, summary: r.ok ? r.tail : r.errors })) }, null, 2));
      process.exit(results.every((r) => r.ok) ? 0 : 1);
    });
  } else if (cmd === 'learn') {
    const id = getFlag('--id'); const pattern = getFlag('--pattern');
    if (!id || !pattern) {
      console.log(JSON.stringify({ ok: true, localInvariants: readJsonSafe(INVARIANTS_FILE, []), globalInvariants: readJsonSafe(GLOBAL_KNOWLEDGE_FILE, { invariants: [] }).invariants }, null, 2));
    } else {
      const rule = { id, pattern, message: getFlag('--message', id), scope: getFlag('--scope', ''), lang: getFlag('--lang', ''), learnedAt: new Date().toISOString() };
      const local = readJsonSafe(INVARIANTS_FILE, []).filter((r) => r.id !== id); local.push(rule); writeJsonSafe(INVARIANTS_FILE, local);
      if (hasFlag('--global')) {
        const g = readJsonSafe(GLOBAL_KNOWLEDGE_FILE, { version: 5, invariants: [] });
        g.invariants = (g.invariants || []).filter((r) => r.id !== id); g.invariants.push(rule); writeJsonSafe(GLOBAL_KNOWLEDGE_FILE, g);
      }
      console.log(JSON.stringify({ ok: true, saved: rule, global: hasFlag('--global') }, null, 2));
    }
  } else if (cmd === 'yt-probe' || cmd === 'diff-env') {
    const electronExe = path.join(ROOT, 'node_modules', 'electron', 'dist', isWin ? 'electron.exe' : 'electron');
    if (!fs.existsSync(electronExe)) {
      console.log(JSON.stringify({ ok: false, error: 'ELECTRON_NOT_INSTALLED_IN_THIS_REPO' }));
      process.exit(1);
    }
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    if (cmd === 'yt-probe') {
      const searchQuery = getFlag('--query', 'latest hindi songs official video');
      const count = Math.max(1, Math.min(6, Number(getFlag('--count', '4')) || 4));
      const durationMs = Number(getFlag('--duration', '6000')) || 6000;
      const reportPath = path.join(CACHE_DIR, 'yt-probe-report.json');
      const probeScript = fs.existsSync(path.join(ROOT, 'scripts', 'helios-yt-probe.cjs')) ? path.join(ROOT, 'scripts', 'helios-yt-probe.cjs') : path.join(SCRIPT_DIR, 'helios-yt-probe.cjs');
      (async () => {
        const tDisc = performance.now();
        const html = await (await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/134.0.0.0 Safari/537.36' }, signal: AbortSignal.timeout(8000) })).text();
        const seen = new Set(); const pool = [];
        for (const m of html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)) { if (!seen.has(m[1])) { seen.add(m[1]); pool.push(m[1]); } if (pool.length >= 24) break; }
        for (let i = pool.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
        const picked = pool.slice(0, count);
        const discoveryMs = Number((performance.now() - tDisc).toFixed(0));
        if (fs.existsSync(reportPath)) fs.unlinkSync(reportPath);
        spawnSync(electronExe, [probeScript, '--vids', picked.join(','), '--duration', String(durationMs), '--out', reportPath], { cwd: ROOT, env, stdio: 'ignore' });
        const report = readJsonSafe(reportPath, { ok: false, error: 'NO_REPORT_WRITTEN', picked });
        console.log(JSON.stringify({ discoveryMs, query: searchQuery, ...report }, null, 2));
        process.exit(report.ok ? 0 : 1);
      })().catch((e) => { console.log(JSON.stringify({ ok: false, error: String(e) })); process.exit(1); });
    } else {
      const vid = getFlag('--vid', 'JgDNFQ2RaLQ');
      const durationMs = Number(getFlag('--duration', '8000')) || 8000;
      const reportPath = path.join(CACHE_DIR, 'diff-env-report.json');
      const diffScript = fs.existsSync(path.join(ROOT, 'scripts', 'helios-diff-env.cjs')) ? path.join(ROOT, 'scripts', 'helios-diff-env.cjs') : path.join(SCRIPT_DIR, 'helios-diff-env.cjs');
      if (fs.existsSync(reportPath)) fs.unlinkSync(reportPath);
      spawnSync(electronExe, [diffScript, '--vid', vid, '--ms', String(durationMs), '--out', reportPath], { cwd: ROOT, env, stdio: 'ignore' });
      const data = readJsonSafe(reportPath, { ok: false, error: 'NO_REPORT_WRITTEN', vid });
      console.log(JSON.stringify(data, null, 2));
      process.exit(data.ok ? 0 : 1);
    }
  }
} else {
  const { index, stats } = buildOrUpdateIndex();

  switch (cmd) {
    case 'init': {
      const cfg = { scanDirs: [], skipDirs: [], extraExts: [], detectedKinds: index.adapters.kinds, languages: index.adapters.languages, checks: index.adapters.checks, builds: index.adapters.builds };
      writeJsonSafe(CONFIG_PATH, cfg);
      console.log(JSON.stringify({ ok: true, wrote: 'helios.config.json', ...cfg }, null, 2));
      break;
    }
    case 'index': {
      console.log(JSON.stringify({ ok: true, engine: 'HELIOS-G v5.0 Universal', ...stats }, null, 2));
      break;
    }
    case 'query': {
      const { seeds, ranked } = hybridRank(index, queryText);
      console.log(JSON.stringify({ ok: true, merkleRoot: stats.merkleRoot, latencyMs: stats.latencyMs, astEngine: stats.astEngine, query: queryText, seeds, top: ranked.slice(0, 12) }, null, 2));
      break;
    }
    case 'pack': {
      let sinceSet = null;
      const cursors = readJsonSafe(CURSORS_FILE, {});
      if (sinceRoot && cursors[sinceRoot]) sinceSet = new Set(index.files.filter((f) => cursors[sinceRoot][f] !== index.nodes[f].hash));
      const snap = {}; for (const f of index.files) snap[f] = index.nodes[f].hash;
      cursors[stats.merkleRoot] = snap; writeJsonSafe(CURSORS_FILE, cursors);
      const { seeds, ranked } = hybridRank(index, queryText);
      const packed = packMmr(index, ranked, budget, { compact, sinceSet });
      recordLedger(packed.rawEquivalentTokens - packed.usedTokens, stats.latencyMs);
      if (compact) console.log(`HELIOSv5|${stats.merkleRoot}|${stats.latencyMs}ms|${packed.usedTokens}/${packed.rawEquivalentTokens}t(${packed.compressionRatio})\n${packed.packed.map((p) => p.summary).join('\n')}`);
      else console.log(JSON.stringify({ ok: true, engine: 'HELIOS-G v5.0 Universal', merkleRoot: stats.merkleRoot, latencyMs: stats.latencyMs, languages: stats.languages, query: queryText, seeds, deltaOnly: Boolean(sinceSet), ...packed }, null, 2));
      break;
    }
    case 'diff-pack': {
      const tDiff = performance.now();
      const diffU0 = spawnSync('git', ['diff', '-U0'], { cwd: ROOT, encoding: 'utf8' }).stdout || '';
      const untracked = (spawnSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter((f) => f && index.nodes[f]);
      const hunks = new Map(); let curFile = null;
      for (const line of diffU0.split(/\r?\n/)) {
        const fm = line.match(/^\+\+\+ b\/(.+)$/); if (fm) { curFile = fm[1].trim(); if (index.nodes[curFile]) hunks.set(curFile, []); continue; }
        const hm = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/); if (hm && curFile && hunks.has(curFile)) { const s = Number(hm[1]); hunks.get(curFile).push([s, s + Math.max(0, (hm[2] ? Number(hm[2]) : 1) - 1)]); }
      }
      const changed = [...new Set([...hunks.keys(), ...untracked])];
      const touchedSymbols = [];
      for (const f of changed) {
        const ranges = hunks.get(f) || [];
        for (const sym of index.nodes[f]?.symbols || []) {
          if (ranges.length === 0 || ranges.some(([s, e]) => sym.line <= e + 2 && sym.endLine >= s - 2)) touchedSymbols.push(`${f}:${sym.name}@${sym.line}-${sym.endLine}`);
        }
      }
      const { ranked } = hybridRank(index, changed.join(' '), { seedFiles: changed });
      console.log(JSON.stringify({ ok: true, merkleRoot: stats.merkleRoot, latencyMs: Number((performance.now() - tDiff).toFixed(2)), changedFiles: changed, touchedSymbols: touchedSymbols.slice(0, 24), ...packMmr(index, ranked, budget, { compact }) }, null, 2));
      break;
    }
    case 'impact': {
      console.log(JSON.stringify({ ok: true, merkleRoot: stats.merkleRoot, latencyMs: stats.latencyMs, ...transitiveImpact(index, queryText) }, null, 2));
      break;
    }
    case 'dups': {
      console.log(JSON.stringify({ ok: true, algorithm: '4-band 16-bit LSH', merkleRoot: stats.merkleRoot, latencyMs: stats.latencyMs, nearDuplicatePairs: findNearDuplicatesLSH(index, 12).slice(0, 15) }, null, 2));
      break;
    }
    case 'unused': {
      const t0 = performance.now(); const unused = findUnusedExports(index);
      console.log(JSON.stringify({ ok: true, engine: stats.astEngine, merkleRoot: stats.merkleRoot, latencyMs: Number((performance.now() - t0).toFixed(2)), unusedCount: unused.length, unused: unused.slice(0, 30) }, null, 2));
      break;
    }
    case 'audit-stubs': {
      const findings = index.files.flatMap((f) => index.nodes[f].stubs || []);
      const counts = {}; for (const hit of findings) counts[hit.kind] = (counts[hit.kind] || 0) + 1;
      console.log(JSON.stringify({ ok: findings.length === 0, cached: true, merkleRoot: stats.merkleRoot, totalFindings: findings.length, counts, findings: findings.slice(0, 30) }, null, 2));
      break;
    }
    case 'guard': {
      const t0 = performance.now(); const findings = runGuardAudit(index);
      console.log(JSON.stringify({ ok: findings.length === 0, merkleRoot: stats.merkleRoot, latencyMs: Number((performance.now() - t0).toFixed(2)), totalFindings: findings.length, findings: findings.slice(0, 30) }, null, 2));
      break;
    }
    case 'contracts': {
      const t0 = performance.now();
      const provided = new Map(); const called = [];
      for (const f of index.files) {
        for (const p of index.nodes[f].ipcProvides || []) provided.set(p.ch, { file: f, line: p.line });
        for (const c of index.nodes[f].ipcCalls || []) called.push({ ...c, file: f });
      }
      const unmatched = called.filter((c) => !provided.has(c.ch));
      const cycles = findDependencyCycles(index);
      console.log(JSON.stringify({ ok: unmatched.length === 0 && cycles.length === 0, merkleRoot: stats.merkleRoot, latencyMs: Number((performance.now() - t0).toFixed(2)), ipcProvided: provided.size, ipcCalled: called.length, unmatchedIpc: unmatched, dependencyCycles: cycles }, null, 2));
      break;
    }
    case 'solve': {
      const t0 = performance.now();
      const { seeds, ranked } = hybridRank(index, queryText);
      const gitLog = (spawnSync('git', ['log', '-n', '10', '--name-only', '--pretty=format:'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').split(/\r?\n/);
      const churn = new Map();
      for (const l of gitLog) { const k = l.trim().replace(/\\/g, '/'); if (k && index.nodes[k]) churn.set(k, (churn.get(k) || 0) + 1); }
      const guard = runGuardAudit(index);
      const suspects = ranked.slice(0, 8).map((r) => ({
        file: r.file, lang: index.nodes[r.file].lang,
        score: Number((r.score + (churn.get(r.file) || 0) * 0.008).toFixed(4)),
        gitChurn: churn.get(r.file) || 0, guardIssues: guard.filter((g) => g.file === r.file).length,
        topSymbols: (index.nodes[r.file].symbols || []).slice(0, 6).map((s) => `${s.name}:${s.line}`),
      })).sort((a, b) => b.score - a.score).slice(0, 5);
      console.log(JSON.stringify({ ok: true, engine: 'HELIOS-G v5.0 Root-Cause Brief', symptom: queryText, merkleRoot: stats.merkleRoot, latencyMs: Number((performance.now() - t0).toFixed(2)), seeds, suspects, relevantGuards: guard.filter((g) => suspects.some((s) => s.file === g.file)).slice(0, 8) }, null, 2));
      break;
    }
    case 'tune': {
      const t0 = performance.now();
      const customSuite = readJsonSafe(EVAL_FILE, null);
      const suite = customSuite ? customSuite.filter((t) => index.nodes[t.expected]) : autoGenerateEvalSuite(index, 8);
      const evalParams = (p) => {
        let mrr = 0; let hit5 = 0;
        for (const item of suite) {
          const { ranked } = hybridRank(index, item.q, p);
          const pos = ranked.findIndex((r) => r.file === item.expected);
          if (pos !== -1) { mrr += 1 / (pos + 1); if (pos < 5) hit5 += 1; }
        }
        return { mrr: mrr / Math.max(1, suite.length), recall5: hit5 / Math.max(1, suite.length) };
      };
      let bestP = { ...PARAMS }; let best = evalParams(bestP);
      for (const [k, vals] of Object.entries({ k1: [1.0, 1.5, 1.9], b: [0.5, 0.72, 0.9], alpha: [0.16, 0.24, 0.35], hubExp: [0.3, 0.65, 1.0] })) {
        for (const v of vals) {
          const cand = { ...bestP, [k]: v }; const sc = evalParams(cand);
          if (sc.mrr > best.mrr + 1e-4) { best = sc; bestP = cand; }
        }
      }
      writeJsonSafe(TUNED_FILE, bestP);
      console.log(JSON.stringify({ ok: true, engine: 'HELIOS-G v5.0 Auto-Tuner', source: customSuite ? 'eval.json' : 'auto-generated-from-repo', queries: suite.length, latencyMs: Number((performance.now() - t0).toFixed(0)), recallAt5: Number(best.recall5.toFixed(3)), mrr: Number(best.mrr.toFixed(3)), tunedParams: bestP }, null, 2));
      break;
    }
    case 'analyze': {
      const tWall = performance.now();
      const full = hasFlag('--full'); const force = hasFlag('--force');
      const stubs = index.files.flatMap((f) => index.nodes[f].stubs || []);
      const unused = findUnusedExports(index);
      const dups = findNearDuplicatesLSH(index, 12);
      const guards = runGuardAudit(index);
      const cycles = findDependencyCycles(index);
      const totalRawTokens = index.files.reduce((s, f) => s + index.nodes[f].rawTokens, 0);
      const largest = [...index.files].map((f) => ({ file: f, lang: index.nodes[f].lang, lines: index.nodes[f].lines, tokens: index.nodes[f].rawTokens })).sort((a, b) => b.tokens - a.tokens).slice(0, 5);
      const taskCache = readJsonSafe(TASK_CACHE_FILE, {});
      const specs = full ? index.adapters.checks.map((ck) => {
        const subset = index.files.filter((f) => !ck.exts?.length || ck.exts.includes(path.extname(f).toLowerCase()));
        return { label: ck.label, cmd: ck.cmd, hash: hashGroup(index, subset, ck.extras || []) };
      }) : [];
      const cached = []; const toRun = [];
      for (const s of specs) {
        if (!force && taskCache[s.label]?.hash === s.hash && taskCache[s.label]?.ok) cached.push({ label: s.label, ok: true, ms: 0, cached: true, errors: [], allLines: [] });
        else toRun.push(s);
      }
      Promise.all(toRun.map((s) => runShellAsync(s.label, s.cmd).then((r) => ({ ...r, hash: s.hash })))).then((ran) => {
        for (const r of ran) if (r.ok) taskCache[r.label] = { hash: r.hash, ok: true, at: Date.now() };
        if (toRun.length > 0) writeJsonSafe(TASK_CACHE_FILE, taskCache);
        const allChecks = [...cached, ...ran];
        const allOk = stubs.length === 0 && guards.length === 0 && allChecks.every((c) => c.ok);
        const wallMs = Number((performance.now() - tWall).toFixed(0));
        recordLedger(totalRawTokens - 500, wallMs);
        console.log(JSON.stringify({
          ok: allOk, engine: 'HELIOS-G v5.0 Universal Analyzer', projectKinds: stats.projectKinds, languages: stats.languages,
          merkleRoot: stats.merkleRoot, files: stats.files, totalRawTokens, wallMs,
          stubs: { count: stubs.length, items: stubs.slice(0, 8) },
          guards: { count: guards.length, items: guards.slice(0, 8) },
          cycles: { count: cycles.length, items: cycles.slice(0, 5) },
          unusedExports: { count: unused.length, items: unused.slice(0, 10) },
          nearDuplicates: { count: dups.length, items: dups.slice(0, 5) },
          largestFiles: largest,
          checks: allChecks.map((c) => ({ target: c.label, ok: c.ok, ms: c.ms, cached: Boolean(c.cached), errors: c.ok ? undefined : c.errors })),
          errorSlices: onFailSlice && !allOk ? sliceErrorContext(allChecks.flatMap((c) => c.allLines || [])) : undefined,
        }, null, 2));
        process.exit(allOk ? 0 : 1);
      });
      break;
    }
    case 'test-impact': {
      const res = transitiveImpact(index, queryText);
      if (res.impactedTests.length === 0) { console.log(JSON.stringify({ ok: true, merkleRoot: stats.merkleRoot, target: res.target, impactedTests: [], ran: false })); break; }
      const firstExt = path.extname(res.impactedTests[0]).toLowerCase();
      let cmdLine = '';
      if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(firstExt)) cmdLine = `${npxCmd} vitest run ${res.impactedTests.join(' ')}`;
      else if (firstExt === '.py') cmdLine = `pytest -q ${res.impactedTests.join(' ')}`;
      else if (firstExt === '.go') cmdLine = `go test ${[...new Set(res.impactedTests.map((t) => `./${path.posix.dirname(t)}`))].join(' ')}`;
      else if (firstExt === '.rs') cmdLine = 'cargo test';
      else { console.log(JSON.stringify({ ok: true, merkleRoot: stats.merkleRoot, target: res.target, impactedTests: res.impactedTests, ran: false })); break; }
      runShellAsync('test-impact', cmdLine).then((run) => {
        console.log(JSON.stringify({ ok: run.ok, merkleRoot: stats.merkleRoot, target: res.target, impactedTests: res.impactedTests, cmd: cmdLine, ms: run.ms, summary: run.ok ? run.tail : run.errors }, null, 2));
        process.exit(run.code);
      });
      break;
    }
    case 'build': {
      const force = hasFlag('--force'); const onlyMobile = hasFlag('--mobile'); const onlyDesktop = hasFlag('--desktop'); const buildExe = hasFlag('--exe');
      const prev = readJsonSafe(BUILD_CACHE_FILE, {});
      let jobs = [];
      let exeJob = null;
      if (index.adapters.hasVyroLayout) {
        const srcRenderer = index.files.filter((f) => f.startsWith('src/'));
        const srcMain = index.files.filter((f) => f.startsWith('electron/') || f.startsWith('src/engine/') || f.startsWith('src/shared/'));
        const capSyncHash = hashGroup(index, [], ['capacitor.config.ts', 'package.json']);
        const rHash = hashGroup(index, srcRenderer, ['index.html', 'vite.config.ts', 'tsconfig.renderer.json', 'package.json']);
        const mHash = hashGroup(index, srcMain, ['tsconfig.main.json', 'package.json']);
        if (!onlyMobile) jobs.push({ label: 'renderer', hash: rHash, outOk: fs.existsSync(path.join(ROOT, 'dist', 'index.html')), cmd: `${npxCmd} vite build` });
        if (!onlyMobile) jobs.push({ label: 'main', hash: mHash, outOk: fs.existsSync(path.join(ROOT, 'dist-electron', 'electron', 'main.js')), cmd: `${npxCmd} tsc -p tsconfig.main.json` });
        if (!onlyDesktop && !buildExe) {
          const needCap = force || prev.capSync !== capSyncHash || !fs.existsSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'capacitor.config.json'));
          jobs.push({ label: 'mobile', hash: hashGroup(index, srcRenderer, ['index.html', 'vite.config.ts', 'tsconfig.renderer.json', 'capacitor.config.ts', 'package.json']), outOk: fs.existsSync(path.join(ROOT, 'dist-mobile', 'index.html')) && fs.existsSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html')), cmd: needCap ? `${npxCmd} vite build --mode mobile && ${npxCmd} cap sync android` : `${npxCmd} vite build --mode mobile`, afterCopy: !needCap, capSyncHash });
        }
        if (buildExe) {
          const pkg = readJsonSafe(path.join(ROOT, 'package.json'), { version: '1.5.0' });
          const exeOut = path.join(ROOT, 'release', `VYRO-${pkg.version}-win-x64-Setup.exe`);
          const exeHash = sha256(`${rHash}:${mHash}:${hashGroup(index, [], ['package.json', 'build/icon.png'])}`);
          exeJob = { label: 'exe', hash: exeHash, outOk: fs.existsSync(exeOut), cmd: `${npxCmd} electron-builder --win nsis --x64` };
        }
      } else {
        jobs = index.adapters.builds.map((b) => ({
          label: b.label,
          hash: hashGroup(index, index.files.filter((f) => !b.exts?.length || b.exts.includes(path.extname(f).toLowerCase())), b.extras || []),
          outOk: true,
          cmd: b.cmd,
        }));
      }
      const tWall = performance.now(); const tasks = []; const skipped = [];
      for (const j of jobs) {
        if (!force && prev[j.label] === j.hash && j.outOk) skipped.push(j.label);
        else tasks.push(runShellAsync(j.label, j.cmd).then((r) => {
          if (r.ok && j.afterCopy) {
            const pub = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public');
            fs.rmSync(pub, { recursive: true, force: true }); fs.cpSync(path.join(ROOT, 'dist-mobile'), pub, { recursive: true });
          }
          return { ...r, hash: j.hash, capSyncHash: j.capSyncHash };
        }));
      }
      Promise.all(tasks).then(async (results) => {
        let allOk = results.every((r) => r.ok);
        if (allOk && exeJob) {
          if (!force && prev.exe === exeJob.hash && exeJob.outOk) skipped.push('exe');
          else {
            const exeRes = await runShellAsync(exeJob.label, exeJob.cmd);
            results.push({ ...exeRes, hash: exeJob.hash });
            allOk = allOk && exeRes.ok;
          }
        }
        if (allOk) {
          const next = { ...prev };
          for (const r of results) { next[r.label] = r.hash; if (r.capSyncHash) next.capSync = r.capSyncHash; }
          writeJsonSafe(BUILD_CACHE_FILE, next);
        }
        console.log(JSON.stringify({ ok: allOk, engine: 'HELIOS-G v5.0 Universal Build', merkleRoot: stats.merkleRoot, wallMs: Number((performance.now() - tWall).toFixed(0)), skipped, ran: results.map((r) => ({ target: r.label, ok: r.ok, ms: r.ms, errors: r.ok ? undefined : r.errors })) }, null, 2));
        process.exit(allOk ? 0 : 1);
      });
      break;
    }
    case 'bench': {
      try { fs.unlinkSync(CACHE_FILE); } catch {}
      const cold = buildOrUpdateIndex();
      const hot = buildOrUpdateIndex();
      const sampleQ = autoGenerateEvalSuite(hot.index, 1)[0]?.q || 'main init';
      const tP = performance.now();
      const { ranked } = hybridRank(hot.index, sampleQ);
      const packJson = packMmr(hot.index, ranked, 600, { compact: false });
      const packCompact = packMmr(hot.index, ranked, 600, { compact: true });
      const queryMs = Number((performance.now() - tP).toFixed(2));
      const tLsh = performance.now(); const dups = findNearDuplicatesLSH(hot.index, 12);
      console.log(JSON.stringify({
        ok: true, engine: 'HELIOS-G v5.0 Universal', astEngine: hot.stats.astEngine, projectKinds: hot.stats.projectKinds,
        languages: hot.stats.languages, merkleRoot: hot.stats.merkleRoot, files: hot.stats.files,
        coldIndexMs: cold.stats.latencyMs, hotIndexMs: hot.stats.latencyMs,
        indexSpeedup: `${(cold.stats.latencyMs / Math.max(0.01, hot.stats.latencyMs)).toFixed(1)}x`,
        bm25CsrPackMs: queryMs, lshDupMs: Number((performance.now() - tLsh).toFixed(2)), dupsFound: dups.length,
        sampleQuery: sampleQ, topMatch: ranked[0]?.file,
        rawEquivalentTokens: packJson.rawEquivalentTokens, jsonPackTokens: packJson.usedTokens, compactPackTokens: packCompact.usedTokens,
        compressionRatio: packJson.compressionRatio, tokensSavedPct: packJson.savedPct,
      }, null, 2));
      break;
    }
    default:
      console.error(`Unknown HELIOS-G v5.0 command: ${cmd}`);
      process.exit(1);
  }
}
