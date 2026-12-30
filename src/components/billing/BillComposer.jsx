'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { billDiscount, computeTotals, printReceipt, receiptBillNo } from './receipt';
import { BillPaper } from './BillReceipt';
import DiscountBox from './DiscountBox';
import CustomerNameBox from './CustomerNameBox';
import { billCustomerName } from '@/lib/tables';

/**
 * Right-hand billing panel: an optional discount (% or ₹, e.g. for a friend), the bill exactly
 * as it will print, and one "Generate & Print Bill" button.
 * On a date with a discount set in Settings, that % is filled in; the cashier can change or
 * remove it (only one discount is ever applied).
 */
export default function BillComposer({ order, onBilled }) {
  const { restaurant } = useAuth();
  // "No GST (family visit)": this one bill is made with GST 0 %
  const [noGst, setNoGst] = useState(false);
  const settingsGst = restaurant?.gstRate ?? 5;
  const gstRate = noGst ? 0 : settingsGst;
  const [generating, setGenerating] = useState(false);
  // Filled in with the name the captain wrote, until the manager types here
  const [typedName, setTypedName] = useState(null);
  const customerName = typedName ?? billCustomerName(order.customerName);
  const [discType, setDiscType] = useState('none'); // 'none' | 'percent' | 'amount'
  const [discValue, setDiscValue] = useState('');
  const [discReason, setDiscReason] = useState('');

  // Today's discount from Settings, if any
  useEffect(() => {
    let live = true;
    axios.get('/api/discount-days').then(r => {
      const d = r.data?.todayDiscount;
      if (live && d) { setDiscType('percent'); setDiscValue(String(d.value)); setDiscReason(d.reason || ''); }
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  // The Bill No this bill will get (today's next number), shown on the preview
  const [nextBillNo, setNextBillNo] = useState(null);
  useEffect(() => {
    let live = true;
    axios.get('/api/bills/next-number').then(r => { if (live) setNextBillNo(r.data?.next ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [order._id]);

  const discount = discType === 'none' || !(Number(discValue) > 0)
    ? null
    : { type: discType, value: Number(discValue), reason: discReason.trim() };
  const tooMuch = discType === 'percent' && Number(discValue) > 100;
  const totals = computeTotals(order.totalAmount, gstRate, tooMuch ? 0 : billDiscount(order.totalAmount, discount));

  const generate = async () => {
    if (generating) return;
    if (tooMuch) { toast.error('A discount cannot be more than 100%'); return; }
    setGenerating(true);
    // Open the print window now, while the click is still a user action, so pop-up blockers allow it
    const printWindow = window.open('', '_blank', 'width=420,height=750');
    printWindow?.document.write('<p style="font-family:Arial;padding:20px">Preparing bill…</p>');
    try {
      const res = await axios.post('/api/bills', { orderId: order._id, paymentMode: order.paymentPreference || 'cash', discount, noGst, ...(typedName === null ? {} : { customerName: typedName.trim() }) });
      const bill = res.data;
      toast.success(`Bill No ${receiptBillNo(bill)} generated`);
      printReceipt(bill, restaurant, printWindow);
      onBilled(bill);
    } catch (err) {
      printWindow?.close();
      toast.error(err.response?.data?.message || 'Error generating bill');
      setGenerating(false);
    }
  };

  // The bill as it will print. The Bill No shown is today's next number; the final one is
  // given when the bill is generated (the same, unless another bill is generated first)
  const draftBill = {
    dailyBillNumber: nextBillNo,
    orderNumber: order.orderNumber,
    orderType: order.orderType === 'takeaway' ? 'takeaway' : 'dine_in',
    tableNumber: order.tableNumber,
    joinedTables: order.joinedTables || [],
    takeawayToken: order.takeawayToken,
    customerName,
    createdAt: new Date().toISOString(),
    items: order.items.map(i => ({ name: i.name, quantity: i.quantity, price: i.price, total: i.price * i.quantity })),
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    discountType: discount?.type || '',
    discountValue: discount?.value || 0,
    discountReason: discount?.reason || '',
    gstRate,
    gstAmount: totals.gstAmount,
    totalAmount: totals.totalAmount,
  };

  return (
    <div>
      <div className="card" style={{ marginBottom: 16, padding: 14 }}>
        <DiscountBox type={discType} value={discValue} reason={discReason} noGst={noGst} settingsGst={settingsGst}
          discountAmount={totals.discountAmount} tooMuch={tooMuch}
          onType={setDiscType} onValue={setDiscValue} onReason={setDiscReason} onNoGst={setNoGst} />
      </div>

      {/* The button sits above the bill, so the cashier does not have to scroll down to it */}
      <div className="card" style={{ marginBottom: 16, padding: 14 }}>
        <div style={{ marginBottom: 12 }}><CustomerNameBox value={customerName} onChange={setTypedName} /></div>
        <button className="btn btn-success w-full btn-lg" onClick={generate} disabled={generating}>
          {generating ? 'Generating…' : `Generate & Print Bill — ₹${totals.totalAmount}`}
        </button>
        <p className="text-sm text-muted" style={{ marginTop: 8, marginBottom: 0, textAlign: 'center' }}>
          Generate the bill only after collecting the payment.
        </p>
      </div>

      <BillPaper bill={draftBill} />
    </div>
  );
}
