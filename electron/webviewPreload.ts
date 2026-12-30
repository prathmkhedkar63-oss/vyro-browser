import { buildYouTubeShieldScript } from '../src/engine/youtubeShield';

// Runs inside rendered web tab views (isolated context)
function injectYouTubeShield(): void {
  try {
    const scriptText = buildYouTubeShieldScript();
    const fn = new Function(scriptText);
    fn();
  } catch {
    // Fallback if CSP forbids dynamic Function evaluation in web page world
  }
}

if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectYouTubeShield, { once: true });
  } else {
    injectYouTubeShield();
  }
}
