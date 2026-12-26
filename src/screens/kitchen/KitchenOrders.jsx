'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { playChime, useSocket } from '../../context/SocketContext';
import { CheckIcon, ChefHatIcon, CircleCheckIcon, CloudOffIcon, RefreshCwIcon } from 'lucide-react';
import { tableLabel } from '@/lib/tables';
import Loader from '../../components/shared/Loader';
import { useServerOnline } from '@/lib/use-online';
import { addTaps, confirmTaps, dropOrder, nextRequest, withTaps } from '@/lib/kitchen-taps';
import { getKitchenOrders, getKitchenTaps, saveKitchenOrders, saveKitchenTaps } from '@/lib/offline-store';

// Kitchen tablet. Every dish moves on its own:
//   New (not started) --Start--> Cooking --tick--> Ready --captain serves--> gone
// A card per order on each tab, showing only that tab's dishes. A table that orders again comes
// back to New with just the added dishes, plus a short line of what it was already served.

const TABS = [
  { key: 'new', label: 'New' },
  { key: 'cooking', label: 'Cooking' },
  { key: 'ready', label: 'Ready' },
];
const REQUEST_MS = 8000;  // no answer by then: treat it as no internet
const RETRY_MS = 5000;    // taps not sent yet
const POLL_MS = 60000;    // safety net next to the live updates
const FRESH_MS = 10000; // how long a just-arrived ticket stays highlighted

// Time of the saved orders; with the date when they are not from today
const asOf = (iso) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}, ${time}`;
};

// "started" is null until its SQL is run: then dishes of an order the kitchen started count as started
const isStarted = (o, i) => (i.started ?? (i.ready || !['pending', 'accepted'].includes(o.status)));
const stageOf = (o, i) => (i.served ? 'served' : i.ready ? 'ready' : isStarted(o, i) ? 'cooking' : 'new');
const dishesIn = (o, stage) => o.items.filter(i => stageOf(o, i) === stage);
const tabsOf = (o) => TABS.map(t => t.key).filter(k => dishesIn(o, k).length > 0);
const activityTime = (o) => Math.max(new Date(o.createdAt).getTime(), o.lastUpdatedByWaiter ? new Date(o.lastUpdatedByWaiter).getTime() : 0);
const sortOrders = (list) => [...list].sort((a, b) => activityTime(b) - activityTime(a));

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

function KitchenCard({ order, view, fresh, onStart, onReady, onToggleReady }) {
  // A repeat order's timer counts from when the dishes were added
  const since = view === 'new' && order.lastUpdatedByWaiter ? order.lastUpdatedByWaiter : order.createdAt;
  const secs = useElapsed(since);
  const mins = Math.floor(secs / 60);
  const timerLevel = mins >= 20 ? 'late' : mins >= 10 ? 'warn' : 'ok';
  const timer = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}:${String(secs % 60).padStart(2, '0')}`;

  const dishes = dishesIn(order, view);
  const served = dishesIn(order, 'served');
  const repeat = view === 'new' && order.items.some(i => stageOf(order, i) !== 'new');
  // New: dishes of this table already started; Ready: dishes still cooking
  const elsewhere = view === 'new' ? dishesIn(order, 'cooking').length + dishesIn(order, 'ready').length
    : view === 'ready' ? dishesIn(order, 'cooking').length + dishesIn(order, 'new').length : 0;

  const extraTables = [...new Set(order.items.map(i => i.tableNumber).filter(n => n && n !== order.tableNumber))];
  const place = order.orderType === 'takeaway'
    ? `Parcel ${order.takeawayToken || `#${order.orderNumber}`}`
    : `${[order.tableNumber, ...extraTables].map(tableLabel).join(' + ')}`;

  const dishRow = (item) => {
    const text = (
      <span className="kds-dish-text">
        <span className="kds-dish-name">{item.name}</span>
        {item.tableNumber && item.tableNumber !== order.tableNumber && <span className="kds-tag kds-tag-table">for {tableLabel(item.tableNumber)}</span>}
        {item.notes && <span className="kds-dish-note">{item.notes}</span>}
      </span>
    );
    if (view === 'new') {
      // New: each dish has its own Start button
      return (
        <div key={item._id} className={`kds-dish ${repeat ? 'added' : ''}`}>
          <span className="kds-qty">{item.quantity}</span>
          {text}
          <button type="button" className="kds-start-one" onClick={() => onStart(order, [item])}>Start</button>
        </div>
      );
    }
    // Cooking: tap when done. Ready: tap to undo.
    const ready = view === 'ready';
    return (
      <button type="button" key={item._id} className={`kds-dish ${ready ? 'is-ready' : ''}`} aria-pressed={ready}
        onClick={() => onToggleReady(order, item, !ready)}>
        <span className="kds-qty">{item.quantity}</span>
        {text}
        <span className="kds-check" aria-hidden="true">{ready ? <CheckIcon size={20} strokeWidth={3} /> : null}</span>
      </button>
    );
  };

  return (
    <article className={`kds-card g-${view} ${fresh && view === 'new' ? 'is-fresh' : ''} ${timerLevel === 'late' && view !== 'ready' ? 'is-late' : ''}`}>
      <header className="kds-card-head">
        <div className="kds-card-top">
          <span className="kds-place">{place}</span>
          <span className={`kds-timer t-${timerLevel}`}>{timer}</span>
        </div>
        <div className="kds-card-meta">
          <span>#{order.orderNumber}</span>
          {order.waiterName && <span>· {order.waiterName}</span>}
          {order.customerCount > 0 && order.orderType !== 'takeaway' && <span>· {order.customerCount} guests</span>}
          <span className={`kds-pill p-${view}`}>{view === 'new' ? (repeat ? 'Added' : 'New') : view === 'cooking' ? 'Cooking' : 'Ready'}</span>
        </div>
        {order.shiftedFrom?.length > 0 && <div className="kds-card-note">Moved from {order.shiftedFrom.map(tableLabel).join(', ')}</div>}
        {order.notes && <div className="kds-card-note">{order.notes}</div>}
      </header>

      <div className="kds-card-body">
        {repeat && <div className="kds-section-label added">+ Added dishes · cook these</div>}
        {view === 'cooking' && <div className="kds-section-label">Tap a dish when it is ready</div>}
        {dishes.map(dishRow)}
        {elsewhere > 0 && view === 'new' && <div className="kds-served-line kds-also"><span className="kds-served-tag">In kitchen</span>{elsewhere} dish{elsewhere > 1 ? 'es' : ''} already cooking / ready</div>}
        {served.length > 0 && view !== 'ready' && (
          <div className="kds-served-line">
            <span className="kds-served-tag">Served</span>
            {served.map(i => `${i.quantity} ${i.name}`).join(' · ')}
          </div>
        )}
      </div>

      <footer className="kds-card-foot">
        {view === 'new' && (
          <button type="button" className="kds-action a-start" onClick={() => onStart(order, null)}>
            <ChefHatIcon size={22} /> Start Cooking{dishes.length > 1 ? ` (${dishes.length})` : ''}
          </button>
        )}
        {view === 'cooking' && (
          <button type="button" className="kds-action a-ready" onClick={() => onReady(order, dishes)}>
            <CheckIcon size={22} strokeWidth={3} /> All Ready{dishes.length > 1 ? ` (${dishes.length})` : ''}
          </button>
        )}
        {view === 'ready' && (
          <div className="kds-waiting">{elsewhere > 0 ? `Waiting for captain · ${elsewhere} still cooking` : 'Waiting for captain'}</div>
        )}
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

export default function KitchenOrders({ offlinePage = false }) {
  const [rawOrders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('new');
  const [fresh, setFresh] = useState({});
  const socket = useSocket();
  const freshTimers = useRef({});
  // No internet: the orders stay (a copy is kept on this tablet) and taps are sent when it is back
  const serverOnline = useServerOnline();
  const online = serverOnline && !offlinePage;
  const [taps, setTapsState] = useState({});
  const tapsRef = useRef({});
  const tapsLoaded = useRef(null);
  const sending = useRef(false);
  const hasOrders = useRef(false);         // orders on screen, live or saved
  const [syncedAt, setSyncedAt] = useState(null); // when these orders were last known to be right
  const loadedOnce = useRef(false);
  const heard = useRef(null);              // rounds of dishes the bell has rung for (null = nothing loaded yet)
  const orders = sortOrders(uniqueById(rawOrders)).map(o => withTaps(o, taps));

  const markFresh = (id) => {
    setFresh(f => ({ ...f, [id]: true }));
    clearTimeout(freshTimers.current[id]);
    freshTimers.current[id] = setTimeout(() => setFresh(f => { const n = { ...f }; delete n[id]; return n; }), FRESH_MS);
  };
  useEffect(() => () => Object.values(freshTimers.current).forEach(clearTimeout), []);

  // The bell rings once for every new order and every added round of dishes, also when it only
  // came with a refresh (live updates were cut). Orders already there when the screen opens are silent.
  const ringForNew = useCallback((list, opening = false) => {
    const rounds = list.map(o => `${o._id}:${o.batchCount || 1}`);
    const isNew = rounds.some(r => !heard.current?.has(r));
    heard.current = new Set([...(heard.current || []), ...rounds]);
    if (isNew && !opening) playChime();
  }, []);

  const setTaps = useCallback((next) => {
    tapsRef.current = next;
    setTapsState(next);
    saveKitchenTaps(next).catch(() => {});
  }, []);

  // Show the copy saved on this tablet
  const showSaved = useCallback(async () => {
    const saved = await getKitchenOrders().catch(() => null);
    if (hasOrders.current) return true; // the live ones came first
    if (!saved?.at) return false;
    hasOrders.current = true;
    setOrders(uniqueById(saved.orders));
    setSyncedAt(saved.at);
    return true;
  }, []);

  const load = useCallback(async () => {
    if (offlinePage) { await showSaved(); setLoading(false); return; }
    try {
      const res = await axios.get('/api/orders?active=true', { timeout: REQUEST_MS });
      hasOrders.current = true;
      const open = uniqueById(res.data.filter(isOpen));
      ringForNew(open.filter(o => o.items.some(i => !i.served)), !loadedOnce.current);
      loadedOnce.current = true;
      setOrders(open);
      setSyncedAt(new Date().toISOString());
    } catch {
      // Orders already on screen stay; a screen just opened shows the saved ones
      const have = hasOrders.current || await showSaved();
      if (!have) toast.error('Could not load orders. Check the connection.', { id: 'kitchen-load' });
    } finally {
      setLoading(false);
    }
  }, [offlinePage, showSaved, ringForNew]);

  // Keep the saved copy the same as the screen
  useEffect(() => { if (syncedAt && !offlinePage) saveKitchenOrders(syncedAt, rawOrders).catch(() => {}); }, [rawOrders, syncedAt, offlinePage]);

  // Send the waiting taps, one request at a time. No answer: they wait here for the internet.
  const sendTaps = useCallback(async () => {
    if (offlinePage || sending.current) return;
    sending.current = true;
    try {
      await tapsLoaded.current;
      for (let req = nextRequest(tapsRef.current); req; req = nextRequest(tapsRef.current)) {
        const { orderId, kind, value, itemIds } = req;
        try {
          const res = await axios.post(`/api/orders/${orderId}/${kind === 'started' ? 'start-items' : 'items-ready'}`,
            kind === 'started' ? { itemIds } : { itemIds, ready: value }, { timeout: REQUEST_MS });
          const o = res.data;
          setOrders(prev => (isOpen(o) && o.items.some(i => !i.served)
            ? prev.map(x => (x._id === o._id ? o : x))
            : prev.filter(x => x._id !== o._id)));
          setTaps(confirmTaps(tapsRef.current, req));
        } catch (err) {
          const status = err.response?.status;
          if (!status || status >= 500 || [401, 408, 429].includes(status)) return; // try again later
          // Billed, closed or cancelled meanwhile: the POS is right
          setTaps(dropOrder(tapsRef.current, orderId));
          toast.error(err.response.data?.message || 'Could not update the dish');
          load();
        }
      }
    } finally {
      sending.current = false;
    }
  }, [load, offlinePage, setTaps]);

  // Start: taps kept from before, then the orders
  useEffect(() => {
    tapsLoaded.current = getKitchenTaps().then(saved => {
      if (Object.keys(saved).length) setTaps({ ...saved, ...tapsRef.current });
    }).catch(() => {});
    // Slow internet: the saved orders are better than a spinner
    const slow = setTimeout(() => { if (!hasOrders.current) showSaved().then(ok => ok && setLoading(false)); }, 2500);
    load().finally(() => clearTimeout(slow));
    return () => clearTimeout(slow);
  }, [load, setTaps, showSaved]);

  // Taps waiting (even a cut too short to be noticed): try again every few seconds
  const waiting = Object.keys(taps).length > 0;
  useEffect(() => {
    if (!waiting || offlinePage) return undefined;
    const t = setInterval(sendTaps, RETRY_MS);
    return () => clearInterval(t);
  }, [waiting, offlinePage, sendTaps]);

  // Internet there (or back): send the taps, then get what was missed; also every minute
  useEffect(() => {
    if (!online) return undefined;
    const sync = () => sendTaps().then(load);
    sync();
    const t = setInterval(sync, POLL_MS);
    return () => clearInterval(t);
  }, [online, sendTaps, load]);

  useEffect(() => {
    if (!socket) return;

    socket.on('new-order', (order) => {
      if (order.status === 'awaiting') return;
      setOrders(prev => [order, ...prev.filter(o => o._id !== order._id)]);
      markFresh(order._id);
      ringForNew([order]);
      toast.success(`New order · ${order.orderType === 'takeaway' ? 'Parcel' : `${tableLabel(order.tableNumber)}`} · #${order.orderNumber}`, { duration: 6000 });
    });

    socket.on('order-updated', (updated) => {
      if (updated.status === 'awaiting') return;
      // Added dishes come back as New (the order itself goes back to "pending")
      setOrders(prev => {
        if (!isOpen(updated)) return prev.filter(o => o._id !== updated._id);
        return prev.some(o => o._id === updated._id)
          ? prev.map(o => (o._id === updated._id ? updated : o))
          : [updated, ...prev];
      });
      const added = updated.items.filter(i => !i.served && i.batchNumber === updated.batchCount && updated.batchCount > 1).length;
      if (added > 0) {
        markFresh(updated._id);
        ringForNew([updated]);
        toast(`${tableLabel(updated.tableNumber)} · #${updated.orderNumber}: ${added} new dish${added > 1 ? 'es' : ''}`, {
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
      toast(`${tableLabel(from)} moved to ${tableLabel(to)}`, { duration: 8000 });
    });

    // The captain served dishes: they leave Ready; a fully served order leaves the screen
    socket.on('items-served', ({ order: updated } = {}) => {
      if (!updated) return;
      setOrders(prev => (isOpen(updated) && updated.items.some(i => !i.served)
        ? prev.map(o => (o._id === updated._id ? updated : o))
        : prev.filter(o => o._id !== updated._id)));
    });

    socket.on('order-status-updated', (updated) => {
      setOrders(prev => (isOpen(updated) ? prev.map(o => (o._id === updated._id ? updated : o)) : prev.filter(o => o._id !== updated._id)));
    });

    // A waiter / admin cancelled dishes: stop making them
    socket.on('items-cancelled', (c) => {
      playChime();
      const place = c.tableNumber ? `${tableLabel(c.tableNumber)}` : (c.takeawayToken || 'Parcel');
      const what = c.wholeOrder ? `Order #${c.orderNumber} cancelled` : c.items.map(i => `${i.quantity} × ${i.name}`).join(', ') + ' cancelled';
      toast(`${place}: ${what}`, {
        id: `cancel-${c.orderId}-${Date.now()}`, duration: 15000,
        style: { background: '#FFF5F5', border: '2px solid #E53E3E', color: '#9B2C2C', fontWeight: 800, fontSize: 16 },
      });
    });

    return () => {
      ['new-order', 'order-updated', 'order-status-updated', 'items-served', 'items-cancelled', 'items-ready', 'table-shifted'].forEach(e => socket.off(e));
    };
  }, [socket, ringForNew]);

  const tap = (order, items, change) => {
    setTaps(addTaps(tapsRef.current, order._id, items.map(i => i._id), change));
    sendTaps();
  };
  // New -> Cooking: one dish, or every dish not started yet (items = null)
  const startItems = (order, items) => {
    tap(order, items || dishesIn(order, 'new'), { started: true });
    toast.success(items?.length === 1 ? `${items[0].name}: cooking` : 'Cooking started', { duration: 1500 });
  };
  // Cooking <-> Ready: tick a dish done, or untick it from the Ready tab
  const toggleReady = (order, item, ready) => tap(order, [item], { ready });
  const allReady = (order, items) => {
    tap(order, items, { ready: true });
    if (items.length > 1) toast.success('Marked ready', { duration: 1500 });
  };

  // Each order shows on every tab it has dishes in
  const counts = { new: 0, cooking: 0, ready: 0 };
  orders.forEach(o => tabsOf(o).forEach(t => { counts[t]++; }));
  const shown = orders.filter(o => tabsOf(o).includes(tab));
  // A ticket just arrived on New while the cook is looking at another tab
  const newAlert = tab !== 'new' && orders.some(o => fresh[o._id] && tabsOf(o).includes('new'));

  return (
    <div className="kds-page">
      {!online && (
        <div className="oo-status is-offline" role="status">
          <CloudOffIcon size={18} /> No internet{syncedAt ? ` · orders as of ${asOf(syncedAt)}` : ''} · Start and Ready are saved on this tablet
        </div>
      )}
      <div className="kds-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={`kds-tab tab-${t.key} ${tab === t.key ? 'active' : ''} ${t.key === 'new' && newAlert ? 'is-alert' : ''}`} onClick={() => setTab(t.key)}>
            {t.label}<span className="kds-count">{counts[t.key]}</span>
          </button>
        ))}
        <button type="button" className="kds-refresh" onClick={load} aria-label="Refresh orders">
          <RefreshCwIcon size={22} />
        </button>
      </div>

      {loading ? (
        <Loader label="Loading orders…" />
      ) : shown.length === 0 ? (
        <div className="kds-empty">
          <CircleCheckIcon size={72} strokeWidth={1.4} />
          <h2>{orders.length === 0 ? 'No orders right now' : `Nothing in ${TABS.find(t => t.key === tab).label}`}</h2>
          <p>{online ? 'New orders from the captains appear here at the top.' : 'New orders appear here when the internet is back.'}</p>
        </div>
      ) : (
        <div className="kds-grid">
          {shown.map(order => (
            <KitchenCard key={`${order._id}-${tab}`} order={order} view={tab} fresh={Boolean(fresh[order._id])}
              onStart={startItems} onReady={allReady} onToggleReady={toggleReady} />
          ))}
        </div>
      )}
    </div>
  );
}
