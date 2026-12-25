'use client';

import React, { useEffect } from 'react';
import KitchenOrders from './KitchenOrders';
import { KitchenTopbar } from './KitchenLayout';

// The Kitchen screen when the tablet is refreshed or restarted with no internet: the online orders
// saved on this tablet, and Start / Ready keep working. Goes back to the live screen by itself.
export default function OfflineKitchen() {
  useEffect(() => {
    let checking = false;
    const check = async () => {
      if (checking || !navigator.onLine) return;
      checking = true;
      try {
        const r = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout?.(5000) });
        if (r.ok) window.location.replace('/kitchen/orders');
      } catch { /* still no internet */ } finally { checking = false; }
    };
    check();
    const t = setInterval(check, 8000);
    window.addEventListener('online', check);
    return () => { clearInterval(t); window.removeEventListener('online', check); };
  }, []);

  return (
    <div className="kds-layout">
      <KitchenTopbar />
      <main className="kds-main"><KitchenOrders offlinePage /></main>
    </div>
  );
}
