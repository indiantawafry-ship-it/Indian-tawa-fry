'use client';

import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { XIcon } from 'lucide-react';
import { billDiscount, computeTotals, printReceipt, receiptBillNo } from './receipt';
import { billLines, lineKey } from '@/lib/bill-lines';
import { billCustomerName, isOfflineName, tableLabel } from '@/lib/tables';
import DiscountBox from './DiscountBox';
import CustomerNameBox from './CustomerNameBox';

/**
 * Bill History → "Edit & Print": change the dishes of a bill that was already generated
 * (a dish spoilt, sent back or added later). The SAME bill is updated (same Bill No, same order)
 * and printed again. Dishes already on the bill keep their billed price; added dishes use the
 * menu price. The discount (% or ₹) and No GST can also be changed, as on the Billing page; they
 * are worked out again on the new amount.
 */
export default function EditBillModal({ bill, restaurant, onClose, onSaved }) {
  // One line per dish and price (the bill may list the same dish in more than one batch)
  const [lines, setLines] = useState(() => billLines(bill.items).map(l => ({ ...l, key: lineKey(l.name, l.price) })));
  const [menu, setMenu] = useState([]);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [customerName, setCustomerName] = useState(billCustomerName(bill.customerName));
  const nameChanged = customerName.trim() !== billCustomerName(bill.customerName);

  useEffect(() => {
    axios.get('/api/menu?available=true').then(r => setMenu(r.data || [])).catch(() => toast.error('Could not load the menu'));
  }, []);

  const changeQty = (key, delta) => setLines(prev => prev
    .map(l => (l.key === key ? { ...l, quantity: Math.max(0, l.quantity + delta) } : l)));
  const removeLine = (key) => setLines(prev => prev.map(l => (l.key === key ? { ...l, quantity: 0 } : l)));
  const addDish = (m) => {
    setLines(prev => {
      // Already on the bill: one more at its billed price (at two prices: the one that is today's price)
      const same = prev.filter(l => l.name.trim().toLowerCase() === m.name.trim().toLowerCase());
      const found = same.find(l => l.price === Number(m.price)) || same.at(-1);
      if (found) return prev.map(l => (l === found ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, { key: lineKey(m.name, m.price), name: m.name, price: Number(m.price) || 0, quantity: 1, menuItemId: m._id, added: true }];
    });
    setSearch('');
  };

  const kept = lines.filter(l => l.quantity > 0);
  const subtotal = Math.round(kept.reduce((n, l) => n + l.price * l.quantity, 0) * 100) / 100;
  // Discount and No GST, filled in from the bill (old bills only kept a ₹ amount)
  const settingsGst = restaurant?.gstRate ?? 5;
  const hadType = bill.discountType === 'percent' || bill.discountType === 'amount';
  const [discType, setDiscType] = useState(hadType ? bill.discountType : Number(bill.discountAmount) > 0 ? 'amount' : 'none');
  const [discValue, setDiscValue] = useState(hadType ? String(Number(bill.discountValue)) : Number(bill.discountAmount) > 0 ? String(Number(bill.discountAmount)) : '');
  const [discReason, setDiscReason] = useState(bill.discountReason || '');
  const [noGst, setNoGst] = useState(Number(bill.gstRate) === 0 && settingsGst > 0);
  const discount = discType === 'none' || !(Number(discValue) > 0)
    ? null
    : { type: discType, value: Number(discValue), reason: discReason.trim() };
  const tooMuch = discType === 'percent' && Number(discValue) > 100;
  const gstRate = noGst ? 0 : Number(bill.gstRate) > 0 ? Number(bill.gstRate) : settingsGst;
  const totals = computeTotals(subtotal, gstRate, tooMuch ? 0 : billDiscount(subtotal, discount));
  const discountChanged = (discount?.type || '') !== (hadType ? bill.discountType : '')
    || (discount?.value || 0) !== (hadType ? Number(bill.discountValue) : 0)
    || (discount?.reason || '') !== (hadType ? bill.discountReason || '' : '')
    || gstRate !== Number(bill.gstRate);
  const changed = nameChanged || discountChanged || totals.totalAmount !== Number(bill.totalAmount)
    || JSON.stringify(kept.map(l => [l.key, l.quantity])) !== JSON.stringify(billLines(bill.items).map(l => [lineKey(l.name, l.price), l.quantity]));

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return menu.filter(m => Number(m.price) > 0 && m.name.toLowerCase().includes(q)).slice(0, 8);
  }, [menu, search]);

  const save = async () => {
    if (!kept.length) { toast.error('A bill needs at least one dish'); return; }
    if (tooMuch) { toast.error('A discount cannot be more than 100%'); return; }
    if (saving) return;
    setSaving(true);
    // Open the print window now (still a user click), so pop-up blockers allow it
    const win = window.open('', '_blank', 'width=420,height=750');
    win?.document.write('<p style="font-family:Arial;padding:20px">Updating bill…</p>');
    try {
      const res = await axios.put(`/api/bills/${bill._id}`, {
        expectedUpdatedAt: bill.updatedAt,
        items: kept.map(l => ({ name: l.name, price: l.price, quantity: l.quantity, ...(l.menuItemId ? { menuItemId: l.menuItemId } : {}) })),
        discount,
        noGst,
        ...(nameChanged ? { customerName: customerName.trim() } : {}),
      });
      toast.success(`Bill No ${receiptBillNo(res.data)} updated`);
      printReceipt(res.data, restaurant, win);
      onSaved(res.data);
    } catch (err) {
      win?.close();
      toast.error(err.response?.data?.message || 'Could not update the bill');
      setSaving(false);
    }
  };

  const place = bill.orderType === 'takeaway' ? `Parcel ${bill.takeawayToken || ''}`.trim() : `Table ${tableLabel(bill.tableNumber)}`;
  const qtyBtn = { width: 30, height: 30, borderRadius: 6, border: '1.5px solid #E2E8F0', background: 'white', cursor: 'pointer', fontWeight: 700, fontSize: 16 };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="edit-bill-title"
        style={{ maxWidth: 560, width: '100%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="edit-bill-title">Edit Bill No {receiptBillNo(bill)} · {place}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><XIcon size={16} /></button>
        </div>
        <div className="modal-body">
          <p className="text-sm text-muted" style={{ marginTop: 0 }}>
            The same bill is updated (same Bill No, no new bill). Remove a spoilt dish, change a quantity or add a dish.
          </p>

          <div style={{ border: '1px solid #EDF2F7', borderRadius: 10, overflow: 'hidden', marginBottom: 12 }}>
            {lines.map(l => (
              <div key={l.key} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid #EDF2F7',
                opacity: l.quantity === 0 ? 0.45 : 1, background: l.added ? '#F0FFF4' : 'white',
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, textDecoration: l.quantity === 0 ? 'line-through' : 'none' }}>{l.name}</div>
                  <div className="text-sm text-muted">₹{l.price} each{l.added ? ' · added' : ''}{l.quantity === 0 ? ' · removed' : ''}</div>
                </div>
                <button type="button" style={qtyBtn} onClick={() => changeQty(l.key, -1)} aria-label={`One less ${l.name}`}>−</button>
                <span style={{ minWidth: 24, textAlign: 'center', fontWeight: 700 }}>{l.quantity}</span>
                <button type="button" style={qtyBtn} onClick={() => changeQty(l.key, 1)} aria-label={`One more ${l.name}`}>+</button>
                <strong style={{ minWidth: 70, textAlign: 'right' }}>₹{(l.price * l.quantity).toFixed(2)}</strong>
                {l.quantity > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" style={{ color: '#E53E3E', padding: '2px 8px' }}
                    onClick={() => removeLine(l.key)}>Remove</button>
                )}
              </div>
            ))}
          </div>

          <div style={{ position: 'relative', marginBottom: 14 }}>
            <input className="form-input" placeholder="+ Add a dish: type its name (e.g. naan)" value={search}
              onChange={e => setSearch(e.target.value)} aria-label="Search the menu to add a dish" />
            {matches.length > 0 && (
              <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 5, background: 'white', border: '1px solid #E2E8F0', borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.12)', maxHeight: 260, overflowY: 'auto' }}>
                {matches.map(m => (
                  <button key={m._id} type="button" onClick={() => addDish(m)}
                    style={{ display: 'flex', width: '100%', justifyContent: 'space-between', padding: '9px 12px', border: 'none', borderBottom: '1px solid #EDF2F7', background: 'white', cursor: 'pointer', textAlign: 'left', fontSize: 14 }}>
                    <span>{m.name}</span><strong>₹{m.price}</strong>
                  </button>
                ))}
              </div>
            )}
          </div>

          {!isOfflineName(bill.customerName) && (
            <div style={{ marginBottom: 14 }}><CustomerNameBox value={customerName} onChange={setCustomerName} /></div>
          )}

          <div style={{ border: '1px solid #EDF2F7', borderRadius: 10, padding: 12, marginBottom: 12 }}>
            <DiscountBox type={discType} value={discValue} reason={discReason} noGst={noGst} settingsGst={settingsGst}
              discountAmount={totals.discountAmount} tooMuch={tooMuch}
              onType={setDiscType} onValue={setDiscValue} onReason={setDiscReason} onNoGst={setNoGst} />
          </div>

          <div style={{ background: '#F7FAFC', borderRadius: 10, padding: '10px 14px', fontSize: 14 }}>
            <div className="flex-between"><span>Subtotal</span><span>₹{totals.subtotal.toFixed(2)}</span></div>
            {totals.discountAmount > 0 && <div className="flex-between"><span>Discount</span><span>-₹{totals.discountAmount.toFixed(2)}</span></div>}
            {totals.gstRate > 0 && <div className="flex-between"><span>GST {totals.gstRate}%</span><span>₹{totals.gstAmount.toFixed(2)}</span></div>}
            <div className="flex-between" style={{ fontWeight: 800, fontSize: 16, marginTop: 4 }}>
              <span>New total</span><span style={{ color: '#FF6B35' }}>₹{totals.totalAmount.toFixed(2)}</span>
            </div>
            <div className="text-sm text-muted" style={{ marginTop: 2 }}>Before: ₹{Number(bill.totalAmount).toFixed(2)}</div>
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-success" onClick={save} disabled={saving || !changed || !kept.length || tooMuch}>
            {saving ? 'Saving…' : `Save & Print — ₹${totals.totalAmount}`}
          </button>
        </div>
      </div>
    </div>
  );
}
