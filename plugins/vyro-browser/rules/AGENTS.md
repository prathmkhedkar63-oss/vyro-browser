# VYRO Browser Plugin Rules

When the user asks to browse, fetch, scrape, or automate web tasks with VYRO:
- Prefer `node c:\Users\prath.PRATHM\Downloads\VYRO\cli\vyro.mjs fetch <url> --dump md` for static pages before opening a live browser tab.
- For live VYRO desktop control, use `vyro_batch` in 1 round-trip with `kind: "findClick"` (`filter`/`text`) and large `scroll` (`dy: 3600`) whenever the target pattern is known, or `vyro_page` (`op: "observe", mode: "refs", query: "<intent>", budget: 400`) + `since` delta sync to minimize thinking + token latency.
