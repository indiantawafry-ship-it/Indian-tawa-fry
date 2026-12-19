'use client';

import { useEffect, useState } from 'react';

// Is the POS server really reachable? The browser's own flag only knows about Wi-Fi: with Wi-Fi
// connected but the internet down it still says "online". So we also ask the server (quick
// health check) every 15 s, and right away when the browser says the network changed.
export function useServerOnline(intervalMs = 15000) {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      if (!navigator.onLine) { if (alive) setOnline(false); return; }
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      try {
        const r = await fetch('/api/health', { cache: 'no-store', signal: ctrl.signal });
        if (alive) setOnline(r.ok);
      } catch {
        if (alive) setOnline(false);
      } finally {
        clearTimeout(t);
      }
    };
    check();
    const id = setInterval(check, intervalMs);
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    return () => { alive = false; clearInterval(id); window.removeEventListener('online', check); window.removeEventListener('offline', check); };
  }, [intervalMs]);
  return online;
}
