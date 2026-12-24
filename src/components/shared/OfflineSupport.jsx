'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { CloudOffIcon } from 'lucide-react';
import { refreshOfflineData, saveLiveOrders, syncPendingBills } from '@/lib/offline-store';
import { useServerOnline } from '@/lib/use-online';
import { useSocket } from '../../context/SocketContext';

const REFRESH_MS = 30 * 60 * 1000;   // menu, prices, offline pages
const ORDERS_MS = 60 * 1000;          // safety net for the running-orders copy
const ORDER_EVENTS = ['new-order', 'order-updated', 'order-status-updated', 'items-ready', 'items-served',
  'items-cancelled', 'table-shifted', 'bill-created', 'table-updated'];

// Staff screens: keep this device ready for the offline screens (saved pages, menu, prices, and a
// copy of every running order, refreshed on each change), upload offline bills when the internet
// is back, and show a banner pointing to the offline screen when it is down.
// offlinePath: Offline Billing (manager PC) or Offline Orders (captain phone)
export default function OfflineSupport({ offlinePath = '/offline-billing', label = 'Offline Billing', action = 'Keep billing' }) {
  const pathname = usePathname();
  const online = useServerOnline(30000);
  const socket = useSocket();
  const pending = useRef(null);

  // Copy of the running orders: on every order change (a moment later, to group bursts)
  useEffect(() => {
    const save = () => {
      clearTimeout(pending.current);
      pending.current = setTimeout(() => { if (navigator.onLine) saveLiveOrders(); }, 1500);
    };
    save();
    const t = setInterval(() => { if (navigator.onLine) saveLiveOrders(); }, ORDERS_MS);
    if (socket) ORDER_EVENTS.forEach(e => socket.on(e, save));
    return () => {
      clearInterval(t);
      clearTimeout(pending.current);
      if (socket) ORDER_EVENTS.forEach(e => socket.off(e, save));
    };
  }, [socket]);

  useEffect(() => {
    // Only the real (built) app; the development server changes its files all the time
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return undefined;
    let reg = null;
    const refresh = () => {
      if (!navigator.onLine) return;
      refreshOfflineData();
      syncPendingBills().catch(() => {});
      const sw = reg?.active || navigator.serviceWorker.controller;
      sw?.postMessage('precache');
      sw?.postMessage({ offlineHome: offlinePath }); // a phone opens Offline Orders, the PC Offline Billing
    };
    navigator.serviceWorker.register('/sw.js').then((r) => { reg = r; refresh(); }).catch(() => {});
    const t = setInterval(refresh, REFRESH_MS);
    window.addEventListener('online', refresh);
    return () => { clearInterval(t); window.removeEventListener('online', refresh); };
  }, [offlinePath]);

  if (online || pathname === offlinePath) return null;
  return (
    <div className="ob-banner" role="status">
      <CloudOffIcon size={18} />
      <span>No internet. {action} with {label}.</span>
      {/* a full page load, so the saved offline page opens */}
      <a href={offlinePath}>Open {label}</a>
    </div>
  );
}
