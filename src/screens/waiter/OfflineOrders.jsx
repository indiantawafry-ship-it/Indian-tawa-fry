'use client';

import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ArrowLeftIcon, CheckIcon, ClipboardListIcon, CloudIcon, CloudOffIcon, LayoutGridIcon, MegaphoneIcon, MinusIcon, PlusIcon,
  SearchIcon, SendIcon, Trash2Icon,
} from 'lucide-react';
import { lockedMessage } from '@/lib/my-order';
import { tableLabel, TABLE_SECTIONS } from '@/lib/tables';
import { useServerOnline } from '@/lib/use-online';
import TableSectionSelect, { useTableSection } from '@/components/shared/TableSectionSelect';
import {
  deleteOrder, getLiveOrders, kvGet, listOrders, liveDishState, putOrder, refreshOfflineData, saveLiveOrders, sendOrderToPos,
} from '@/lib/offline-store';

// Captain's Offline Orders (phone): looks like the online Captain screens and works with no internet.
// Every table shows BOTH what it ordered online before the internet went (a copy saved on this
// phone) and the rounds taken here offline, so no order is hidden or forgotten.
//   - The manager bills the whole table in Offline Billing ("Show to manager"), then tap Billed.
//   - Not billed by the manager? Once online, Send to POS adds the offline rounds to the same table
//     order in the live POS (as served), and it is billed in normal Billing.

const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
const qtyOf = (items) => items.reduce((n, i) => n + i.quantity, 0);
const amountOf = (items) => items.reduce((n, i) => n + i.price * i.quantity, 0);
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
const newId = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const STATE_LABEL = { served: 'Served', ready: 'Ready', cooking: 'Cooking', waiting: 'Waiting' };

// One list for the table: online dishes + offline rounds (same dish twice -> one line)
function combinedLines(entry) {
  const map = new Map();
  const add = (i) => {
    const key = `${i.name}|${i.price}`;
    const line = map.get(key) || { name: i.name, price: i.price, quantity: 0 };
    line.quantity += i.quantity;
    map.set(key, line);
  };
  (entry.live?.items || []).forEach(add);
  (entry.local?.rounds || []).forEach(r => r.items.forEach(add));
  return [...map.values()];
}
const offlineItems = (local) => (local?.rounds || []).flatMap(r => r.items);

// One dish line. Memo: a tap redraws only that dish, not the whole menu (slow phones)
const DishRow = memo(function DishRow({ m, q, onQty }) {
  return (
    <li className={q ? 'in-cart' : ''}>
      <span className={`ob-veg ${m.isVeg ? 'veg' : 'nonveg'}`} />
      <span className="oo-menu-name" onClick={() => onQty(m, 1)}>{m.name}<small>₹{Number(m.price)}</small></span>
      {q ? (
        <span className="oo-step">
          <button type="button" onClick={() => onQty(m, -1)} aria-label="Less"><MinusIcon size={16} /></button>
          <strong>{q}</strong>
          <button type="button" onClick={() => onQty(m, 1)} aria-label="More"><PlusIcon size={16} /></button>
        </span>
      ) : (
        <button type="button" className="oo-add" onClick={() => onQty(m, 1)}>Add</button>
      )}
    </li>
  );
});

export default function OfflineOrders() {
  const online = useServerOnline();
  const [section, setSection] = useTableSection();
  const [menu, setMenu] = useState([]);
  const [categories, setCategories] = useState([]);
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);   // this phone's offline records
  const [live, setLive] = useState({ at: null, orders: [] });
  const [ready, setReady] = useState(false);

  const [tab, setTab] = useState('tables');          // tables | orders
  const [view, setView] = useState('home');          // home | take | table | readout | summary
  const [currentKey, setCurrentKey] = useState(null);
  const [readRound, setReadRound] = useState(null);
  const [cart, setCart] = useState([]);
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [sending, setSending] = useState(null);

  const loadLocal = useCallback(async () => {
    const [m, c, t, o, l] = await Promise.all([kvGet('menu'), kvGet('categories'), kvGet('tables'), listOrders(), getLiveOrders()]);
    setMenu(m || []);
    setCategories(c || []);
    setTables(t || []);
    setOrders(o);
    setLive(l);
    setReady(true);
  }, []);

  useEffect(() => {
    (async () => {
      await loadLocal();
      if (navigator.onLine) {
        await Promise.all([refreshOfflineData(), saveLiveOrders()]);
        await loadLocal();
      }
    })();
    try { navigator.storage?.persist?.(); } catch { /* not supported */ }
  }, [loadLocal]);

  // Internet back: refresh the running-orders copy (shows which orders were billed meanwhile)
  useEffect(() => {
    if (!online) return undefined;
    const t = setInterval(() => saveLiveOrders().then(ok => ok && loadLocal()), 60000);
    saveLiveOrders().then(ok => ok && loadLocal());
    return () => clearInterval(t);
  }, [online, loadLocal]);

  // ── Entries: every table / parcel with its online order and/or offline rounds ──
  const entries = useMemo(() => {
    // Online orders already settled from this phone (billed by the manager, or sent) are done
    const settledLive = new Set(orders.filter(o => o.linkedOrderId && o.status !== 'open').map(o => o.linkedOrderId));
    const liveOrders = (live.orders || []).filter(o => !settledLive.has(o._id));
    const openLocal = orders.filter(o => o.status === 'open');
    // The table's online order is gone from a copy taken after the offline rounds: billed or closed
    const liveIds = new Set((live.orders || []).map(o => o._id));
    const closedSince = (loc) => Boolean(loc?.linkedOrderId && !liveIds.has(loc.linkedOrderId) && live.at && live.at > (loc.updatedAt || loc.createdAt));
    const list = [];
    const usedLive = new Set();
    const usedLocal = new Set();

    tables.forEach(t => {
      const lo = liveOrders.find(o => o.orderType !== 'takeaway' && (o.tableNumber === t.tableNumber || (o.joinedTables || []).includes(t.tableNumber)));
      const loc = openLocal.find(o => o.tableNumber === t.tableNumber);
      // A joined table points at its main table's order
      const isJoined = lo && lo.tableNumber !== t.tableNumber;
      if (lo && !isJoined) usedLive.add(lo._id);
      if (loc) usedLocal.add(loc.id);
      list.push({
        closedOnline: closedSince(loc),
        key: `t-${t.tableNumber}`, kind: 'table', tableNumber: t.tableNumber, section: t.section || 'dastarkhan',
        place: `${tableLabel(t.tableNumber)}`, live: isJoined ? null : lo || null, joinedTo: isJoined ? lo.tableNumber : null, local: loc || null,
        // Runs with another captain (as of the copy saved on this phone)
        ...(lo?.locked ? { live: null, joinedTo: null, lock: lo } : {}),
      });
    });
    // Parcels (and any live order whose table this phone doesn't know)
    liveOrders.filter(o => !o.locked && !usedLive.has(o._id) && !(o.orderType !== 'takeaway' && tables.some(t => t.tableNumber === o.tableNumber))).forEach(o => {
      const loc = openLocal.find(x => x.linkedOrderId === o._id);
      if (loc) usedLocal.add(loc.id);
      const place = o.orderType === 'takeaway' ? `Parcel ${o.takeawayToken || `#${o.orderNumber}`}` : `${tableLabel(o.tableNumber)}`;
      list.push({ key: `l-${o._id}`, kind: 'parcel', tableNumber: o.tableNumber, place, live: o, local: loc || null });
    });
    openLocal.filter(o => !usedLocal.has(o.id)).forEach(o => {
      list.push({ closedOnline: closedSince(o), key: `o-${o.id}`, kind: 'parcel', tableNumber: o.tableNumber, place: o.place, live: null, local: o });
    });
    return list;
  }, [tables, orders, live]);

  const current = entries.find(e => e.key === currentKey) || null;
  const active = entries.filter(e => e.live || e.local);
  const finished = orders.filter(o => o.status === 'billed' || o.status === 'sent');
  const unsent = entries.filter(e => e.local && offlineItems(e.local).length);

  const cats = useMemo(() => {
    const used = new Set(menu.map(m => m.category));
    return categories.filter(c => used.has(c.name)).map(c => c.name);
  }, [menu, categories]);
  const shownMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter(m => (!category || m.category === category) && (!q || m.name.toLowerCase().includes(q) || (m.code && m.code.toLowerCase() === q)));
  }, [menu, search, category]);

  const qtyInCart = (id) => cart.find(c => c.menuItemId === id)?.quantity || 0;
  const changeQty = useCallback((m, d) => setCart(prev => {
    const f = prev.find(c => c.menuItemId === m._id);
    if (!f) return d > 0 ? [...prev, { menuItemId: m._id, name: m.name, price: Number(m.price), quantity: 1 }] : prev;
    return prev.map(c => (c.menuItemId === m._id ? { ...c, quantity: c.quantity + d } : c)).filter(c => c.quantity > 0);
  }), []);

  const goHome = () => { setView('home'); setCurrentKey(null); };
  const startTaking = () => { setCart([]); setNote(''); setSearch(''); setCategory(''); setView('take'); };
  const openEntry = (e) => {
    if (e.lock && !e.local) { toast.error(lockedMessage(e.lock, e.tableNumber), { id: 'table-locked' }); return; }
    if (e.joinedTo) { // a joined table: work on its main table
      const main = entries.find(x => x.tableNumber === e.joinedTo && x.kind === 'table');
      if (main) e = main;
    }
    setCurrentKey(e.key);
    if (e.live || e.local) setView('table'); else startTaking();
  };
  const saveRound = async () => {
    if (!cart.length) { toast.error('Add at least one dish'); return; }
    const now = new Date().toISOString();
    const entry = current;
    let base = entry?.local || null;
    if (!base && !entry) { toast.error('Choose the table first'); return; }
    if (!base) {
      base = {
        id: newId(), place: entry.place, tableNumber: entry.tableNumber, rounds: [], status: 'open', createdAt: now,
        // The online order this table already had: Send to POS / the bill add to that same order
        linkedOrderId: entry.live?._id || null, linkedOrderNumber: entry.live?.orderNumber || null,
      };
    } else if (!base.linkedOrderId && entry?.live) {
      base = { ...base, linkedOrderId: entry.live._id, linkedOrderNumber: entry.live.orderNumber };
    }
    const round = { n: base.rounds.length + 1, at: now, items: cart, note: note.trim() };
    const saved = { ...base, rounds: [...base.rounds, round], updatedAt: now };
    await putOrder(saved);
    const fresh = await listOrders();
    setOrders(fresh);
    setCurrentKey(entry && entry.kind === 'table' ? entry.key : (entry?.live ? entry.key : `o-${saved.id}`));
    setReadRound(round.n);
    setCart([]); setNote('');
    setView('readout');
  };

  // Billed by the manager (Offline Billing): the whole table, online part included, is done here
  const markBilled = async (e) => {
    // One question first: a table marked billed by mistake would take its offline dishes with it
    const offline = e.local ? amountOf(offlineItems(e.local)) : 0;
    if (!window.confirm(`Has the manager already billed ${e.place}?\n\n${offline > 0
      ? `₹${money(offline)} of offline dishes will NOT be sent to the POS.\n\n` : ''}OK = yes, it is billed\nCancel = go back`)) return;
    const now = new Date().toISOString();
    const rec = e.local || {
      id: newId(), place: e.place, tableNumber: e.tableNumber, rounds: [], createdAt: now,
      linkedOrderId: e.live?._id || null, linkedOrderNumber: e.live?.orderNumber || null,
    };
    await putOrder({ ...rec, linkedOrderId: rec.linkedOrderId || e.live?._id || null, status: 'billed', billedAt: now, updatedAt: now });
    setOrders(await listOrders());
    goHome();
    toast.success(`${e.place} marked billed`);
  };
  const removeOffline = async (e) => {
    if (!e.local) return;
    if (!window.confirm(`Delete the offline rounds of ${e.place}? The online order (if any) stays.`)) return;
    await deleteOrder(e.local.id);
    setOrders(await listOrders());
    goHome();
  };
  const clearFinished = async () => {
    await Promise.all(finished.map(o => deleteOrder(o.id)));
    setOrders(await listOrders());
  };
  const sendToPos = async (e, force = false) => {
    if (!e.local || !offlineItems(e.local).length) return;
    const what = e.live ? `the offline rounds of ${e.place} to its order #${e.live.orderNumber}` : `${e.place} to the live POS`;
    if (!force && !window.confirm(`Send ${what}?\n\nOnly if the manager has NOT billed this table in Offline Billing. The dishes go in as served (the kitchen is not asked again) and are billed in normal Billing.`)) return;
    setSending(e.key);
    try {
      const res = await sendOrderToPos(e.local, { force });
      setOrders(await listOrders());
      saveLiveOrders().then(() => getLiveOrders().then(setLive));
      goHome();
      toast.success(res?.separate
        ? `${e.place} sent as a separate order #${res.order?.orderNumber} (the table has a different order now)`
        : `${e.place} is now in the live POS${res?.order?.orderNumber ? ` (#${res.order.orderNumber})` : ''}`, { duration: 6000 });
    } catch (err) {
      if (err.code === 'LINKED_BILLED') {
        setSending(null);
        if (window.confirm(`${err.message}\n\nOK = send as a SEPARATE order (only if these dishes were NOT on that bill)\nCancel = don't send`)) sendToPos(e, true);
        return;
      }
      toast.error(err.message || 'Could not send to the POS');
    } finally {
      setSending(null);
    }
  };

  const tableEntries = entries.filter(e => e.kind === 'table' && e.section === section);
  const counts = Object.fromEntries(TABLE_SECTIONS.map(x => [x.value, entries.filter(e => e.kind === 'table' && e.section === x.value).length]));
  const busyHere = tableEntries.filter(e => e.live || e.local || e.joinedTo || e.lock).length;
  const copyTime = live.at ? timeOf(live.at) : null;

  const statusBar = (
    <div className={`oo-status ${online ? 'is-online' : 'is-offline'}`}>
      {online ? <CloudIcon size={16} /> : <CloudOffIcon size={16} />}
      {online
        ? (unsent.length ? `Online · ${unsent.length} ${unsent.length === 1 ? 'table has' : 'tables have'} offline dishes not billed: Send to POS if the manager hasn't billed ${unsent.length === 1 ? 'it' : 'them'}` : 'Online · you can also use the normal Tables screen')
        : `No internet · online orders as of ${copyTime || '—'} · new orders are saved on this phone`}
    </div>
  );

  if (!ready) return <div className="loading-center"><div className="spinner" /></div>;

  const onlineBlock = (e) => e.live && (
    <div className="oo-round oo-round-live">
      <div className="oo-round-head"><strong>Online order #{e.live.orderNumber}</strong><span>before internet went · {copyTime}</span></div>
      {e.live.items.map(i => {
        const s = liveDishState(e.live, i);
        return (
          <div key={i._id} className="oo-round-line">
            <span className="q">{i.quantity}×</span><span className="n">{i.name}</span>
            <span className={`oo-live-state s-${s}`}>{STATE_LABEL[s]}</span>
            <span className="p">₹{money(i.price * i.quantity)}</span>
          </div>
        );
      })}
    </div>
  );

  // ── What to tell the kitchen ──
  if (view === 'readout' && current?.local) {
    const round = current.local.rounds.find(r => r.n === readRound) || current.local.rounds[current.local.rounds.length - 1];
    return (
      <div className="oo-page">
        {statusBar}
        <div className="oo-readout">
          <div className="oo-readout-tag"><MegaphoneIcon size={18} /> Tell the kitchen</div>
          <div className="oo-readout-place">{current.place}</div>
          <div className="oo-readout-round">Round {round.n} · {timeOf(round.at)}{current.live ? ` · adds to order #${current.live.orderNumber}` : ''}</div>
          <ul className="oo-readout-list">
            {round.items.map(i => <li key={i.menuItemId}><strong>{i.quantity} ×</strong> {i.name}</li>)}
          </ul>
          {round.note && <div className="oo-readout-note">Note: {round.note}</div>}
        </div>
        <div className="oo-bottom">
          <button type="button" className="oo-btn ghost" onClick={() => setView('table')}>Table order</button>
          <button type="button" className="oo-btn primary" onClick={goHome}><CheckIcon size={18} /> Kitchen told</button>
        </div>
      </div>
    );
  }

  // ── Whole table (online + offline), for the manager's Offline Billing ──
  if (view === 'summary' && current) {
    const lines = combinedLines(current);
    return (
      <div className="oo-page">
        {statusBar}
        <div className="oo-head">
          <button type="button" className="oo-back" onClick={() => setView('table')}><ArrowLeftIcon size={18} /> {current.place}</button>
          <span className="oo-head-title">For the manager</span>
        </div>
        <div className="oo-summary card">
          <div className="oo-summary-top">
            <span className="oo-summary-place">{current.place}</span>
            <span className="text-sm text-muted">{current.live ? `Order #${current.live.orderNumber}` : 'Offline only'}{current.local ? ` · ${current.local.rounds.length} offline ${current.local.rounds.length === 1 ? 'round' : 'rounds'}` : ''}</span>
          </div>
          <div className="oo-summary-hint">
            Show this to the manager. In Offline Billing, pick <strong>{current.place}</strong>{current.live ? ' from "Running orders" (its online dishes fill in by themselves) and add the offline dishes' : ' and add these dishes'}.
          </div>
          <table className="oo-summary-table">
            <tbody>
              {lines.map(l => (
                <tr key={`${l.name}|${l.price}`}>
                  <td className="q">{l.quantity} ×</td><td>{l.name}</td><td className="r">₹{money(l.price * l.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="oo-summary-total"><span>{qtyOf(lines)} items · before GST / discount</span><strong>₹{money(amountOf(lines))}</strong></div>
        </div>
        <div className="oo-bottom">
          <button type="button" className="oo-btn ghost" onClick={() => setView('table')}>Back</button>
          <button type="button" className="oo-btn primary" onClick={() => markBilled(current)}><CheckIcon size={18} /> Billed</button>
        </div>
      </div>
    );
  }

  // ── One table: online order + offline rounds (like My Orders) ──
  if (view === 'table' && current) {
    const lines = combinedLines(current);
    const hasOffline = current.local && offlineItems(current.local).length > 0;
    return (
      <div className="oo-page">
        {statusBar}
        <div className="oo-head">
          <button type="button" className="oo-back" onClick={goHome}><ArrowLeftIcon size={18} /> Back</button>
          <span className="oo-head-title">{current.place}</span>
        </div>
        <div className="oo-table-sum">
          <span className="oo-table-place">{current.place}</span>
          <span className="oo-table-amount">₹{money(amountOf(lines))}</span>
          <span className="oo-table-meta">{qtyOf(lines)} items{current.live ? ` · online #${current.live.orderNumber}` : ''}{current.local ? ` · ${current.local.rounds.length} offline ${current.local.rounds.length === 1 ? 'round' : 'rounds'}` : ''}</span>
        </div>
        {current.closedOnline && (
          <div className="oo-closed-note">
            Online order #{current.local.linkedOrderNumber} of this table is <strong>closed (billed)</strong> since these offline dishes were taken.
            If the manager billed them too, tap <strong>Billed</strong>. Do not send them again.
          </div>
        )}
        <div className="oo-rounds">
          {current.local && [...current.local.rounds].reverse().map(r => (
            <div key={r.n} className="oo-round">
              <div className="oo-round-head"><strong>Offline round {r.n}</strong><span>{timeOf(r.at)}</span></div>
              {r.items.map(i => (
                <div key={i.menuItemId} className="oo-round-line">
                  <span className="q">{i.quantity}×</span><span className="n">{i.name}</span><span className="p">₹{money(i.price * i.quantity)}</span>
                </div>
              ))}
              {r.note && <div className="oo-round-note">Note: {r.note}</div>}
            </div>
          ))}
          {onlineBlock(current)}
        </div>
        <div className="oo-table-actions">
          <button type="button" className="oo-btn ghost" onClick={() => setView('summary')}>Show to manager</button>
          {online && hasOffline && (
            <button type="button" className="oo-btn ghost send" disabled={sending === current.key} onClick={() => sendToPos(current)}>
              <SendIcon size={16} /> {sending === current.key ? 'Sending…' : 'Send to POS'}
            </button>
          )}
          {current.local && <button type="button" className="oo-icon" onClick={() => removeOffline(current)} aria-label="Delete offline rounds"><Trash2Icon size={16} /></button>}
        </div>
        <div className="oo-bottom">
          <button type="button" className="oo-btn ghost" onClick={startTaking}><PlusIcon size={18} /> Add dishes</button>
          <button type="button" className="oo-btn primary" onClick={() => markBilled(current)}><CheckIcon size={18} /> Billed</button>
        </div>
      </div>
    );
  }

  // ── Take an order / add a round ──
  if (view === 'take') {
    const place = current?.place || '';
    const roundNo = (current?.local?.rounds.length || 0) + 1;
    return (
      <div className="oo-page oo-take">
        {statusBar}
        <div className="oo-head">
          <button type="button" className="oo-back" onClick={() => (current && (current.live || current.local) ? setView('table') : goHome())}><ArrowLeftIcon size={18} /> Back</button>
          <span className="oo-head-title">{place} · {current?.live || current?.local ? `Offline round ${roundNo}` : 'New order'}</span>
        </div>
        {current?.live && <div className="oo-linked">Adds to online order #{current.live.orderNumber} of {current.place}</div>}
        <div className="oo-search">
          <SearchIcon size={18} />
          <input placeholder="Search dish or code…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div className="oo-cats">
          <button type="button" className={!category ? 'active' : ''} onClick={() => setCategory('')}>All</button>
          {cats.map(c => <button key={c} type="button" className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>{c}</button>)}
        </div>
        {!menu.length ? (
          <div className="empty-state card" style={{ margin: 12 }}>
            <p style={{ fontWeight: 700 }}>The menu is not saved on this phone yet</p>
            <p className="text-sm text-muted">Open Offline Orders once while the internet works.</p>
          </div>
        ) : (
          <ul className="oo-menu">
            {shownMenu.map(m => <DishRow key={m._id} m={m} q={qtyInCart(m._id)} onQty={changeQty} />)}
            {!shownMenu.length && <li className="text-muted" style={{ justifyContent: 'center' }}>No dish found.</li>}
          </ul>
        )}
        <div className="oo-cartbar">
          {cart.length > 0 && <input className="form-input oo-note" placeholder="Note for kitchen (e.g. less spicy)" value={note} onChange={e => setNote(e.target.value)} maxLength={120} />}
          <button type="button" className="oo-btn primary wide" disabled={!cart.length} onClick={saveRound}>
            <MegaphoneIcon size={18} /> {cart.length ? `Save ${qtyOf(cart)} ${qtyOf(cart) === 1 ? 'dish' : 'dishes'} · ₹${money(amountOf(cart))}` : 'Tap dishes to add'}
          </button>
        </div>
      </div>
    );
  }

  // ── Home: Tables / My Orders, like the online Captain screens ──
  return (
    <div className="oo-page">
      {statusBar}
      <div className="oo-head">
        {/* A full page load on purpose: with no internet the saved offline page opens instead */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="oo-back" href="/waiter/tables"><ArrowLeftIcon size={18} /> POS</a>
        <span className="oo-head-title">Offline Orders</span>
      </div>
      <div className="wo-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'tables'} className={`wo-tab ${tab === 'tables' ? 'active' : ''}`} onClick={() => setTab('tables')}>
          <LayoutGridIcon size={18} /> Tables
        </button>
        <button type="button" role="tab" aria-selected={tab === 'orders'} className={`wo-tab ${tab === 'orders' ? 'active' : ''}`} onClick={() => setTab('orders')}>
          <ClipboardListIcon size={18} /> My Orders <span className="wo-tab-count">{active.length}</span>
        </button>
      </div>

      {tab === 'tables' ? (
        <div className="page-body">
          <div className="oo-tables-bar">
            <TableSectionSelect value={section} onChange={setSection} counts={counts} />
          </div>
          <div className="wt-legend" style={{ marginBottom: 12 }}>
            <span className="wt-legend-dot" style={{ background: '#38a169' }} /><span>{tableEntries.length - busyHere} Free</span>
            <span className="wt-legend-dot" style={{ background: '#FF6B35', marginLeft: 10 }} /><span>{busyHere} Busy</span>
          </div>
          {!tables.length ? (
            <div className="empty-state card"><p>Tables are not saved on this phone yet. Open this screen once while online.</p></div>
          ) : (
            <div className="wt-grid">
              {tableEntries.map(e => {
                const mine = Boolean(e.live || e.local);
                const busy = mine || Boolean(e.lock);
                const lines = mine ? combinedLines(e) : [];
                return (
                  <button key={e.key} type="button" className="wt-card"
                    style={{ background: busy ? '#fff3ee' : e.joinedTo ? '#fffff0' : '#f0fff4', borderColor: busy ? '#F6AD55' : e.joinedTo ? '#FBD38D' : '#68d391' }}
                    onClick={() => openEntry(e)}>
                    <div className="wt-card-label">TABLE</div>
                    <div className="wt-card-number">{e.place}</div>
                    <div className="wt-card-status">
                      <span className="wt-card-dot" style={{ background: busy ? '#FF6B35' : '#38a169' }} />
                      <span style={{ color: busy ? '#c05621' : '#276749', fontWeight: 700, fontSize: 12 }}>{busy ? 'Occupied' : e.joinedTo ? `Joined ${tableLabel(e.joinedTo)}` : 'Free'}</span>
                    </div>
                    {mine && <div className="wt-card-guests">{qtyOf(lines)} items · ₹{money(amountOf(lines))}</div>}
                    {mine && (
                      <div className="oo-badges">
                        {e.live && <span className="oo-badge online">Online</span>}
                        {e.local && <span className="oo-badge offline">Offline +{qtyOf(offlineItems(e.local))}</span>}
                        {e.closedOnline && <span className="oo-badge closed">Billed online?</span>}
                      </div>
                    )}
                    {(mine || !busy) && <div className="wt-card-cta" style={{ color: busy ? '#c05621' : '#276749' }}>{busy ? 'View / add' : 'Tap to order'}</div>}
                  </button>
                );
              })}
            </div>
          )}
          {entries.some(e => e.kind === 'parcel') && (
            <>
              <h3 className="oo-subhead">Parcels</h3>
              <div className="wo-cards">
                {entries.filter(e => e.kind === 'parcel').map(e => (
                  <button key={e.key} type="button" className="wo-card oo-parcel" onClick={() => openEntry(e)}>
                    <span className="wo-table-chip">{e.place}</span>
                    <span className="oo-badges">
                      {e.live && <span className="oo-badge online">Online</span>}
                      {e.local && <span className="oo-badge offline">Offline +{qtyOf(offlineItems(e.local))}</span>}
                    </span>
                    <strong style={{ color: '#FF6B35' }}>₹{money(amountOf(combinedLines(e)))}</strong>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="page-body">
          {copyTime && <p className="text-sm text-muted" style={{ margin: '0 0 10px' }}>Online orders as of {copyTime} (saved on this phone).</p>}
          {active.length === 0 ? (
            <div className="empty-state card">
              <div className="icon"><ClipboardListIcon size={40} strokeWidth={1.5} /></div>
              <p style={{ fontWeight: 600 }}>No running orders</p>
              <p className="text-sm text-muted">Go to Tables to start one.</p>
            </div>
          ) : (
            <div className="wo-cards">
              {active.map(e => {
                const lines = combinedLines(e);
                return (
                  <div key={e.key} className="wo-card" role="button" tabIndex={0} onClick={() => openEntry(e)}
                    onKeyDown={ev => ev.key === 'Enter' && openEntry(e)}>
                    <div className="wo-card-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="wo-table-chip">{e.place}</span>
                        {e.live && <span className="oo-badge online">Online #{e.live.orderNumber}</span>}
                        {e.local && <span className="oo-badge offline">Offline +{qtyOf(offlineItems(e.local))}</span>}
                      </div>
                      <strong style={{ color: '#FF6B35' }}>₹{money(amountOf(lines))}</strong>
                    </div>
                    <div className="wo-card-items">{lines.slice(0, 4).map(l => `${l.name} ×${l.quantity}`).join(' · ')}{lines.length > 4 ? ` +${lines.length - 4} more` : ''}</div>
                    <div className="wo-card-foot">
                      <span className="text-sm text-muted">{timeOf(e.live?.createdAt || e.local?.createdAt)}</span>
                      <span className="text-sm text-muted">{qtyOf(lines)} items</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {finished.length > 0 && (
            <div className="oo-billed">
              <span>{finished.length} finished ({finished.filter(o => o.status === 'billed').length} billed, {finished.filter(o => o.status === 'sent').length} sent to POS)</span>
              <button type="button" className="oo-btn ghost" onClick={clearFinished}>Clear</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
