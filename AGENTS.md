# VYRO — Low-Token AI Engineering Protocol (HELIOS-G v6.0)

Follow this **Metadata-First + Pure-Math + Parallel** workflow across every session:

1. **Snapshot first (1 call)**: `npm.cmd run vyro:turbo -- status` and `diagnose`.
2. **HELIOS-G v6.0 (global `helios` or `node C:\Users\prath.PRATHM\Downloads\HELIOS-G\helios.mjs`)**:
   - **1-shot context**: `helios brief "<task>" --slice --sig --budget 450` (add `--causal` for Steiner connected path; `--since <merkleRoot>` for follow-ups).
   - **Bug hunt & architecture**: `helios solve "<symptom>" --compact` · `helios physics [file...]` (Laplacian cut + patch energy).
   - **AST delta & edit gate**: `helios sync --since <merkleRoot>` · `helios preverify` (`<2ms` arity + missing-export gate).
   - **Verify once**: `helios analyze --full --on-fail --compact` (SQLite+FTS5 + Merkle-cached checks).
   - **Prevent repeats**: `helios antibodies --apply` (0-FP git-fix rules) · `helios learn --id "<id>" --pattern "<regex>" --global`.
   - **Diagnostics**: `helios doctor --compact` · `helios contracts --compact` · `helios guard --compact` · `helios dups --compact` · `helios unused --compact`.
   - **MCP (3 tools, ~254t schema)**: `helios` (`action: brief|causal|physics|antibodies|preverify|sync|pack|diff|solve|impact|guard|contracts|unused|dups|stubs|tune|setup|doctor|stats|bench`), `helios_check`, `helios_build`.
3. **VYRO-local helpers & builds**:
   - `npm.cmd run vyro:turbo -- check --human` (parallel `typecheck` + `lint` + `vitest`).
   - `npm.cmd run vyro:helios -- build [--force] [--desktop] [--mobile]` (sub-Merkle cached parallel builds).
   - `npm.cmd run vyro:helios -- yt-probe --query "latest hindi songs" --count 4` / `diff-env --vid JgDNFQ2RaLQ`.
   - `npm.cmd run vyro:snap -- --human` (`.vyro-snap/sheet.png`).
4. **Keep synced every time**: whenever HELIOS-G changes, keep `AGENTS.md`, `C:\Users\prath.PRATHM\.gemini\config\skills\helios-g\SKILL.md`, and `C:\Users\prath.PRATHM\Downloads\HELIOS-G\` in sync.

## Safety & Guardrails
- Keep `src/renderer/theme.json` and `vyro.config.json` accent/version synced (`vyro:turbo -- diagnose` checks drift).
- Do not commit, push, or release to GitHub unless explicitly requested.
- On Windows PowerShell use `npm.cmd` / `npx.cmd`.

## Key Architecture
- **Electron desktop / preview**: `electron/main.ts`, `electron/webviewPreload.ts`, `dist-electron/`
- **Android (Capacitor 7)**: `android/app/src/main/java/org/vyro/browser/VyroWebViewPlugin.java`, `MainActivity.java`, `VyroAudioPlugin.java`
- **Renderer**: `src/renderer/App.tsx`, `src/renderer/components/`, `src/bridge/vyroBridge.ts`
- **HELIOS-G / Control API**: `src/engine/controlApi.ts`, `scripts/vyro-turbo.mjs`, `scripts/vyro-helios.mjs`, `scripts/helios-yt-probe.cjs`, `scripts/helios-diff-env.cjs`
