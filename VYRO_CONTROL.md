# VYRO Control API

Two ways to change the browser.

## 1. Instantly, in the app (no rebuild)
Type in the address bar, starting with `>`, and press Enter.

| Command | Does |
| --- | --- |
| `>theme accent #ff8800` | Accent color |
| `>theme background #000000` | Background color |
| `>theme glass 0.12` | Glass strength, 0 to 0.4 |
| `>theme blur 6` | Blur, 0 to 24 |
| `>theme glow 0` | Background glows, 0 to 2 |
| `>theme speed 0.5` | Animation duration: 0 off, 1 normal, 3 slow |
| `>set searchEngine brave` | duckduckgo, startpage, brave, google |
| `>set reducedMotionOverride reduce` | system, reduce, motion |
| `>set defaultSpeed 1.5` | 0.25 to 3 |
| `>set showFloatingTabBubble true` | Also: showFloatingHeadphones, backgroundAudioEnabled, doubleClickVolumeTrackSkip, preserveYoutubeOnWipe |
| `>open wikipedia.org` | Open in current tab |
| `>newtab`, `>closetab`, `>reopen` | Tabs |
| `>reset` | Default theme |
| `>help` | Short list |

Many changes in one line:

    >apply {"theme":{"accent":"#ff8800","blur":4},"settings":{"searchEngine":"brave"}}

## 2. For an AI: prompt to copy
> You control VYRO Browser. Reply with exactly one `>apply {...}` line. Allowed theme keys: accent, background (#rrggbb), glass (0-0.4), blur (0-24), glow (0-2), speed (0-3). Allowed settings: searchEngine, reducedMotionOverride, defaultSpeed, showFloatingHeadphones, showFloatingTabBubble, backgroundAudioEnabled. My request: ...

## 3. Permanent or bigger changes (rebuild)
- Default theme: `src/renderer/theme.json`
- Styles and animations: `src/renderer/styles/amoled.css`
- Commands: `src/engine/controlApi.ts`
- Layout: `src/renderer/App.tsx`, `src/renderer/components/`
- Do not change the ad blockers unless asked. Run `npm test` and `npm run build:mobile`.

## Safety
No network server is opened. Commands run only from the app's address bar, so websites cannot call them. Passwords, vault, wipe and update source cannot be changed by command.
