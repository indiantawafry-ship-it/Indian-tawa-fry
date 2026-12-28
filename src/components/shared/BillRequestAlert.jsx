'use client';

import { useEffect } from 'react';
import toast from 'react-hot-toast';
import { playChime, useSocket } from '../../context/SocketContext';
import { useAuth } from '../../context/AuthContext';
import { billRequestText } from '@/lib/tables';

// Admin / manager screens: a captain tapped "Send for Bill". The message stays for a minute, or
// until the bill is made; the table also waits at the top of Billing.
export default function BillRequestAlert() {
  const socket = useSocket();
  const { user } = useAuth();
  const canBill = ['admin', 'manager'].includes(user?.role);
  const myId = user?._id || user?.id;

  useEffect(() => {
    if (!socket || !canBill) return undefined;
    const idOf = (orderId) => `bill-request-${orderId}`;
    const onRequest = ({ order, by } = {}) => {
      if (!order || by?.id === myId) return;
      playChime();
      toast((t) => (
        <button type="button" onClick={() => toast.dismiss(t.id)} aria-label="Close message"
          style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
          {billRequestText(order, by?.name)}
        </button>
      ), { id: idOf(order._id), icon: '🧾', duration: 60000, style: { fontWeight: 700, fontSize: 15, border: '2px solid #DD6B20' } });
    };
    const onOrder = (order) => { if (order?._id && !order.billRequested) toast.dismiss(idOf(order._id)); };
    const onBill = (bill) => { if (bill?.orderId) toast.dismiss(idOf(bill.orderId)); };
    const handlers = { 'bill-requested': onRequest, 'order-updated': onOrder, 'order-status-updated': onOrder, 'bill-created': onBill };
    Object.entries(handlers).forEach(([e, fn]) => socket.on(e, fn));
    return () => Object.entries(handlers).forEach(([e, fn]) => socket.off(e, fn));
  }, [socket, canBill, myId]);

  return null;
}
