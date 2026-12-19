'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { CloudOffIcon } from 'lucide-react';
import { refreshOfflineData, syncPendingBills } from '@/lib/offline-store';
import { useServerOnline } from '@/lib/use-online';

const OFFLINE_PAGE = '/admin/offline-billing';
const REFRESH_MS = 30 * 60 * 1000;

// Admin / manager screens: get the PC ready for Offline Billing (saved page, menu, prices) and
// upload offline bills when the internet is back. With no internet, a banner points to it.
export default function OfflineSupport() {
  const pathname = usePathname();
  const online = useServerOnline(30000);

  useEffect(() => {
    // Only the real (built) app; the development server changes its files all the time
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return undefined;
    let reg = null;
    const refresh = () => {
      if (!navigator.onLine) return;
      refreshOfflineData();
      syncPendingBills().catch(() => {});
      (reg?.active || navigator.serviceWorker.controller)?.postMessage('precache');
    };
    navigator.serviceWorker.register('/sw.js').then((r) => { reg = r; refresh(); }).catch(() => {});
    const t = setInterval(refresh, REFRESH_MS);
    window.addEventListener('online', refresh);
    return () => { clearInterval(t); window.removeEventListener('online', refresh); };
  }, []);

  if (online || pathname === OFFLINE_PAGE) return null;
  return (
    <div className="ob-banner" role="status">
      <CloudOffIcon size={18} />
      <span>No internet. Keep billing with Offline Billing.</span>
      {/* a full page load, so the saved offline page opens */}
      <a href={OFFLINE_PAGE}>Open Offline Billing</a>
    </div>
  );
}
