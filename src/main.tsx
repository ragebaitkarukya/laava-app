import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { trackHitRegions } from './lib/desktop-shell';
import './index.css';
// Upright handwriting for the SlipPad card (OFL-1.1), bundled so it works offline.
import '@fontsource/patrick-hand';

// Desktop: tell the shell where the UI is, from outside React, so it keeps hearing from the page
// (and keeps the mouse passing through everywhere else) even if the interface itself stops.
trackHitRegions();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
