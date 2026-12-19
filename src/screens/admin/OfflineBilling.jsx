'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeftIcon, CloudOffIcon, CloudIcon, DownloadIcon, MinusIcon, PencilIcon, PlusIcon, PrinterIcon, RefreshCwIcon, SearchIcon, Trash2Icon, XIcon } from 'lucide-react';
import { billDiscount, computeTotals } from '@/lib/billing-math';
import { getBillCopies, setBillCopies } from '@/components/billing/bill-copies';
import { printReceipt } from '@/components/billing/receipt';
import { tableLabel, TABLE_SECTIONS } from '@/lib/tables';
import { useServerOnline } from '@/lib/use-online';
import {
  kvGet, listBills, nextOfflineRef, pendingBills, putBill, refreshOfflineData, syncPendingBills,
} from '@/lib/offline-store';

// Offline Billing (manager PC): works with no internet. The menu and restaurant details come
// from this PC (saved while online); each bill is saved here as OFF-n, printed at once, and
// uploaded by itself when the internet is back.

const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
const PAY = [{ v: 'cash', l: 'Cash' }, { v: 'upi', l: 'UPI' }, { v: 'card', l: 'Card' }];

export default function OfflineBilling() {
  const online = useServerOnline();
  const [menu, setMenu] = useState([]);
  const [categories, setCategories] = useState([]);
  const [restaurant, setRestaurant] = useState(null);
  const [tables, setTables] = useState([]);
  const [cachedAt, setCachedAt] = useState(null);
  const [bills, setBills] = useState([]);
  const [ready, setReady] = useState(false);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [cart, setCart] = useState([]);
  const [place, setPlace] = useState('');     // '' = Parcel, else a table number
  const [payment, setPayment] = useState('cash');
  const [saving, setSaving] = useState(false);
  const [discount, setDiscount] = useState({ type: 'percent', value: '', reason: '' });
  const [noGst, setNoGst] = useState(false);
  const [copies, setCopies] = useState(2);
  const [editing, setEditing] = useState(null); // a waiting bill being changed

  useEffect(() => { setCopies(getBillCopies()); }, []);
  const [syncing, setSyncing] = useState(false);

  const loadLocal = useCallback(async () => {
    const [m, c, r, t, at, b] = await Promise.all([kvGet('menu'), kvGet('categories'), kvGet('restaurant'), kvGet('tables'), kvGet('cachedAt'), listBills()]);
    setMenu(m || []);
    setCategories(c || []);
    setRestaurant(r || null);
    setTables(t || []);
    setCachedAt(at || null);
    setBills(b);
    setReady(true);
  }, []);

  const sync = useCallback(async (quiet = false) => {
    if (!navigator.onLine) { if (!quiet) toast.error('No internet. Bills will upload when it is back.'); return; }
    // (when the server can't be reached the upload simply stops and retries later)
    setSyncing(true);
    try {
      const n = await syncPendingBills();
      if (n && !quiet) toast.success(`${n} offline ${n === 1 ? 'bill' : 'bills'} uploaded`);
      else if (n) toast.success(`${n} offline ${n === 1 ? 'bill' : 'bills'} uploaded`, { duration: 2500 });
    } finally {
      setSyncing(false);
      setBills(await listBills());
    }
  }, []);

  // Start: show what is saved on this PC at once, then refresh it and upload if online
  useEffect(() => {
    (async () => {
      await loadLocal();
      if (navigator.onLine && await refreshOfflineData()) await loadLocal();
      if (navigator.onLine) sync(true);
    })();
    try { navigator.storage?.persist?.(); } catch { /* not supported */ }
  }, [loadLocal, sync]);

  // Internet back: upload waiting bills and refresh the menu
  useEffect(() => {
    if (!online) return;
    sync(true);
    refreshOfflineData().then(ok => ok && loadLocal());
  }, [online, sync, loadLocal]);

  const cats = useMemo(() => {
    const used = new Set(menu.map(m => m.category));
    return categories.filter(c => used.has(c.name)).map(c => c.name);
  }, [menu, categories]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter(m => (!category || m.category === category) && (!q || m.name.toLowerCase().includes(q) || (m.code && m.code.toLowerCase() === q)));
  }, [menu, search, category]);

  const add = (m) => setCart(prev => {
    const f = prev.find(c => c.menuItemId === m._id);
    return f ? prev.map(c => (c.menuItemId === m._id ? { ...c, quantity: c.quantity + 1 } : c))
      : [...prev, { menuItemId: m._id, name: m.name, price: Number(m.price), quantity: 1 }];
  });
  const change = (id, d) => setCart(prev => prev.map(c => (c.menuItemId === id ? { ...c, quantity: c.quantity + d } : c)).filter(c => c.quantity > 0));

  const baseGst = restaurant ? Number(restaurant.gstRate ?? 5) : 5;
  const gstRate = noGst ? 0 : baseGst;
  const subtotal = cart.reduce((s, c) => s + c.price * c.quantity, 0);
  const discountGiven = Number(discount.value) > 0 ? { type: discount.type, value: Number(discount.value), reason: discount.reason.trim() } : null;
  const totals = computeTotals(subtotal, gstRate, billDiscount(subtotal, discountGiven));

  const resetBill = () => {
    setCart([]); setPlace(''); setPayment('cash'); setNoGst(false);
    setDiscount({ type: 'percent', value: '', reason: '' }); setEditing(null);
  };
  const pending = bills.filter(b => b.status === 'pending' || b.status === 'failed');

  // The bill as the receipt prints it (same layout as normal bills)
  const receiptOf = (b) => ({
    dailyBillNumber: b.offlineRef,
    createdAt: b.createdAt,
    orderType: b.tableNumber ? 'dine_in' : 'takeaway',
    tableNumber: b.tableNumber,
    takeawayToken: 'Counter',
    items: b.items,
    subtotal: b.subtotal,
    discountAmount: b.discountAmount || 0,
    discountType: b.discount?.type || '',
    discountValue: b.discount?.value || 0,
    discountReason: b.discount?.reason || '',
    gstRate: b.gstRate,
    gstAmount: b.gstAmount,
    totalAmount: b.totalAmount,
    paymentMode: b.paymentMode,
  });

  const saveAndPrint = async () => {
    if (!cart.length) { toast.error('Add at least one dish'); return; }
    if (saving) return;
    setSaving(true);
    // Open the print window inside the click, so the browser doesn't block it
    const win = window.open('', '_blank', 'width=420,height=750');
    try {
      // Editing keeps the bill's id, OFF number and time; a new bill gets the next OFF number
      const offlineRef = editing ? editing.offlineRef : await nextOfflineRef();
      const tableNumber = place ? Number(place) : null;
      const bill = {
        clientId: editing ? editing.clientId : (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`),
        offlineRef,
        createdAt: editing ? editing.createdAt : new Date().toISOString(),
        editedAt: editing ? new Date().toISOString() : undefined,
        discount: discountGiven,
        noGst,
        place: tableNumber ? `T${tableLabel(tableNumber)}` : 'Parcel',
        tableNumber,
        paymentMode: payment,
        items: cart.map(c => ({ ...c, total: Math.round(c.price * c.quantity * 100) / 100 })),
        ...totals,
        status: 'pending',
        error: '',
      };
      await putBill(bill);
      printReceipt(receiptOf(bill), restaurant || {}, win, copies);
      toast.success(editing ? `${offlineRef} updated` : `${offlineRef} saved on this PC`);
      resetBill();
      setBills(await listBills());
      if (navigator.onLine) sync(true);
    } catch (err) {
      win?.close();
      toast.error(`Could not save the bill: ${err?.message || err}`);
    } finally {
      setSaving(false);
    }
  };

  const reprint = (b) => printReceipt(receiptOf(b), restaurant || {}, null, 1);

  // Change a bill that is still waiting to upload (after upload: Billing → Bill History → Edit)
  const startEdit = (b) => {
    setEditing(b);
    setCart(b.items.map(i => ({ menuItemId: i.menuItemId, name: i.name, price: Number(i.price), quantity: i.quantity })));
    setPlace(b.tableNumber ? String(b.tableNumber) : '');
    setPayment(b.paymentMode);
    setNoGst(Boolean(b.noGst));
    setDiscount(b.discount ? { type: b.discount.type, value: String(b.discount.value), reason: b.discount.reason || '' } : { type: 'percent', value: '', reason: '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Cancel a waiting bill: it is kept here as Cancelled and never uploaded
  const cancelBill = async (b) => {
    if (!window.confirm(`Cancel ${b.offlineRef} (₹${money(b.totalAmount)})? It will not be uploaded.`)) return;
    await putBill({ ...b, status: 'cancelled', cancelledAt: new Date().toISOString() });
    if (editing?.clientId === b.clientId) resetBill();
    setBills(await listBills());
    toast.success(`${b.offlineRef} cancelled`);
  };

  // Backup of the waiting bills as a file (in case this browser's data is ever cleared)
  const exportPending = async () => {
    const list = await pendingBills();
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `offline-bills-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const tablesBySection = TABLE_SECTIONS.map(s => ({ ...s, list: tables.filter(t => (t.section || 'dastarkhan') === s.value) })).filter(s => s.list.length);
  const half = totals.gstAmount / 2;

  return (
    <div className="ob-page">
      <div className={`ob-status ${online ? 'is-online' : 'is-offline'}`}>
        <span className="ob-status-main">
          {online ? <CloudIcon size={18} /> : <CloudOffIcon size={18} />}
          {online ? 'Online' : 'Offline · bills are saved on this PC'}
        </span>
        <span className="ob-status-side">
          {pending.length > 0 ? `${pending.length} ${pending.length === 1 ? 'bill' : 'bills'} waiting to upload` : 'All bills uploaded'}
          <button type="button" className="ob-mini" onClick={() => sync(false)} disabled={syncing || !online}>
            <RefreshCwIcon size={14} /> {syncing ? 'Uploading…' : 'Sync now'}
          </button>
          {pending.length > 0 && (
            <button type="button" className="ob-mini" onClick={exportPending}><DownloadIcon size={14} /> Backup</button>
          )}
        </span>
      </div>

      <div className="page-header">
        {/* A full page load on purpose: with no internet the saved offline page opens instead */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="ob-back" href="/admin/billing"><ArrowLeftIcon size={16} /> Back to POS</a>
        <h1>Offline Billing</h1>
        <span className="text-sm text-muted">
          Use when the internet is down. Bills are numbered OFF-1, OFF-2…
          {cachedAt && ` · Menu saved ${new Date(cachedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
        </span>
      </div>

      {!ready ? (
        <div className="loading-center"><div className="spinner" /></div>
      ) : !menu.length ? (
        <div className="empty-state card" style={{ margin: 16 }}>
          <p style={{ fontWeight: 700 }}>The menu is not saved on this PC yet</p>
          <p className="text-sm text-muted">Open this page once while the internet works, and it will be ready for offline use.</p>
        </div>
      ) : (
        <div className="ob-layout">
          {/* ── Menu ── */}
          <section className="ob-menu">
            <div className="ob-search">
              <SearchIcon size={18} />
              <input placeholder="Search dish or code…" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <div className="ob-cats">
              <button type="button" className={!category ? 'active' : ''} onClick={() => setCategory('')}>All</button>
              {cats.map(c => <button key={c} type="button" className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>{c}</button>)}
            </div>
            <div className="ob-grid">
              {shown.map(m => {
                const inCart = cart.find(c => c.menuItemId === m._id);
                return (
                  <button key={m._id} type="button" className={`ob-dish ${inCart ? 'in-cart' : ''}`} onClick={() => add(m)}>
                    <span className="ob-dish-name"><span className={`ob-veg ${m.isVeg ? 'veg' : 'nonveg'}`} />{m.name}</span>
                    <span className="ob-dish-price">₹{Number(m.price)}</span>
                    {inCart && <span className="ob-dish-qty">{inCart.quantity}</span>}
                  </button>
                );
              })}
              {!shown.length && <p className="text-muted" style={{ padding: 12 }}>No dish found.</p>}
            </div>
          </section>

          {/* ── Bill ── */}
          <aside className="ob-bill card">
            {editing && (
              <div className="ob-editing">
                <span>Editing <strong>{editing.offlineRef}</strong></span>
                <button type="button" onClick={resetBill}><XIcon size={14} /> Cancel edit</button>
              </div>
            )}
            <label className="form-label">Table / Parcel</label>
            <select className="form-select" value={place} onChange={e => setPlace(e.target.value)}>
              <option value="">Parcel / Counter</option>
              {tablesBySection.map(s => (
                <optgroup key={s.value} label={s.label}>
                  {s.list.map(t => <option key={t.tableNumber} value={t.tableNumber}>Table {tableLabel(t.tableNumber)}</option>)}
                </optgroup>
              ))}
            </select>

            <div className="ob-lines">
              {!cart.length && <p className="text-muted text-sm" style={{ padding: '12px 0' }}>Tap dishes to add them.</p>}
              {cart.map(c => (
                <div key={c.menuItemId} className="ob-line">
                  <span className="ob-line-name">{c.name}<small>₹{c.price} each</small></span>
                  <span className="ob-qty">
                    <button type="button" onClick={() => change(c.menuItemId, -1)} aria-label="Less">{c.quantity === 1 ? <Trash2Icon size={15} /> : <MinusIcon size={15} />}</button>
                    <strong>{c.quantity}</strong>
                    <button type="button" onClick={() => change(c.menuItemId, 1)} aria-label="More"><PlusIcon size={15} /></button>
                  </span>
                  <span className="ob-line-total">₹{money(c.price * c.quantity)}</span>
                </div>
              ))}
            </div>

            <div className="ob-extras">
              <div className="ob-discount">
                <span className="form-label" style={{ margin: 0 }}>Discount</span>
                <div className="ob-seg">
                  <button type="button" className={discount.type === 'percent' ? 'active' : ''} onClick={() => setDiscount(d => ({ ...d, type: 'percent' }))}>%</button>
                  <button type="button" className={discount.type === 'amount' ? 'active' : ''} onClick={() => setDiscount(d => ({ ...d, type: 'amount' }))}>₹</button>
                </div>
                <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                  value={discount.value} onChange={e => setDiscount(d => ({ ...d, value: e.target.value }))} />
              </div>
              {Number(discount.value) > 0 && (
                <input className="form-input" placeholder="Reason (optional)" maxLength={80}
                  value={discount.reason} onChange={e => setDiscount(d => ({ ...d, reason: e.target.value }))} />
              )}
              <label className="ob-check">
                <input type="checkbox" checked={noGst} onChange={e => setNoGst(e.target.checked)} />
                No GST on this bill (family visit)
              </label>
            </div>

            <div className="ob-totals">
              <div><span>Total</span><span>₹{money(totals.subtotal)}</span></div>
              {totals.discountAmount > 0 && <div className="ob-disc"><span>Discount{discountGiven?.type === 'percent' ? ` (${discountGiven.value}%)` : ''}</span><span>-₹{money(totals.discountAmount)}</span></div>}
              {gstRate > 0 && <div><span>CGST @ {gstRate / 2}%</span><span>₹{money(half)}</span></div>}
              {gstRate > 0 && <div><span>SGST @ {gstRate / 2}%</span><span>₹{money(half)}</span></div>}
              <div className="ob-grand"><span>Net Payable</span><span>₹{money(totals.totalAmount)}</span></div>
            </div>

            <div className="ob-pay">
              {PAY.map(p => <button key={p.v} type="button" className={payment === p.v ? 'active' : ''} onClick={() => setPayment(p.v)}>{p.l}</button>)}
            </div>
            <div className="ob-copies">
              <span>Print copies</span>
              {[1, 2, 3].map(n => (
                <button key={n} type="button" className={copies === n ? 'active' : ''} onClick={() => { setCopies(n); setBillCopies(n); }}>{n}</button>
              ))}
            </div>
            <button type="button" className="ob-save" disabled={saving || !cart.length} onClick={saveAndPrint}>
              <PrinterIcon size={20} /> {saving ? 'Saving…' : editing ? 'Update & Print' : 'Save & Print'}
            </button>
          </aside>
        </div>
      )}

      {/* ── Bills made on this PC ── */}
      {bills.length > 0 && (
        <section className="ob-history card">
          <h3>Offline bills on this PC</h3>
          <div className="table-wrapper">
            <table>
              <thead><tr><th>Bill</th><th>Table</th><th>Total</th><th>Payment</th><th>Time</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {bills.slice(0, 30).map(b => (
                  <tr key={b.clientId}>
                    <td><strong>{b.offlineRef}</strong></td>
                    <td>{b.place}</td>
                    <td>₹{money(b.totalAmount)}</td>
                    <td style={{ textTransform: 'uppercase' }}>{b.paymentMode}</td>
                    <td>{new Date(b.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td>
                      {b.status === 'uploaded'
                        ? <span className="badge badge-green">Uploaded · Bill {b.serverBillNumber}</span>
                        : b.status === 'cancelled'
                          ? <span className="badge badge-gray">Cancelled</span>
                        : b.status === 'failed'
                          ? <span className="badge badge-red" title={b.error}>Not uploaded: {b.error}</span>
                          : <span className="badge badge-orange" title={b.error}>Waiting to upload</span>}
                    </td>
                    <td>
                      <div className="ob-actions">
                        {b.status !== 'cancelled' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => reprint(b)}><PrinterIcon size={14} /> Reprint</button>}
                        {(b.status === 'pending' || b.status === 'failed') && (
                          <>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEdit(b)}><PencilIcon size={14} /> Edit</button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => cancelBill(b)}><XIcon size={14} /> Cancel</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
