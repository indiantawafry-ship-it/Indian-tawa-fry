'use client';

import React, { useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { BanknoteIcon, SmartphoneIcon, WalletIcon, XIcon } from 'lucide-react';
import { paymentText, restOf } from '@/lib/payments';
import { tableLabel } from '@/lib/tables';

const PAYMENT_OPTIONS = [
  { mode: 'cash', label: 'Cash', Icon: BanknoteIcon },
  { mode: 'upi', label: 'UPI', Icon: SmartphoneIcon },
  { mode: 'both', label: 'Both', Icon: WalletIcon },
];

// How the customer paid a billed order: saved on the bill, used by the reports and the Excel download.
// Opens by itself after a bill is printed (`justBilled`), and from Orders to change it later.
export default function PaymentModal({ orderId, orderNumber, orderType, takeawayToken, tableNumber, bill, justBilled = false, onClose, onSaved }) {
  const [saving, setSaving] = useState(false);
  // Paid both ways: how much by UPI and how much in cash
  const wasBoth = !justBilled && bill.paymentMode === 'both';
  const [splitting, setSplitting] = useState(wasBoth);
  const [upi, setUpi] = useState(wasBoth ? String(bill.upiAmount) : '');
  const [cash, setCash] = useState(wasBoth ? String(bill.cashAmount) : '');
  // Typing one amount fills in the other
  const type = (value, setThis, setOther) => {
    const v = value.replace(/[^\d.]/g, '');
    setThis(v);
    setOther(restOf(bill.totalAmount, v));
  };
  const splitOk = restOf(bill.totalAmount, upi) !== '' && Number(restOf(bill.totalAmount, upi)) === Number(cash);

  const save = async (mode, amounts = {}) => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await axios.put(`/api/orders/${orderId}/payment`, { paymentMode: mode, ...amounts });
      toast.success(`Order #${orderNumber} marked as paid by ${paymentText({ paymentMode: mode, ...amounts })}`);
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
              <strong>#{orderNumber} — {orderType === 'takeaway' ? `Parcel ${takeawayToken || ''}` : `Table ${tableLabel(tableNumber)}`}</strong>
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
              <button key={mode} disabled={saving} onClick={() => (mode === 'both' ? setSplitting(true) : save(mode))}
                aria-pressed={mode === 'both' ? splitting : undefined}
                className={`btn btn-lg ${(splitting ? mode === 'both' : !justBilled && bill.paymentMode === mode) ? 'btn-primary' : 'btn-ghost'}`}
                style={{ flex: 1, flexDirection: 'column', gap: 4, padding: '14px 8px' }}>
                <Icon size={22} />
                <span style={{ fontWeight: 700 }}>{label}</span>
              </button>
            ))}
          </div>
          {splitting && (
            <form style={{ marginTop: 16 }} onSubmit={e => { e.preventDefault(); if (splitOk) save('both', { upiAmount: Number(upi), cashAmount: Number(cash) }); }}>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <label className="form-label" htmlFor="pay-upi">UPI amount (₹)</label>
                  <input id="pay-upi" className="form-input" inputMode="decimal" autoComplete="off" autoFocus placeholder="0"
                    value={upi} onChange={e => type(e.target.value, setUpi, setCash)} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <label className="form-label" htmlFor="pay-cash">Cash amount (₹)</label>
                  <input id="pay-cash" className="form-input" inputMode="decimal" autoComplete="off" placeholder="0"
                    value={cash} onChange={e => type(e.target.value, setCash, setUpi)} />
                </div>
              </div>
              <p className="text-sm" role="status" style={{ margin: '8px 0 12px', color: (upi || cash) && !splitOk ? '#C53030' : '#718096' }}>
                {(upi || cash) && !splitOk ? `Each amount must be more than 0 and less than ₹${bill.totalAmount}.` : 'Type one amount. The other fills in by itself.'}
              </p>
              <button type="submit" className="btn btn-primary btn-lg w-full" disabled={saving || !splitOk}>{saving ? 'Saving...' : 'Save'}</button>
            </form>
          )}
          {!justBilled && (
            <p className="text-sm text-muted" style={{ marginTop: 12, textAlign: 'center' }}>
              Currently: <strong>{paymentText(bill)}</strong>. Tap a method to change it.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
