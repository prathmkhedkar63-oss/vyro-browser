# VYRO Browser

Privacy-first **Prismatic Chrome** browser built with **Electron (Chromium)**, **React 19 + Vite**, and **Capacitor Android WebView**, designed in Google Stitch (`70% Liquid Chrome + 30% Holographic Prism`).

## Key Capabilities
- **Native YouTube Mode + DJ Audio Deck**: Preserves `youtube.com`, Google auth, comments, and playlists while filtering ad/tracker requests (`googlevideo.com` media chunks strictly preserved). Includes Web Audio 5-band EQ (`Flat` / `Warm` / `Bass+` / `Vocal`), speed (`0.75x–2.5x`), loudness boost (`100%–200%`), sleep timer, auto-queue, Floating Headphones Pill, and `144p` OLED Stealth Curtain.
- **3D Prismatic Chrome UI**: `.st-action-3d` moving gradient sheen, 3D coverflow/grid tab switcher with slide-to-delete & Undo snackbar, 3D Privacy Plasma Orb, Fire Sweep Panic Wipe (with persistent YouTube option), and `prefers-reduced-motion` safeguards.
- **Browser workflows**: Personal/work/custom workspaces, searchable vertical tab list, desktop split view, recent-site shortcuts, keyboard navigation, and opt-in restoration of non-private desktop tabs.
- **Accessible appearance**: Four runtime accent presets, compact/comfortable density, high-contrast surfaces, and reduced-motion controls.
- **Desktop downloads**: Progress tracking with pause/resume/cancel, duplicate-safe filenames, and reveal-in-folder actions; private-window downloads are not added to browser history.
- **Reading & translation**: Reader mode and an explicit Google Translate handoff that opens the page in a separate tab.
- **Zero-Knowledge Vault & PDF Studio**: Local `PBKDF2` + `AES-256-GCM` encrypted Vault and `pdf-lib` PDF Studio (Scanner, Merge, Split, Compress, Img2PDF, Sign, Watermark, Scrub Metadata, Lock/Unlock, Dark Mode).
- **Android Hardware Integration**: `VyroAudioPlugin` (`AudioManager` focus, incoming call & `ACTION_AUDIO_BECOMING_NOISY` headphone disconnect auto-pause, `MediaSession` controls, and double-click volume track skip).
- **Android browser features**: Native downloads with progress, per-site camera/microphone/location permissions, offline page archives, home-screen shortcuts, and bookmark/history backup import/export.
- **Lantern companion**: Opens the official Lantern app on Windows or Android. VYRO does not embed Lantern's GPL-licensed code or manage its VPN service; install and connect through Lantern itself.

## Lantern VPN
- In **Settings → Lantern VPN**, open or install the official companion app. On Android, approve its system VPN prompt there; Android permits only one active VPN service at a time.
- Lantern's free service has a daily data allowance. Unlimited bandwidth is part of its paid Pro plan; a self-hosted Lantern server also requires you to pay for hosting and bandwidth. VYRO cannot provide free unlimited VPN service.
- When Lantern's system VPN is connected, browser traffic follows the device VPN. VYRO does not display a connected state because the companion app does not expose a verified status API to VYRO.
- References: [Lantern source](https://github.com/getlantern/lantern), [pricing](https://lantern.io/pricing), [downloads](https://lantern.io/download).

## Android APK
- [Download the v1.8.0 APK](artifacts/VYRO-v1.8.0.apk) from the `main` branch. This is a debug-signed build, not a Play Store release.

## Quick Launch on Windows PC (Without Android Device)
- **Mobile APK Inspector on PC**: Double-click [`launch-vyro-mobile-preview.bat`](launch-vyro-mobile-preview.bat) — auto-rebuilds `dist-mobile` if updated and opens the frameless phone shell with top **Refresh / Update & Refresh**, **Minimize**, and **Close** controls.
- **Full Desktop Browser**: Double-click [`launch-vyro-desktop.bat`](launch-vyro-desktop.bat).

## Development & Verification
```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
npm run android:apk
```
