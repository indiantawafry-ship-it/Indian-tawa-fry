'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { BellRingIcon, MenuIcon } from 'lucide-react';
import Sidebar from '../../components/shared/Sidebar';
import { SocketProvider, useSocket } from '../../context/SocketContext';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from '@/lib/router';
import { isMyOrder } from '@/lib/my-order';
import DishReadyAlert from '../../components/shared/DishReadyAlert';
import BillRequestAlert from '../../components/shared/BillRequestAlert';
import OfflineSupport from '../../components/shared/OfflineSupport';

// Captain phone: the live orders every captain screen needs (ready badges, Serve list),
// kept up to date from the kitchen and the other captains.
const CaptainOrdersContext = createContext({ orders: [], loading: true, reload: () => {}, serveItems: async () => {} });
export const useCaptainOrders = () => useContext(CaptainOrdersContext);

const isOpen = (o) => !['completed', 'cancelled', 'awaiting'].includes(o.status);
// Dishes the kitchen made that are waiting to go to the table
export const readyDishes = (o) => o.items.filter(i => i.ready && !i.served);

function CaptainOrdersProvider({ children }) {
  const socket = useSocket();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const res = await axios.get('/api/orders?active=true');
      setOrders(res.data.filter(isOpen));
    } catch {
      toast.error('Could not load orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    if (!socket) return;
    const upsert = (o) => {
      if (!o?._id) return;
      setOrders(prev => (isOpen(o)
        ? (prev.some(x => x._id === o._id) ? prev.map(x => (x._id === o._id ? o : x)) : [o, ...prev])
        : prev.filter(x => x._id !== o._id)));
    };
    const withOrder = (p) => upsert(p?.order);
    const handlers = {
      'new-order': upsert,
      'order-updated': upsert,
      'order-status-updated': upsert,
      'items-ready': withOrder,
      'items-served': withOrder,
      'table-shifted': withOrder,
      'items-cancelled': reload,
      'table-updated': reload,
    };
    Object.entries(handlers).forEach(([e, fn]) => socket.on(e, fn));
    return () => Object.entries(handlers).forEach(([e, fn]) => socket.off(e, fn));
  }, [socket, reload]);

  // Mark dishes served (shown at once, put back if the server says no)
  const serveItems = useCallback(async (order, items) => {
    const ids = new Set(items.map(i => i._id));
    setOrders(prev => prev.map(o => (o._id === order._id ? { ...o, items: o.items.map(i => (ids.has(i._id) ? { ...i, served: true } : i)) } : o)));
    try {
      const res = await axios.post(`/api/orders/${order._id}/serve-items`, { itemIds: [...ids] });
      setOrders(prev => prev.map(o => (o._id === res.data._id ? res.data : o)));
      toast.success(items.length === 1 ? `${items[0].name} served` : `${items.length} dishes served`, { duration: 1800 });
    } catch (err) {
      reload();
      toast.error(err.response?.data?.message || 'Could not mark as served');
    }
  }, [reload]);

  return (
    <CaptainOrdersContext.Provider value={{ orders, loading, reload, serveItems }}>
      {children}
    </CaptainOrdersContext.Provider>
  );
}

function CaptainShell({ children }) {
  const { user } = useAuth();
  const { orders } = useCaptainOrders();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  // The bell counts this captain's own orders
  const readyCount = orders.filter(o => isMyOrder(o, user)).reduce((n, o) => n + readyDishes(o).length, 0);

  // Admin / manager opening Captain View: keep their usual sidebar, always open
  if (['admin', 'manager'].includes(user?.role)) {
    return (
      <div className="app-layout">
        <Sidebar role={user.role} />
        <div className="main-content"><OfflineSupport offlinePath="/offline-orders" label="Offline Orders" action="Keep taking orders" />{children}</div>
      </div>
    );
  }

  return (
    <div className="cap-layout">
      <Sidebar role="waiter" drawer open={menuOpen} onOpenChange={setMenuOpen} />
      <header className="cap-topbar">
        <button type="button" className="kds-menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu">
          <MenuIcon size={24} />
        </button>
        <div className="kds-brand">
          <span className="kds-title">Captain</span>
          <span className="kds-sub">{user?.name || ''}</span>
        </div>
        <button type="button" className={`cap-ready-btn ${readyCount ? 'has-ready' : ''}`} onClick={() => navigate('/waiter/orders')}
          aria-label={`${readyCount} dishes ready to serve`}>
          <BellRingIcon size={20} />
          <span>{readyCount ? `${readyCount} ready` : 'My Orders'}</span>
        </button>
      </header>
      <main className="cap-main"><OfflineSupport offlinePath="/offline-orders" label="Offline Orders" action="Keep taking orders" />{children}</main>
    </div>
  );
}

// The pages themselves are Next.js routes under src/app/waiter/*
export default function WaiterLayout({ children }) {
  return (
    <SocketProvider role="waiter">
      <DishReadyAlert />
      <BillRequestAlert />
      <CaptainOrdersProvider>
        <CaptainShell>{children}</CaptainShell>
      </CaptainOrdersProvider>
    </SocketProvider>
  );
}
