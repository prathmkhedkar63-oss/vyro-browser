# VYRO Browser Plugin

Low-token AI control for **VYRO Browser** (Electron + Fast-Lane CLI + `vyro-browser` 3-tool MCP).

## Included
- **Skill (`vyro-browser`)**: Teaches AI agents when to use Fast-Lane `vyro fetch`/`scrape` vs. live `vyro_page`/`vyro_batch` MCP tools (`@eN` refs + `since` delta sync).
- **Rule (`rules/AGENTS.md`)**: Keeps browser interactions token-minimal and safe.

## Prerequisites
- Global `vyro-browser` MCP server (`scripts/vyro-mcp.mjs`) configured in Antigravity MCP settings.
- Launch VYRO Desktop (`release/win-unpacked/VYRO.exe` or `launch-vyro-desktop.bat`) for live browser control (`~/.vyro-agent/session.json`).
