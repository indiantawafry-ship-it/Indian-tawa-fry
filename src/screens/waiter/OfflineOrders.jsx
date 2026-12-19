'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ArrowLeftIcon, CheckIcon, ClipboardListIcon, CloudIcon, CloudOffIcon, LayoutGridIcon, MegaphoneIcon, MinusIcon, PlusIcon,
  SearchIcon, SendIcon, ShoppingBagIcon, Trash2Icon,
} from 'lucide-react';
import { tableLabel, TABLE_SECTIONS } from '@/lib/tables';
import { useServerOnline } from '@/lib/use-online';
import TableSectionSelect, { useTableSection } from '@/components/shared/TableSectionSelect';
import { deleteOrder, kvGet, listOrders, putOrder, refreshOfflineData, sendOrderToPos } from '@/lib/offline-store';

// Captain's Offline Orders (phone): looks like the online Captain screens and works with no
// internet. Tables -> take the order -> tell the kitchen -> the manager bills it in Offline
// Billing (then tap Billed). A table the manager has NOT billed can be sent to the live POS once
// the internet is back (Send to POS): it arrives as served, and is billed in normal Billing.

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
  const [section, setSection] = useTableSection();
  const [menu, setMenu] = useState([]);
  const [categories, setCategories] = useState([]);
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);
  const [ready, setReady] = useState(false);

  const [tab, setTab] = useState('tables');          // tables | orders
  const [view, setView] = useState('home');          // home | take | table | readout | summary
  const [currentId, setCurrentId] = useState(null);  // the table's offline order
  const [newPlace, setNewPlace] = useState(null);    // { tableNumber, place } for a first order
  const [readRound, setReadRound] = useState(null);
  const [cart, setCart] = useState([]);
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [sending, setSending] = useState(null);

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
  const finished = orders.filter(o => o.status === 'billed' || o.status === 'sent');
  const current = orders.find(o => o.id === currentId) || null;
  const openByTable = new Map(open.filter(o => o.tableNumber).map(o => [o.tableNumber, o]));

  const cats = useMemo(() => {
    const used = new Set(menu.map(m => m.category));
    return categories.filter(c => used.has(c.name)).map(c => c.name);
  }, [menu, categories]);
  const shownMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter(m => (!category || m.category === category) && (!q || m.name.toLowerCase().includes(q) || (m.code && m.code.toLowerCase() === q)));
  }, [menu, search, category]);

  const qtyInCart = (id) => cart.find(c => c.menuItemId === id)?.quantity || 0;
  const changeQty = (m, d) => setCart(prev => {
    const f = prev.find(c => c.menuItemId === m._id);
    if (!f) return d > 0 ? [...prev, { menuItemId: m._id, name: m.name, price: Number(m.price), quantity: 1 }] : prev;
    return prev.map(c => (c.menuItemId === m._id ? { ...c, quantity: c.quantity + d } : c)).filter(c => c.quantity > 0);
  });

  const goHome = () => { setView('home'); setCurrentId(null); setNewPlace(null); };
  const startTaking = () => { setCart([]); setNote(''); setSearch(''); setCategory(''); setView('take'); };

  // Tap a table: free -> take its first order; busy -> its order list
  const openTable = (t) => {
    const o = openByTable.get(t.tableNumber);
    if (o) { setCurrentId(o.id); setNewPlace(null); setView('table'); return; }
    setCurrentId(null);
    setNewPlace({ tableNumber: t.tableNumber, place: `T${tableLabel(t.tableNumber)}` });
    startTaking();
  };
  const openParcel = () => {
    const name = window.prompt('Parcel name (optional)') ?? null;
    if (name === null) return;
    setCurrentId(null);
    setNewPlace({ tableNumber: null, place: `Parcel${name.trim() ? ` · ${name.trim()}` : ''}` });
    startTaking();
  };

  const saveRound = async () => {
    if (!cart.length) { toast.error('Add at least one dish'); return; }
    const now = new Date().toISOString();
    const base = current || { id: newId(), place: newPlace.place, tableNumber: newPlace.tableNumber, rounds: [], status: 'open', createdAt: now };
    const round = { n: base.rounds.length + 1, at: now, items: cart, note: note.trim() };
    const saved = { ...base, rounds: [...base.rounds, round], updatedAt: now };
    await putOrder(saved);
    setOrders(await listOrders());
    setCurrentId(saved.id);
    setNewPlace(null);
    setReadRound(round.n);
    setCart([]); setNote('');
    setView('readout');
  };

  const markBilled = async (o) => {
    await putOrder({ ...o, status: 'billed', billedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    setOrders(await listOrders());
    goHome();
    toast.success(`${o.place} marked billed`);
  };
  const removeOrder = async (o) => {
    if (!window.confirm(`Delete the order of ${o.place}? This cannot be undone.`)) return;
    await deleteOrder(o.id);
    setOrders(await listOrders());
    goHome();
  };
  const clearFinished = async () => {
    await Promise.all(finished.map(o => deleteOrder(o.id)));
    setOrders(await listOrders());
  };
  const sendToPos = async (o) => {
    if (!window.confirm(`Send ${o.place} to the live POS?\n\nOnly if the manager has NOT billed it in Offline Billing. It goes in as served (the kitchen is not asked again) and is billed in normal Billing.`)) return;
    setSending(o.id);
    try {
      const live = await sendOrderToPos(o);
      setOrders(await listOrders());
      goHome();
      toast.success(`${o.place} is now in the live POS${live?.orderNumber ? ` (#${live.orderNumber})` : ''}`);
    } catch (err) {
      toast.error(err.message || 'Could not send to the POS');
    } finally {
      setSending(null);
    }
  };

  const shownTables = tables.filter(t => (t.section || 'dastarkhan') === section);
  const counts = Object.fromEntries(TABLE_SECTIONS.map(x => [x.value, tables.filter(t => (t.section || 'dastarkhan') === x.value).length]));
  const busyHere = shownTables.filter(t => openByTable.has(t.tableNumber)).length;

  const statusBar = (
    <div className={`oo-status ${online ? 'is-online' : 'is-offline'}`}>
      {online ? <CloudIcon size={16} /> : <CloudOffIcon size={16} />}
      {online
        ? (open.length ? `Online · ${open.length} offline ${open.length === 1 ? 'table' : 'tables'} not billed: Send to POS if the manager hasn't billed ${open.length === 1 ? 'it' : 'them'}` : 'Online · you can also use the normal Tables screen')
        : 'No internet · orders are saved on this phone'}
    </div>
  );
  const backBar = (title) => (
    <div className="oo-head">
      <button type="button" className="oo-back" onClick={goHome}><ArrowLeftIcon size={18} /> Back</button>
      <span className="oo-head-title">{title}</span>
    </div>
  );

  if (!ready) return <div className="loading-center"><div className="spinner" /></div>;

  // ── What to tell the kitchen ──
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
          <button type="button" className="oo-btn ghost" onClick={() => setView('table')}>Table order</button>
          <button type="button" className="oo-btn primary" onClick={goHome}><CheckIcon size={18} /> Kitchen told</button>
        </div>
      </div>
    );
  }

  // ── Whole table, for the manager's Offline Billing ──
  if (view === 'summary' && current) {
    const lines = combined(current);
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
        </div>
        <div className="oo-bottom">
          <button type="button" className="oo-btn ghost" onClick={() => setView('table')}>Back</button>
          <button type="button" className="oo-btn primary" onClick={() => markBilled(current)}><CheckIcon size={18} /> Billed</button>
        </div>
      </div>
    );
  }

  // ── One table's order, round by round (like My Orders) ──
  if (view === 'table' && current) {
    const lines = combined(current);
    return (
      <div className="oo-page">
        {statusBar}
        {backBar(current.place)}
        <div className="oo-table-sum">
          <span className="oo-table-place">{current.place}</span>
          <span className="oo-table-amount">₹{money(amountOf(lines))}</span>
          <span className="oo-table-meta">{qtyOf(lines)} items · {current.rounds.length} {current.rounds.length === 1 ? 'round' : 'rounds'} · since {timeOf(current.createdAt)}</span>
        </div>
        <div className="oo-rounds">
          {[...current.rounds].reverse().map(r => (
            <div key={r.n} className="oo-round">
              <div className="oo-round-head"><strong>Round {r.n}</strong><span>{timeOf(r.at)}</span></div>
              {r.items.map(i => (
                <div key={i.menuItemId} className="oo-round-line">
                  <span className="q">{i.quantity}×</span><span className="n">{i.name}</span><span className="p">₹{money(i.price * i.quantity)}</span>
                </div>
              ))}
              {r.note && <div className="oo-round-note">Note: {r.note}</div>}
            </div>
          ))}
        </div>
        <div className="oo-table-actions">
          <button type="button" className="oo-btn ghost" onClick={() => setView('summary')}>Show to manager</button>
          {online && (
            <button type="button" className="oo-btn ghost send" disabled={sending === current.id} onClick={() => sendToPos(current)}>
              <SendIcon size={16} /> {sending === current.id ? 'Sending…' : 'Send to POS'}
            </button>
          )}
          <button type="button" className="oo-icon" onClick={() => removeOrder(current)} aria-label="Delete order"><Trash2Icon size={16} /></button>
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
    const title = current ? `${current.place} · Round ${current.rounds.length + 1}` : `${newPlace?.place || ''} · New order`;
    return (
      <div className="oo-page oo-take">
        {statusBar}
        <div className="oo-head">
          <button type="button" className="oo-back" onClick={() => (current ? setView('table') : goHome())}><ArrowLeftIcon size={18} /> Back</button>
          <span className="oo-head-title">{title}</span>
        </div>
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
            {shownMenu.map(m => {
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
          <ClipboardListIcon size={18} /> My Orders <span className="wo-tab-count">{open.length}</span>
        </button>
      </div>

      {tab === 'tables' ? (
        <div className="page-body">
          <div className="oo-tables-bar">
            <TableSectionSelect value={section} onChange={setSection} counts={counts} />
            <button type="button" className="oo-btn ghost" onClick={openParcel}><ShoppingBagIcon size={16} /> Parcel</button>
          </div>
          <div className="wt-legend" style={{ marginBottom: 12 }}>
            <span className="wt-legend-dot" style={{ background: '#38a169' }} /><span>{shownTables.length - busyHere} Free</span>
            <span className="wt-legend-dot" style={{ background: '#FF6B35', marginLeft: 10 }} /><span>{busyHere} With order</span>
          </div>
          {!tables.length ? (
            <div className="empty-state card"><p>Tables are not saved on this phone yet. Open this screen once while online.</p></div>
          ) : (
            <div className="wt-grid">
              {shownTables.map(t => {
                const o = openByTable.get(t.tableNumber);
                const lines = o ? combined(o) : [];
                return (
                  <button key={t.tableNumber} type="button" className="wt-card"
                    style={{ background: o ? '#fff3ee' : '#f0fff4', borderColor: o ? '#F6AD55' : '#68d391' }}
                    onClick={() => openTable(t)}>
                    <div className="wt-card-label">TABLE</div>
                    <div className="wt-card-number">T{tableLabel(t.tableNumber)}</div>
                    <div className="wt-card-status">
                      <span className="wt-card-dot" style={{ background: o ? '#FF6B35' : '#38a169' }} />
                      <span style={{ color: o ? '#c05621' : '#276749', fontWeight: 700, fontSize: 12 }}>{o ? 'Occupied' : 'Free'}</span>
                    </div>
                    {o && <div className="wt-card-guests">{qtyOf(lines)} items · ₹{money(amountOf(lines))}</div>}
                    <div className="wt-card-cta" style={{ color: o ? '#c05621' : '#276749' }}>{o ? 'View / add' : 'Tap to order'}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="page-body">
          {open.length === 0 ? (
            <div className="empty-state card">
              <div className="icon"><ClipboardListIcon size={40} strokeWidth={1.5} /></div>
              <p style={{ fontWeight: 600 }}>No open offline orders</p>
              <p className="text-sm text-muted">Go to Tables to start one.</p>
            </div>
          ) : (
            <div className="wo-cards">
              {open.map(o => {
                const lines = combined(o);
                return (
                  <div key={o.id} className="wo-card" role="button" tabIndex={0}
                    onClick={() => { setCurrentId(o.id); setView('table'); }}
                    onKeyDown={e => e.key === 'Enter' && (setCurrentId(o.id), setView('table'))}>
                    <div className="wo-card-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="wo-table-chip">{o.place}</span>
                        <span className="badge badge-orange">Offline</span>
                      </div>
                      <strong style={{ color: '#FF6B35' }}>₹{money(amountOf(lines))}</strong>
                    </div>
                    <div className="wo-card-items">{lines.slice(0, 4).map(l => `${l.name} ×${l.quantity}`).join(' · ')}{lines.length > 4 ? ` +${lines.length - 4} more` : ''}</div>
                    <div className="wo-card-foot">
                      <span className="text-sm text-muted">{timeOf(o.createdAt)}</span>
                      <span className="text-sm text-muted">{o.rounds.length} {o.rounds.length === 1 ? 'round' : 'rounds'}</span>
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
