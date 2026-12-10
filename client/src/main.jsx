import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import App from './App.jsx';
import './style.css';

function SmoothScroll() {
  useEffect(() => {
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let lenis;

    function syncScrollPreference() {
      if (motionPreference.matches) {
        lenis?.destroy();
        lenis = undefined;
      } else if (!lenis) {
        lenis = new Lenis({ autoRaf: true });
      }
    }

    syncScrollPreference();
    motionPreference.addEventListener('change', syncScrollPreference);
    return () => {
      motionPreference.removeEventListener('change', syncScrollPreference);
      lenis?.destroy();
    };
  }, []);

  return null;
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <SmoothScroll />
    <App />
  </React.StrictMode>,
);