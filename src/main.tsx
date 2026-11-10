import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
// Upright handwriting for the SlipPad card (OFL-1.1), bundled so it works offline.
import '@fontsource/patrick-hand';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
