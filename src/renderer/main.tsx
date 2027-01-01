import React from 'react';
import { createRoot } from 'react-dom/client';
import '../global.d';
import { initVyroBridge } from '../bridge/vyroBridge';
import { applyVyroThemeTokens } from '../engine/vyroControlApi';
import './styles/iosLiquidGlass.css';
import './styles/amoled.css';
import { applyTheme } from '../engine/controlApi';

applyTheme();
import { App } from './App';

initVyroBridge();
applyVyroThemeTokens();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
