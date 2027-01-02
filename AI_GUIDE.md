# VYRO AI Agent & Model Guide

VYRO is built for **low-token, high-speed AI control** across two planes:
1. **Fast-Lane Headless (`vyro` CLI)** — zero browser UI overhead, SSRF-guarded HTTP fetch & parallel scrape dumped as clean Markdown/text/links.
2. **Live Browser Agent Plane (`vyro-browser` 3-Tool MCP)** — controls the live VYRO desktop Electron browser over loopback token-auth (`~/.vyro-agent/session.json`) using `@eN` element refs, `since` delta sync, and 20-step batching.

---

## 1. Quick Setup (Any AI Agent / MCP Client)

### Option A: Antigravity Plugin (Recommended)
Install or copy `plugins/vyro-browser/` into `~/.gemini/config/plugins/vyro-browser/` (already installed globally if you used the VYRO setup).

### Option B: Any MCP Client (Claude Code, Cursor, Codex, Windsurf)
Add to your MCP config:
```json
{
  "mcpServers": {
    "vyro-browser": {
      "command": "node",
      "args": ["<PATH_TO_VYRO>/scripts/vyro-mcp.mjs"]
    }
  }
}
```
Or run `vyro mcp` (after `npm link` in the VYRO directory).

### Start VYRO Desktop (Required for Live Browser MCP)
Run `release/win-unpacked/VYRO.exe` (or `launch-vyro-desktop.bat` / `npm run dev`).
Verify connection anytime:
```bash
node cli/vyro.mjs status
```

---

## 2. Token-Saving Playbook (Choose the Right Lane)

| Task | Best Tool | Why |
| :--- | :--- | :--- |
| Read docs, articles, static pages | `vyro fetch <url> --dump md` | No browser window, strips boilerplate (~80% fewer tokens) |
| Scrape 2–20 URLs in parallel | `vyro scrape <u1> <u2>... --concurrency 8` | Parallel pool in one call |
| Interactive app, auth, JS-rendered UI, YouTube | `vyro_page` (`observe` -> `act`) | `@eN` compact wire refs (`since` delta sync avoids resending unchanged DOM) |
| Multi-step UI flow (open + click + type + extract) | `vyro_batch` | Up to 20 `vyro` / `vyro_page` steps in 1 round-trip |
| Tab / privacy / bookmark / setting change | `vyro` (`action: "tabs.navigate"`, etc.) | Direct IPC action, zero UI clicks |

---

## 3. MCP Tool Reference (~260-Token Schema)

### Tool 1: `vyro` — Browser Control
```json
{ "action": "tabs.navigate", "params": { "url": "https://example.com" } }
```
Common actions:
- **Tabs**: `tabs.list`, `tabs.getActiveId`, `tabs.create` (`{url, isPrivate, activate}`), `tabs.navigate` (`{url, tabId}`), `tabs.switch` (`{tabId}`), `tabs.close` (`{tabId}`), `tabs.back`, `tabs.forward`, `tabs.reload`
- **Privacy**: `privacy.stats`, `privacy.toggleGlobal` (`{enabled}`), `privacy.setException` (`{domain, paused}`), `privacy.ytDiagnostics`
- **Library**: `bookmarks.list`, `bookmarks.add`, `history.list`, `shortcuts.list`
- **System / Settings**: `settings.get`, `settings.update`, `system.status`

### Tool 2: `vyro_page` — Compact Page Perception & Action
1. **Observe** (get `@eN` refs in compact wire format):
   ```json
   { "op": "observe", "mode": "refs", "budget": 1200 }
   ```
   Modes: `refs` (interactive `@eN` elements), `text` (readable text), `yt` (YouTube player state), `full`.
   Delta sync on follow-up turns: pass `"since": "<hash>"` from the previous wire header to receive only changes.
2. **Act** on `@eN` ref:
   ```json
   { "op": "act", "kind": "click", "ref": "@e4" }
   ```
   `kind`: `click`, `type`, `fill`, `select`, `press`, `scroll`, `hover`, `wait`.
3. **Extract / Eval / Screenshot**:
   ```json
   { "op": "extract", "filter": "a[href]", "attr": "href", "limit": 20 }
   ```
   (`op: "eval"` requires `"confirm": true`.)

### Tool 3: `vyro_batch` — 20 Steps in 1 Call
```json
{
  "steps": [
    { "tool": "vyro", "action": "tabs.navigate", "params": { "url": "https://example.com" } },
    { "tool": "vyro_page", "op": "act", "kind": "wait", "ms": 800 },
    { "tool": "vyro_page", "op": "observe", "mode": "refs", "budget": 1000 }
  ],
  "stopOnError": true
}
```

---

## 4. Fast-Lane CLI Reference
```bash
node cli/vyro.mjs fetch https://example.com --dump md
node cli/vyro.mjs scrape https://a.com https://b.com --concurrency 8 --dump text
node cli/vyro.mjs status
node cli/vyro.mjs mcp
```
`--dump` options: `md`, `text`, `links`, `assets`, `original`.
SSRF protection blocks private/loopback IPs by default (override intentionally with `--allow-private`).

---

## 5. Minimal System Prompt Snippet (Copy for Any Model)
> You control VYRO Browser. Use `vyro fetch <url> --dump md` for static reading and `vyro_batch` + `vyro_page` (`op:"observe", mode:"refs"`) for live interactive pages. Pass `since` on repeat observations to save tokens. Never use `eval` unless `confirm:true` is required.
