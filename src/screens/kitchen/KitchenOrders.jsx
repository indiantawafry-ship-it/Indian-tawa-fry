'use client';

import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { playChime, useSocket } from '../../context/SocketContext';
import { CheckIcon, ChefHatIcon, CircleCheckIcon, RefreshCwIcon } from 'lucide-react';
import { tableLabel } from '@/lib/tables';
import Loader from '../../components/shared/Loader';

// Kitchen tablet. Two taps per order: Start Cooking -> Ready. ("accepted" from older screens is
// treated as new.) Newest tickets, and orders a captain just added dishes to, are always on top.

const GROUP = { pending: 'new', accepted: 'new', preparing: 'cooking', ready: 'ready' };
const TABS = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New' },
  { key: 'cooking', label: 'Cooking' },
  { key: 'ready', label: 'Ready' },
];
const FRESH_MS = 10000; // how long a just-arrived ticket stays highlighted

const activityTime = (o) => Math.max(new Date(o.createdAt).getTime(), o.lastUpdatedByWaiter ? new Date(o.lastUpdatedByWaiter).getTime() : 0);
// Dishes a captain added in the latest round that the kitchen hasn't finished yet
const newAdditions = (o) => (o.batchCount > 1 && o.lastUpdatedByWaiter != null)
  ? o.items.filter(i => !i.served && !i.ready && i.batchNumber === o.batchCount)
  : [];
// New tickets and orders with new dishes first, then cooking, then ready; newest first inside each
const rank = (o) => (GROUP[o.status] === 'new' || newAdditions(o).length ? 0 : GROUP[o.status] === 'cooking' ? 1 : 2);
const sortOrders = (list) => [...list].sort((a, b) => rank(a) - rank(b) || activityTime(b) - activityTime(a));

function useElapsed(since) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const start = new Date(since).getTime();
    const tick = () => setSecs(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [since]);
  return secs;
}

function KitchenCard({ order, fresh, busy, onStatusChange, onToggleItem }) {
  const secs = useElapsed(order.createdAt);
  const mins = Math.floor(secs / 60);
  const timerLevel = mins >= 20 ? 'late' : mins >= 10 ? 'warn' : 'ok';
  // 7:05 under an hour, then 1h 12m
  const timer = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}:${String(secs % 60).padStart(2, '0')}`;
  const group = GROUP[order.status] || 'new';

  const added = newAdditions(order);
  const addedIds = new Set(added.map(i => i._id));
  const served = order.items.filter(i => i.served);
  const rest = order.items.filter(i => !i.served && !addedIds.has(i._id));
  const toServe = order.items.filter(i => !i.served);
  const readyCount = toServe.filter(i => i.ready).length;

  const extraTables = [...new Set(order.items.map(i => i.tableNumber).filter(n => n && n !== order.tableNumber))];
  const place = order.orderType === 'takeaway'
    ? `Parcel ${order.takeawayToken || `#${order.orderNumber}`}`
    : `T${[order.tableNumber, ...extraTables].map(tableLabel).join(' + T')}`;

  const updatedMins = order.lastUpdatedByWaiter ? Math.floor((Date.now() - new Date(order.lastUpdatedByWaiter).getTime()) / 60000) : null;

  const dish = (item, kind) => {
    const tappable = !item.served && Boolean(onToggleItem);
    return (
      <button
        type="button"
        key={item._id || `${item.name}-${item.batchNumber}`}
        className={`kds-dish ${kind} ${item.ready && !item.served ? 'is-ready' : ''}`}
        disabled={!tappable}
        aria-pressed={tappable ? Boolean(item.ready) : undefined}
        onClick={tappable ? () => onToggleItem(order, item) : undefined}
      >
        <span className="kds-qty">{item.quantity}</span>
        <span className="kds-dish-text">
          <span className="kds-dish-name">{item.name}</span>
          {item.tableNumber && item.tableNumber !== order.tableNumber && <span className="kds-tag kds-tag-table">for T{tableLabel(item.tableNumber)}</span>}
          {item.notes && <span className="kds-dish-note">{item.notes}</span>}
        </span>
        {tappable && <span className="kds-check" aria-hidden="true">{item.ready ? <CheckIcon size={20} strokeWidth={3} /> : null}</span>}
      </button>
    );
  };

  return (
    <article className={`kds-card g-${group} ${fresh ? 'is-fresh' : ''} ${timerLevel === 'late' && group !== 'ready' ? 'is-late' : ''}`}>
      <header className="kds-card-head">
        <div className="kds-card-top">
          <span className="kds-place">{place}</span>
          <span className={`kds-timer t-${timerLevel}`}>{timer}</span>
        </div>
        <div className="kds-card-meta">
          <span>#{order.orderNumber}</span>
          {order.waiterName && <span>· {order.waiterName}</span>}
          {order.customerCount > 0 && order.orderType !== 'takeaway' && <span>· {order.customerCount} guests</span>}
          <span className={`kds-pill p-${group}`}>{group === 'new' ? 'New' : group === 'cooking' ? 'Cooking' : 'Ready'}</span>
        </div>
        {order.shiftedFrom?.length > 0 && <div className="kds-card-note">Moved from T{order.shiftedFrom.map(tableLabel).join(', T')}</div>}
        {order.notes && <div className="kds-card-note">{order.notes}</div>}
      </header>

      <div className="kds-card-body">
        {added.length > 0 && (
          <div className="kds-section">
            <div className="kds-section-label added">
              + New dishes{updatedMins !== null ? ` · ${updatedMins < 1 ? 'just now' : `${updatedMins} min ago`}` : ''}
            </div>
            {added.map(i => dish(i, 'added'))}
          </div>
        )}
        {rest.length > 0 && (
          <div className="kds-section">
            {added.length > 0 && <div className="kds-section-label">Earlier dishes</div>}
            {rest.map(i => dish(i, 'normal'))}
          </div>
        )}
        {served.length > 0 && (
          <div className="kds-section">
            <div className="kds-section-label done">Served</div>
            {served.map(i => dish(i, 'served'))}
          </div>
        )}
      </div>

      <footer className="kds-card-foot">
        {group === 'new' && (
          <button type="button" className="kds-action a-start" disabled={busy} onClick={() => onStatusChange(order, 'preparing')}>
            <ChefHatIcon size={22} /> Start Cooking
          </button>
        )}
        {group === 'cooking' && (
          <button type="button" className="kds-action a-ready" disabled={busy} onClick={() => onStatusChange(order, 'ready')}>
            <CheckIcon size={22} strokeWidth={3} /> Ready{toServe.length > 1 ? ` (${readyCount}/${toServe.length})` : ''}
          </button>
        )}
        {group === 'ready' && <div className="kds-waiting">Ready · waiting for captain</div>}
      </footer>
    </article>
  );
}

// One card per order, even if the same order arrives twice (socket reconnect, reload race...).
const uniqueById = (list) => {
  const seen = new Set();
  return list.filter(o => (seen.has(o._id) ? false : seen.add(o._id)));
};
const isOpen = (o) => !['completed', 'cancelled', 'served', 'awaiting'].includes(o.status);

export default function KitchenOrders() {
  const [rawOrders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [kitchenMode, setKitchenMode] = useState('');
  const [fresh, setFresh] = useState({});
  const [busy, setBusy] = useState({});
  const socket = useSocket();
  const freshTimers = useRef({});
  const orders = sortOrders(uniqueById(rawOrders));

  const markFresh = (id) => {
    setFresh(f => ({ ...f, [id]: true }));
    clearTimeout(freshTimers.current[id]);
    freshTimers.current[id] = setTimeout(() => setFresh(f => { const n = { ...f }; delete n[id]; return n; }), FRESH_MS);
  };
  useEffect(() => () => Object.values(freshTimers.current).forEach(clearTimeout), []);

  // Settings -> Kitchen Mode: in Thermal Printer mode this screen is optional
  useEffect(() => {
    const check = () => axios.get('/api/kitchen-mode').then(r => setKitchenMode(r.data.mode)).catch(() => {});
    check();
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
  }, []);

  const load = async () => {
    try {
      const res = await axios.get('/api/orders?active=true');
      setOrders(uniqueById(res.data.filter(isOpen)));
    } catch {
      toast.error('Could not load orders. Check the connection.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!socket) return;

    socket.on('new-order', (order) => {
      if (order.status === 'awaiting') return;
      setOrders(prev => [order, ...prev.filter(o => o._id !== order._id)]);
      markFresh(order._id);
      toast.success(`New KOT · ${order.orderType === 'takeaway' ? 'Parcel' : `T${tableLabel(order.tableNumber)}`} · #${order.orderNumber}`, { duration: 6000 });
    });

    socket.on('order-updated', (updated) => {
      if (updated.status === 'awaiting') return;
      // A served order that gets new items comes back to the kitchen as "preparing"
      setOrders(prev => {
        if (!isOpen(updated)) return prev.filter(o => o._id !== updated._id);
        return prev.some(o => o._id === updated._id)
          ? prev.map(o => (o._id === updated._id ? updated : o))
          : [updated, ...prev];
      });
      const added = updated.items.filter(i => !i.served && i.batchNumber === updated.batchCount && updated.batchCount > 1).length;
      if (added > 0) {
        markFresh(updated._id);
        toast(`T${tableLabel(updated.tableNumber)} · #${updated.orderNumber}: ${added} new dish${added > 1 ? 'es' : ''}`, {
          duration: 8000, style: { background: '#FFFBEB', border: '2px solid #F6AD55', fontWeight: 700 },
        });
      }
    });

    // A dish ticked Ready (here or on another kitchen screen)
    socket.on('items-ready', ({ order: updated }) => {
      if (!updated) return;
      setOrders(prev => prev.map(o => (o._id === updated._id ? updated : o)));
    });

    // Guests moved to another table: same order, only the table changes
    socket.on('table-shifted', ({ order: updated, from, to }) => {
      if (!updated) return;
      setOrders(prev => prev.map(o => (o._id === updated._id ? updated : o)));
      toast(`T${tableLabel(from)} moved to T${tableLabel(to)}`, { duration: 8000 });
    });

    socket.on('order-status-updated', (updated) => {
      setOrders(prev => (isOpen(updated) ? prev.map(o => (o._id === updated._id ? updated : o)) : prev.filter(o => o._id !== updated._id)));
    });

    // A waiter / admin cancelled dishes: stop making them
    socket.on('items-cancelled', (c) => {
      playChime();
      const place = c.tableNumber ? `T${tableLabel(c.tableNumber)}` : (c.takeawayToken || 'Parcel');
      const what = c.wholeOrder ? `Order #${c.orderNumber} cancelled` : c.items.map(i => `${i.quantity} × ${i.name}`).join(', ') + ' cancelled';
      toast(`${place}: ${what}`, {
        id: `cancel-${c.orderId}-${Date.now()}`, duration: 15000,
        style: { background: '#FFF5F5', border: '2px solid #E53E3E', color: '#9B2C2C', fontWeight: 800, fontSize: 16 },
      });
    });

    return () => {
      ['new-order', 'order-updated', 'order-status-updated', 'items-cancelled', 'items-ready', 'table-shifted'].forEach(e => socket.off(e));
    };
  }, [socket]);

  // Tap a dish: tick / untick it Ready (shown at once, undone if the server says no)
  const toggleItem = async (order, item) => {
    const ready = !item.ready;
    const setReady = (value) => setOrders(prev => prev.map(o => (o._id === order._id
      ? { ...o, items: o.items.map(i => (i._id === item._id ? { ...i, ready: value } : i)) }
      : o)));
    setReady(ready);
    try {
      const res = await axios.post(`/api/orders/${order._id}/items-ready`, { itemIds: [item._id], ready });
      setOrders(prev => prev.map(o => (o._id === res.data._id ? res.data : o)));
    } catch (err) {
      setReady(item.ready);
      toast.error(err.response?.data?.message || 'Could not update the dish');
    }
  };

  // One tap moves the order on; the card updates at once from the server's answer
  const updateStatus = async (order, status) => {
    setBusy(b => ({ ...b, [order._id]: true }));
    try {
      const res = await axios.put(`/api/orders/${order._id}/status`, { status });
      setOrders(prev => (isOpen(res.data) ? prev.map(o => (o._id === res.data._id ? res.data : o)) : prev.filter(o => o._id !== res.data._id)));
      toast.success(status === 'preparing' ? 'Cooking started' : 'Marked ready', { duration: 1500 });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update the order');
    } finally {
      setBusy(b => { const n = { ...b }; delete n[order._id]; return n; });
    }
  };

  const counts = { all: orders.length, new: 0, cooking: 0, ready: 0 };
  orders.forEach(o => { counts[GROUP[o.status] || 'new']++; });
  const shown = tab === 'all' ? orders : orders.filter(o => (GROUP[o.status] || 'new') === tab);

  return (
    <div className="kds-page">
      <div className="kds-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={`kds-tab tab-${t.key} ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
            {t.label}<span className="kds-count">{counts[t.key]}</span>
          </button>
        ))}
        <button type="button" className="kds-refresh" onClick={load} aria-label="Refresh orders">
          <RefreshCwIcon size={22} />
        </button>
      </div>

      {kitchenMode === 'printer' && (
        <div role="status" className="kds-banner">KOTs are printing on the kitchen printer. This screen still shows every order.</div>
      )}

      {loading ? (
        <Loader label="Loading orders…" />
      ) : shown.length === 0 ? (
        <div className="kds-empty">
          <CircleCheckIcon size={72} strokeWidth={1.4} />
          <h2>{orders.length === 0 ? 'No orders right now' : `Nothing in ${TABS.find(t => t.key === tab).label}`}</h2>
          <p>New KOTs from the captains appear here at the top.</p>
        </div>
      ) : (
        <div className="kds-grid">
          {shown.map(order => (
            <KitchenCard key={order._id} order={order} fresh={Boolean(fresh[order._id])} busy={Boolean(busy[order._id])}
              onStatusChange={updateStatus} onToggleItem={toggleItem} />
          ))}
        </div>
      )}
    </div>
  );
}
