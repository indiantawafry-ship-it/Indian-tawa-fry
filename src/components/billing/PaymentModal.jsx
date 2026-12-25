'use client';

import React, { useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { BanknoteIcon, CreditCardIcon, SmartphoneIcon, XIcon } from 'lucide-react';
import { tableLabel } from '@/lib/tables';

const PAYMENT_OPTIONS = [
  { mode: 'cash', label: 'Cash', Icon: BanknoteIcon },
  { mode: 'card', label: 'Card', Icon: CreditCardIcon },
  { mode: 'upi', label: 'UPI', Icon: SmartphoneIcon },
];

// How the customer paid a billed order: saved on the bill, used by the reports and the Excel download.
// Opens by itself after a bill is printed (`justBilled`), and from Orders to change it later.
export default function PaymentModal({ orderId, orderNumber, orderType, takeawayToken, tableNumber, bill, justBilled = false, onClose, onSaved }) {
  const [saving, setSaving] = useState(false);

  const save = async (mode) => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await axios.put(`/api/orders/${orderId}/payment`, { paymentMode: mode });
      toast.success(`Order #${orderNumber} marked as paid by ${mode.toUpperCase()}`);
      onSaved(res.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the payment mode');
      setSaving(false);
    }
  };

  return (
    // Just billed: a click beside the box must not close it by accident
    <div className="modal-overlay" onClick={justBilled ? undefined : onClose}>
      <div className="modal" role="dialog" aria-label="How did the customer pay?" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>How did the customer pay?</h3>
          <button className="btn btn-ghost btn-sm" aria-label="Close" onClick={onClose}><XIcon size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ background: '#F7FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 14px', marginBottom: 18, fontSize: 13 }}>
            <div className="flex-between">
              <span className="text-muted">Order</span>
              <strong>#{orderNumber} — {orderType === 'takeaway' ? `Parcel ${takeawayToken || ''}` : `Table T${tableLabel(tableNumber)}`}</strong>
            </div>
            <div className="flex-between" style={{ marginTop: 4 }}>
              <span className="text-muted">Bill No</span>
              <strong>{bill.dailyBillNumber ?? bill.billNumber}</strong>
            </div>
            <div className="flex-between" style={{ marginTop: 4 }}>
              <span className="text-muted">Amount</span>
              <strong style={{ color: '#FF6B35' }}>₹{bill.totalAmount}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            {PAYMENT_OPTIONS.map(({ mode, label, Icon }) => (
              <button key={mode} disabled={saving} onClick={() => save(mode)}
                className={`btn btn-lg ${!justBilled && bill.paymentMode === mode ? 'btn-primary' : 'btn-ghost'}`}
                style={{ flex: 1, flexDirection: 'column', gap: 4, padding: '14px 8px' }}>
                <Icon size={22} />
                <span style={{ fontWeight: 700 }}>{label}</span>
              </button>
            ))}
          </div>
          {!justBilled && (
            <p className="text-sm text-muted" style={{ marginTop: 12, textAlign: 'center' }}>
              Currently: <strong style={{ textTransform: 'uppercase' }}>{bill.paymentMode}</strong>. Tap a method to change it.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
