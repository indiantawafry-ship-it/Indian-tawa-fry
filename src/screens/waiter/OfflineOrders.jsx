'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ArrowLeftIcon, CheckIcon, ClipboardListIcon, CloudIcon, CloudOffIcon, MegaphoneIcon, MinusIcon, PlusIcon, SearchIcon, Trash2Icon,
} from 'lucide-react';
import { tableLabel, TABLE_SECTIONS } from '@/lib/tables';
import { useServerOnline } from '@/lib/use-online';
import { deleteOrder, kvGet, listOrders, putOrder, refreshOfflineData } from '@/lib/offline-store';

// Captain's Offline Orders (phone): an order pad that works with no internet.
// The captain takes the order here (table, dishes, more rounds later), reads it out to the
// kitchen, and the manager makes the bill in Offline Billing. Nothing here is uploaded, so the
// food is only ever counted once: on the manager's bill.

const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
const qtyOf = (items) => items.reduce((n, i) => n + i.quantity, 0);
const amountOf = (items) => items.reduce((n, i) => n + i.price * i.quantity, 0);
const timeOf = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const newId = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// All rounds of a table as one list (same dish added twice -> one line)
function combined(order) {
  const map = new Map();
  order.rounds.forEach(r => r.items.forEach(i => {
    const key = `${i.name}|${i.price}`;
    const line = map.get(key) || { name: i.name, price: i.price, quantity: 0 };
    line.quantity += i.quantity;
    map.set(key, line);
  }));
  return [...map.values()];
}

export default function OfflineOrders() {
  const online = useServerOnline();
  const [menu, setMenu] = useState([]);
  const [categories, setCategories] = useState([]);
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);
  const [ready, setReady] = useState(false);

  const [view, setView] = useState('list');        // list | take | readout | summary
  const [currentId, setCurrentId] = useState(null); // the table order being added to / shown
  const [readRound, setReadRound] = useState(null);
  const [place, setPlace] = useState('');
  const [parcelName, setParcelName] = useState('');
  const [cart, setCart] = useState([]);
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');

  const loadLocal = useCallback(async () => {
    const [m, c, t, o] = await Promise.all([kvGet('menu'), kvGet('categories'), kvGet('tables'), listOrders()]);
    setMenu(m || []);
    setCategories(c || []);
    setTables(t || []);
    setOrders(o);
    setReady(true);
  }, []);

  useEffect(() => {
    (async () => {
      await loadLocal();
      if (navigator.onLine && await refreshOfflineData()) await loadLocal();
    })();
    try { navigator.storage?.persist?.(); } catch { /* not supported */ }
  }, [loadLocal]);

  const open = orders.filter(o => o.status === 'open');
  const billed = orders.filter(o => o.status === 'billed');
  const current = orders.find(o => o.id === currentId) || null;

  const cats = useMemo(() => {
    const used = new Set(menu.map(m => m.category));
    return categories.filter(c => used.has(c.name)).map(c => c.name);
  }, [menu, categories]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter(m => (!category || m.category === category) && (!q || m.name.toLowerCase().includes(q) || (m.code && m.code.toLowerCase() === q)));
  }, [menu, search, category]);

  const qtyInCart = (id) => cart.find(c => c.menuItemId === id)?.quantity || 0;
  const changeQty = (m, d) => setCart(prev => {
    const f = prev.find(c => c.menuItemId === m._id);
    if (!f) return d > 0 ? [...prev, { menuItemId: m._id, name: m.name, price: Number(m.price), quantity: 1 }] : prev;
    return prev.map(c => (c.menuItemId === m._id ? { ...c, quantity: c.quantity + d } : c)).filter(c => c.quantity > 0);
  });

  const startNew = () => {
    setCurrentId(null); setPlace(''); setParcelName(''); setCart([]); setNote(''); setSearch(''); setCategory('');
    setView('take');
  };
  const startAdd = (o) => {
    setCurrentId(o.id); setCart([]); setNote(''); setSearch(''); setCategory('');
    setView('take');
  };

  const saveRound = async () => {
    if (!cart.length) { toast.error('Add at least one dish'); return; }
    const now = new Date().toISOString();
    let order = current;
    if (!order) {
      if (!place) { toast.error('Choose the table (or Parcel)'); return; }
      const tableNumber = place === 'parcel' ? null : Number(place);
      const label = tableNumber ? `T${tableLabel(tableNumber)}` : `Parcel${parcelName.trim() ? ` · ${parcelName.trim()}` : ''}`;
      // Same table already open on this phone: add to it instead of starting a second order
      order = tableNumber ? open.find(o => o.tableNumber === tableNumber) : null;
      if (!order) order = { id: newId(), place: label, tableNumber, rounds: [], status: 'open', createdAt: now };
    }
    const round = { n: order.rounds.length + 1, at: now, items: cart, note: note.trim() };
    const saved = { ...order, rounds: [...order.rounds, round], updatedAt: now };
    await putOrder(saved);
    setOrders(await listOrders());
    setCurrentId(saved.id);
    setReadRound(round.n);
    setCart([]); setNote('');
    setView('readout');
  };

  const markBilled = async (o) => {
    await putOrder({ ...o, status: 'billed', billedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    setOrders(await listOrders());
    setView('list');
    toast.success(`${o.place} marked billed`);
  };
  const removeOrder = async (o) => {
    if (!window.confirm(`Delete the order of ${o.place}? This cannot be undone.`)) return;
    await deleteOrder(o.id);
    setOrders(await listOrders());
    setView('list');
  };
  const clearBilled = async () => {
    await Promise.all(billed.map(o => deleteOrder(o.id)));
    setOrders(await listOrders());
  };

  const tablesBySection = TABLE_SECTIONS.map(s => ({ ...s, list: tables.filter(t => (t.section || 'dastarkhan') === s.value) })).filter(s => s.list.length);
  const busyTables = new Set(open.map(o => o.tableNumber).filter(Boolean));

  const statusBar = (
    <div className={`oo-status ${online ? 'is-online' : 'is-offline'}`}>
      {online ? <CloudIcon size={16} /> : <CloudOffIcon size={16} />}
      {online ? 'Online · you can also use the normal Tables screen' : 'No internet · orders are saved on this phone'}
    </div>
  );

  if (!ready) return <div className="loading-center"><div className="spinner" /></div>;

  // ── Read-out: what to tell the kitchen ──
  if (view === 'readout' && current) {
    const round = current.rounds.find(r => r.n === readRound) || current.rounds[current.rounds.length - 1];
    return (
      <div className="oo-page">
        {statusBar}
        <div className="oo-readout">
          <div className="oo-readout-tag"><MegaphoneIcon size={18} /> Tell the kitchen</div>
          <div className="oo-readout-place">{current.place}</div>
          <div className="oo-readout-round">Round {round.n} · {timeOf(round.at)}</div>
          <ul className="oo-readout-list">
            {round.items.map(i => <li key={i.menuItemId}><strong>{i.quantity} ×</strong> {i.name}</li>)}
          </ul>
          {round.note && <div className="oo-readout-note">Note: {round.note}</div>}
        </div>
        <div className="oo-bottom">
          <button type="button" className="oo-btn ghost" onClick={() => setView('summary')}>Full order</button>
          <button type="button" className="oo-btn primary" onClick={() => setView('list')}><CheckIcon size={18} /> Kitchen told</button>
        </div>
      </div>
    );
  }

  // ── Full order: show the manager for Offline Billing ──
  if (view === 'summary' && current) {
    const lines = combined(current);
    return (
      <div className="oo-page">
        {statusBar}
        <div className="oo-head">
          <button type="button" className="oo-back" onClick={() => setView('list')}><ArrowLeftIcon size={18} /> Orders</button>
        </div>
        <div className="oo-summary card">
          <div className="oo-summary-top">
            <span className="oo-summary-place">{current.place}</span>
            <span className="text-sm text-muted">{current.rounds.length} {current.rounds.length === 1 ? 'round' : 'rounds'} · since {timeOf(current.createdAt)}</span>
          </div>
          <div className="oo-summary-hint">Show this to the manager to make the bill in Offline Billing.</div>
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
          {current.rounds.some(r => r.note) && (
            <div className="oo-summary-notes">{current.rounds.filter(r => r.note).map(r => <div key={r.n}>Round {r.n}: {r.note}</div>)}</div>
          )}
        </div>
        <div className="oo-bottom">
          <button type="button" className="oo-btn ghost" onClick={() => startAdd(current)}><PlusIcon size={18} /> Add dishes</button>
          <button type="button" className="oo-btn primary" onClick={() => markBilled(current)}><CheckIcon size={18} /> Billed</button>
        </div>
      </div>
    );
  }

  // ── Take an order / add a round ──
  if (view === 'take') {
    return (
      <div className="oo-page oo-take">
        {statusBar}
        <div className="oo-head">
          <button type="button" className="oo-back" onClick={() => setView('list')}><ArrowLeftIcon size={18} /> Orders</button>
          <span className="oo-head-title">{current ? `${current.place} · Round ${current.rounds.length + 1}` : 'New order'}</span>
        </div>

        {!current && (
          <div className="oo-place">
            <select className="form-select" value={place} onChange={e => setPlace(e.target.value)}>
              <option value="">Choose table…</option>
              <option value="parcel">Parcel / Takeaway</option>
              {tablesBySection.map(s => (
                <optgroup key={s.value} label={s.label}>
                  {s.list.map(t => (
                    <option key={t.tableNumber} value={t.tableNumber}>
                      Table {tableLabel(t.tableNumber)}{busyTables.has(t.tableNumber) ? ' (open, adds a round)' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {place === 'parcel' && <input className="form-input" placeholder="Name (optional)" value={parcelName} onChange={e => setParcelName(e.target.value)} />}
          </div>
        )}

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
            {shown.map(m => {
              const q = qtyInCart(m._id);
              return (
                <li key={m._id} className={q ? 'in-cart' : ''}>
                  <span className={`ob-veg ${m.isVeg ? 'veg' : 'nonveg'}`} />
                  <span className="oo-menu-name" onClick={() => changeQty(m, 1)}>{m.name}<small>₹{Number(m.price)}</small></span>
                  {q ? (
                    <span className="oo-step">
                      <button type="button" onClick={() => changeQty(m, -1)} aria-label="Less"><MinusIcon size={16} /></button>
                      <strong>{q}</strong>
                      <button type="button" onClick={() => changeQty(m, 1)} aria-label="More"><PlusIcon size={16} /></button>
                    </span>
                  ) : (
                    <button type="button" className="oo-add" onClick={() => changeQty(m, 1)}>Add</button>
                  )}
                </li>
              );
            })}
            {!shown.length && <li className="text-muted" style={{ justifyContent: 'center' }}>No dish found.</li>}
          </ul>
        )}

        <div className="oo-cartbar">
          {cart.length > 0 && (
            <input className="form-input oo-note" placeholder="Note for kitchen (e.g. less spicy)" value={note} onChange={e => setNote(e.target.value)} maxLength={120} />
          )}
          <button type="button" className="oo-btn primary wide" disabled={!cart.length} onClick={saveRound}>
            <MegaphoneIcon size={18} /> {cart.length ? `Save ${qtyOf(cart)} ${qtyOf(cart) === 1 ? 'dish' : 'dishes'} · ₹${money(amountOf(cart))}` : 'Tap dishes to add'}
          </button>
        </div>
      </div>
    );
  }

  // ── List of open tables ──
  return (
    <div className="oo-page">
      {statusBar}
      <div className="oo-head">
        {/* A full page load on purpose: with no internet the saved offline page opens instead */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="oo-back" href="/waiter/tables"><ArrowLeftIcon size={18} /> Back to POS</a>
        <span className="oo-head-title">Offline Orders</span>
      </div>
      <p className="oo-intro">Take the order here, tell the kitchen, then make the bill at the manager PC (Offline Billing).</p>

      <div style={{ padding: '0 14px 12px' }}>
        <button type="button" className="oo-btn primary wide" onClick={startNew}><PlusIcon size={20} /> New order</button>
      </div>

      {open.length === 0 ? (
        <div className="empty-state card" style={{ margin: '0 14px' }}>
          <div className="icon"><ClipboardListIcon size={40} strokeWidth={1.5} /></div>
          <p style={{ fontWeight: 600 }}>No open orders on this phone</p>
        </div>
      ) : (
        <div className="oo-list">
          {open.map(o => {
            const lines = combined(o);
            return (
              <div key={o.id} className="oo-card">
                <div className="oo-card-top">
                  <span className="oo-card-place">{o.place}</span>
                  <span className="oo-card-amount">₹{money(amountOf(lines))}</span>
                </div>
                <div className="oo-card-meta">{qtyOf(lines)} items · {o.rounds.length} {o.rounds.length === 1 ? 'round' : 'rounds'} · since {timeOf(o.createdAt)}</div>
                <div className="oo-card-dishes">{lines.map(l => `${l.quantity}× ${l.name}`).join(' · ')}</div>
                <div className="oo-card-actions">
                  <button type="button" className="oo-btn ghost" onClick={() => startAdd(o)}><PlusIcon size={16} /> Add dishes</button>
                  <button type="button" className="oo-btn ghost" onClick={() => { setCurrentId(o.id); setView('summary'); }}>Show to manager</button>
                  <button type="button" className="oo-btn primary" onClick={() => markBilled(o)}><CheckIcon size={16} /> Billed</button>
                  <button type="button" className="oo-icon" onClick={() => removeOrder(o)} aria-label="Delete order"><Trash2Icon size={16} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {billed.length > 0 && (
        <div className="oo-billed">
          <span>{billed.length} billed {billed.length === 1 ? 'order' : 'orders'} on this phone</span>
          <button type="button" className="oo-btn ghost" onClick={clearBilled}>Clear</button>
        </div>
      )}
    </div>
  );
}
