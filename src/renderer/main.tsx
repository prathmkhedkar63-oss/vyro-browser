import React from 'react';
import { createRoot } from 'react-dom/client';
import '../global.d';
import { initVyroBridge } from '../bridge/vyroBridge';
import { applyTheme } from '../engine/controlApi';
import './styles/obsidianPrecision.css';
import { App } from './App';

initVyroBridge();
applyTheme();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
