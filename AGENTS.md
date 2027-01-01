# VYRO — Low-Token AI Engineering Protocol (HELIOS-G v5.0 Universal)

Follow this **Metadata-First + Merkle-Cached + Parallel + Self-Solving** workflow across every session:

1. **Snapshot first (1 call)**: `npm.cmd run vyro:turbo -- status` and `diagnose`.
2. **HELIOS-G v5.0 math context (`<10ms` hot, `120–136×` compression)**:
   - `npm.cmd run vyro:helios -- pack "<query>" --budget 350 --fmt compact` (universal 35+ lang discovery + TypeScript AST + polyglot parsers + full-body Okapi BM25 + hub-damped CSR PPR + MMR + `--since <merkleRoot>` delta cursor).
   - `npm.cmd run vyro:helios -- diff-pack --budget 600` (hunk-level `git diff -U0` mapped directly to enclosing symbols + 1-hop callers).
   - `npm.cmd run vyro:helios -- solve "<symptom>"` (BM25+PPR + git churn correlation + guard findings → Root-Cause Brief).
   - `npm.cmd run vyro:helios -- impact <file>` / `test-impact <file>` (multi-language Vitest/Pytest/Go/Cargo runner).
3. **HELIOS-G v5.0 parallel analyzer, guardrails & contracts**:
   - `npm.cmd run vyro:helios -- analyze --full [--on-fail]` (stubs + guards + Tarjan cycles + inverted-index `unused` + 4-band LSH `dups` + **Merkle-cached** auto-detected toolchain checks + ±6-line error slices on fail).
   - `npm.cmd run vyro:helios -- guard` (template-literal `\d`, Python `except: pass` / `eval()`, Rust `todo!()`, Go todo panic, unmatched IPC `sendSync`/`invoke`, unhandled `executeJavaScript`, learned invariants).
   - `npm.cmd run vyro:helios -- contracts` (IPC parity + Tarjan SCC cycle detector).
   - `npm.cmd run vyro:helios -- learn --id "..." --pattern "..." --message "..." [--lang ...] [--global]` (persists reusable invariants locally & globally in `~/.helios-g/knowledge.json`).
   - `npm.cmd run vyro:helios -- tune` (auto-generates repo eval suite when `eval.json` absent + coordinate-search optimizer for BM25/PPR/hub parameters).
   - `npm.cmd run vyro:helios -- init` (auto-detects repo languages/toolchains and writes `helios.config.json`).
   - `npm.cmd run vyro:helios -- mcp` (starts zero-dependency `stdio` JSON-RPC 2.0 MCP server via `scripts/helios-mcp.mjs`).
4. **HELIOS-G parallel builds & live diagnostics**:
   - `npm.cmd run vyro:helios -- build [--force] [--desktop] [--mobile]` (sub-Merkle cached parallel builds; auto-detects VYRO/Go/Rust/.NET or `helios.config.json`).
   - `npm.cmd run vyro:helios -- parallel "<cmd1>" "<cmd2>" ...`.
   - `npm.cmd run vyro:helios -- yt-probe --query "latest hindi songs" --count 4`.
   - `npm.cmd run vyro:helios -- diff-env --vid JgDNFQ2RaLQ`.
5. **Zero-token UI debug & screenshots**: `npm.cmd run vyro:snap -- --human` (`.vyro-snap/sheet.png`).
6. **Keep synced every time**: whenever you change HELIOS-G, sync `AGENTS.md`, `C:\Users\prath.PRATHM\.gemini\config\skills\helios-g\SKILL.md`, and `C:\Users\prath.PRATHM\Downloads\HELIOS-G\` (`helios.mjs`, `helios-mcp.mjs`, `helios-yt-probe.cjs`, `helios-diff-env.cjs`, `helios-deadlock-probe.cjs`, `package.json`, `README.md`).

## Safety & Guardrails
- Keep `src/renderer/theme.json` and `vyro.config.json` accent/version synced (`vyro:turbo -- diagnose` checks drift).
- Do not commit, push, or release to GitHub unless explicitly requested.
- On Windows PowerShell use `npm.cmd` / `npx.cmd`.

## Key Architecture
- **Electron desktop / preview**: `electron/main.ts`, `electron/webviewPreload.ts`, `dist-electron/`
- **Android (Capacitor 7)**: `android/app/src/main/java/org/vyro/browser/VyroWebViewPlugin.java`, `MainActivity.java`, `VyroAudioPlugin.java`
- **Renderer**: `src/renderer/App.tsx`, `src/renderer/components/`, `src/bridge/vyroBridge.ts`
- **HELIOS-G / Control API**: `src/engine/controlApi.ts`, `scripts/vyro-turbo.mjs`, `scripts/vyro-helios.mjs`, `scripts/helios-mcp.mjs`, `scripts/helios-yt-probe.cjs`, `scripts/helios-diff-env.cjs`
