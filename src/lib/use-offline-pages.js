'use client';

import { useEffect } from 'react';

const REFRESH_MS = 30 * 60 * 1000;

// Keep the offline screens saved on this device, and tell it which one is its own
// (`offlinePath`: Offline Billing on the PC, Offline Orders on a phone, Offline Kitchen on the tablet)
export function useOfflinePages(offlinePath) {
  useEffect(() => {
    // Only the real (built) app; the development server changes its files all the time
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return undefined;
    let reg = null;
    const refresh = () => {
      if (!navigator.onLine) return;
      const sw = reg?.active || navigator.serviceWorker.controller;
      sw?.postMessage('precache');
      sw?.postMessage({ offlineHome: offlinePath });
    };
    // Do not wait for register(): after the app was closed suddenly its update check can hang, while the
    // saved copy already on this device is ready and must still be told which screen is its own
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    navigator.serviceWorker.ready.then((r) => { reg = r; refresh(); });
    const t = setInterval(refresh, REFRESH_MS);
    window.addEventListener('online', refresh);
    // An updated service worker took over: tell it as well (the old one may not know this screen)
    navigator.serviceWorker.addEventListener('controllerchange', refresh);
    return () => { clearInterval(t); window.removeEventListener('online', refresh); navigator.serviceWorker.removeEventListener('controllerchange', refresh); };
  }, [offlinePath]);
}
