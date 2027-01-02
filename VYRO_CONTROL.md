# VYRO Control & AI Agent Quickstart

Three ways to control VYRO Browser (see [AI_GUIDE.md](./AI_GUIDE.md) for full MCP & CLI reference).

## 1. AI Agents / Models (Lowest Tokens)
- **Live Browser MCP (`vyro-browser`)**: `vyro`, `vyro_page` (`@eN` refs + `since` delta sync), `vyro_batch` (up to 20 steps in 1 call). Requires VYRO desktop running (`~/.vyro-agent/session.json`).
- **Headless Fast-Lane CLI**: `node cli/vyro.mjs fetch <url> --dump md` or `scrape <u1> <u2>...`.

## 2. Instantly, in the app (`>` Omnibox Commands)
Type in the address bar, starting with `>`, and press Enter:

| Command | Does |
| --- | --- |
| `>theme accent #3ee6c1` | Accent color |
| `>theme background #09090b` | Background color |
| `>set searchEngine brave` | `duckduckgo`, `brave`, `startpage`, `google`, `youtube` |
| `>set reducedMotionOverride reduce` | `system`, `reduce`, `motion` |
| `>open wikipedia.org` | Open in current tab |
| `>newtab`, `>closetab`, `>reopen` | Tabs |
| `>reset` | Default theme |
| `>help` | Short list |

Many changes in one line:

    >apply {"theme":{"accent":"#3ee6c1"},"settings":{"searchEngine":"brave"}}

## 3. Permanent Changes (Rebuild)
- Default theme: `src/renderer/theme.json` & `vyro.config.json`
- Styles: `src/renderer/styles/obsidianPrecision.css`
- Commands & Agent Plane: `src/engine/controlApi.ts`, `electron/agentServer.ts`, `scripts/vyro-mcp.mjs`
- Layout: `src/renderer/App.tsx`, `src/renderer/components/`
- Verify & build with HELIOS-G: `npm run vyro:turbo -- check --human`, `npm run vyro:helios -- build --exe`
