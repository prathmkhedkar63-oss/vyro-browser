---
name: vyro-browser
description: Control VYRO Browser and fetch/scrape web pages with minimal tokens using the vyro-browser MCP (vyro, vyro_page, vyro_batch), Fast-Lane CLI (vyro fetch/scrape), and >command bar. Use whenever the user asks to use VYRO, automate VYRO tabs/pages, scrape or fetch URLs via VYRO, or check VYRO privacy/YouTube shields.
---

# VYRO Browser Agent Skill

Use the lowest-token lane that fits the task:

## 1. Choose the Right Lane
1. **Static reading / docs / scraping** -> Use **Fast-Lane CLI** (no browser UI overhead, ~80% fewer tokens):
   - Single URL: `node c:\Users\prath.PRATHM\Downloads\VYRO\cli\vyro.mjs fetch <url> --dump md`
   - Multiple URLs: `node c:\Users\prath.PRATHM\Downloads\VYRO\cli\vyro.mjs scrape <u1> <u2>... --concurrency 8 --dump md`
   - `--dump` modes: `md` (default), `text`, `links`, `assets`, `original`.
2. **Live interactive pages / auth / JS / YouTube** -> Use **`vyro-browser` MCP** (`vyro`, `vyro_page`, `vyro_batch`):
   - Check if VYRO desktop is running first: call `vyro` with `{"action":"system.status"}` (or `node cli/vyro.mjs status`). If not running, tell the user to launch VYRO desktop (`release\win-unpacked\VYRO.exe` or `launch-vyro-desktop.bat`).
   - **Observe compactly**: `vyro_page` `{ "op": "observe", "mode": "refs", "query": "<intent>", "budget": 400 }`. Uses C++ `checkVisibility()` + BM25+MMR slicing (`~10ms`). Pass `"since": "<hash>"` on follow-up calls for delta-only updates.
   - **Act fast (1-call `findClick` / no redundant waits)**:
     - When you know the target pattern (e.g. first YouTube video `/watch\?v=`, button label `"Submit"`), use `kind: "findClick"` with `filter` or `text` inside `vyro_batch`! That eliminates the intermediate `observe -> think -> click` round-trip.
     - Scroll in 1 call (`dy: 3600` instead of looping small scrolls) and only wait `200-350ms` when lazy DOM loads.
     ```json
     {
       "steps": [
         { "tool": "vyro", "action": "tabs.create", "params": { "url": "https://www.youtube.com", "activate": true } },
         { "tool": "vyro_page", "op": "act", "kind": "wait", "ms": 600 },
         { "tool": "vyro_page", "op": "act", "kind": "scroll", "dy": 3600 },
         { "tool": "vyro_page", "op": "act", "kind": "findClick", "filter": "/watch\\?v=" }
       ],
       "stopOnError": true
     }
     ```
   - **Recall & Macros**: Use `vyro` `action: "memory.search"` (`{query}`), `macro.run` (`{id}`), `helios.stats`.

## 2. Common `vyro` MCP Actions
- **One-shot AI context**: `agent.context` (returns active tab, open tabs, Google/GitHub login state, shield count in ~120t).
- **Accounts**: `auth.status` (checks live Google & GitHub session cookies).
- **Tabs**: `tabs.list`, `tabs.getActiveId`, `tabs.create` (`waitUntilReady:true`), `tabs.navigate` (`waitUntilReady:true`), `tabs.switch`, `tabs.close`, `tabs.back`, `tabs.forward`, `tabs.reload`
- **Privacy / YouTube**: `privacy.stats`, `privacy.toggleGlobal`, `privacy.setException`, `privacy.ytDiagnostics`
- **Library / Settings**: `bookmarks.list`, `history.list`, `settings.get`, `settings.update`

## 3. Token & Safety Rules
- Never request `json: true` on `vyro_page` unless structured JSON is strictly needed; default `wire` format uses far fewer tokens.
- Never use `op: "eval"` unless `refs`/`extract` cannot do the job (`eval` requires `confirm: true`).
- Do not pass `--allow-private` to `vyro fetch` unless explicitly targeting a local/private endpoint.
