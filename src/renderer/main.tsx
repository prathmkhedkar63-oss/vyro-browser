import React from 'react';
import { createRoot } from 'react-dom/client';
import '../global.d';
import { initVyroBridge } from '../bridge/vyroBridge';
import './styles/prismatic.css';
import { App } from './App';

initVyroBridge();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
