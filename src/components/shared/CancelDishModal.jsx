'use client';

import React, { useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { XIcon } from 'lucide-react';
import { tableLabel } from '@/lib/tables';

export const CANCEL_REASONS = ['Customer changed mind', 'Wrong order', 'Item not available'];
const CUSTOM = 'custom';

// Waiter / admin: cancel a dish (or the whole order) the guest no longer wants.
// The dish comes off the order and the bill, the kitchen is alerted, and the reason is recorded.
//   dish: { name, maxQuantity }  — or wholeOrder
export default function CancelDishModal({ order, dish, wholeOrder = false, onClose, onDone }) {
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState(CANCEL_REASONS[0]);
  const [other, setOther] = useState('');
  const [saving, setSaving] = useState(false);

  const max = dish?.maxQuantity || 1;
  // A quick reason, or the manager's own words typed in the box
  const finalReason = reason === CUSTOM ? other.trim() : reason;
  const place = order.tableNumber ? `T-${tableLabel(order.tableNumber)}` : order.takeawayToken || 'Parcel';

  const submit = async () => {
    if (!finalReason) { toast.error('Choose a reason or write your own'); return; }
    setSaving(true);
    try {
      const res = await axios.post(`/api/orders/${order._id}/cancel`, wholeOrder
        ? { wholeOrder: true, reason: finalReason }
        : { items: [{ name: dish.name, quantity }], reason: finalReason });
      toast.success(wholeOrder || res.data?.status === 'cancelled'
        ? `Order #${order.orderNumber} cancelled`
        : `${quantity} × ${dish.name} cancelled and removed from the bill`);
      onDone?.(res.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not cancel');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1300 }} onClick={onClose}>
      <div className="modal" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{wholeOrder ? `Cancel order #${order.orderNumber}` : `Cancel ${dish.name}`}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><XIcon size={16} /></button>
        </div>
        <div className="modal-body">
          <p className="text-sm text-muted" style={{ marginBottom: 12 }}>
            {place} · {wholeOrder
              ? 'All dishes come off the order and the bill. The kitchen is told to stop.'
              : 'It comes off the order and the bill. The kitchen is told to stop.'}
          </p>

          {!wholeOrder && max > 1 && (
            <div className="flex-between" style={{ marginBottom: 14 }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>How many?</span>
              <div className="qty-control">
                <button className="qty-btn" onClick={() => setQuantity(q => Math.max(1, q - 1))}>−</button>
                <span className="qty-num">{quantity}</span>
                <button className="qty-btn" onClick={() => setQuantity(q => Math.min(max, q + 1))}>+</button>
              </div>
            </div>
          )}

          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Reason</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {CANCEL_REASONS.map(r => (
              <button key={r} type="button" aria-pressed={reason === r}
                className={`btn btn-sm ${reason === r ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setReason(r)}>{r}</button>
            ))}
          </div>
          <label htmlFor="cancel-own-reason" className="text-sm" style={{ display: 'block', fontWeight: 600, margin: '12px 0 6px' }}>
            Or write your own reason
          </label>
          <input id="cancel-own-reason" className="form-input" placeholder="e.g. Took too long, guest left early…"
            value={other} maxLength={120}
            style={reason === CUSTOM ? { borderColor: 'var(--primary)', boxShadow: '0 0 0 2px var(--primary-light)' } : undefined}
            onFocus={() => { if (other.trim()) setReason(CUSTOM); }}
            onChange={e => { setOther(e.target.value); setReason(e.target.value.trim() ? CUSTOM : CANCEL_REASONS[0]); }} />
          {reason === CUSTOM && (
            <div className="text-sm text-muted" style={{ marginTop: 4 }}>Your own reason will be saved.</div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Keep it</button>
          <button className="btn btn-danger" onClick={submit} disabled={saving}>
            {saving ? 'Cancelling…' : wholeOrder ? 'Cancel order' : `Cancel ${quantity} × ${dish.name}`}
          </button>
        </div>
      </div>
    </div>
  );
}
