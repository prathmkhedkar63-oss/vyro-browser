# VYRO Browser

Privacy-first **Prismatic Chrome** browser built with **Electron (Chromium)**, **React 19 + Vite**, and **Capacitor Android WebView**, designed in Google Stitch (`70% Liquid Chrome + 30% Holographic Prism`).

## Key Capabilities
- **Native YouTube Mode + DJ Audio Deck**: Preserves `youtube.com`, Google auth, comments, and playlists while filtering ad/tracker requests (`googlevideo.com` media chunks strictly preserved). Includes Web Audio 5-band EQ (`Flat` / `Warm` / `Bass+` / `Vocal`), speed (`0.75x–2.5x`), loudness boost (`100%–200%`), sleep timer, auto-queue, Floating Headphones Pill, and `144p` OLED Stealth Curtain.
- **3D Prismatic Chrome UI**: `.st-action-3d` moving gradient sheen, 3D coverflow/grid tab switcher with slide-to-delete & Undo snackbar, 3D Privacy Plasma Orb, Fire Sweep Panic Wipe (with persistent YouTube option), and `prefers-reduced-motion` safeguards.
- **Zero-Knowledge Vault & PDF Studio**: Local `PBKDF2` + `AES-256-GCM` encrypted Vault and `pdf-lib` PDF Studio (Scanner, Merge, Split, Compress, Img2PDF, Sign, Watermark, Scrub Metadata, Lock/Unlock, Dark Mode).
- **Android Hardware Integration**: `VyroAudioPlugin` (`AudioManager` focus, incoming call & `ACTION_AUDIO_BECOMING_NOISY` headphone disconnect auto-pause, `MediaSession` controls, and double-click volume track skip).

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
