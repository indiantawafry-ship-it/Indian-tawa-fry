'use client';

import { useEffect } from 'react';
import toast from 'react-hot-toast';
import { playChime, useSocket } from '../../context/SocketContext';
import { useAuth } from '../../context/AuthContext';
import { isMyOrder } from '@/lib/my-order';
import { tableLabel } from '@/lib/tables';

// Captain screens: an alert as soon as the kitchen ticks a dish Ready,
// e.g. "T1.1: Tomato Soup ready ✅", so dishes can be served as they come out.
// Only the captain who took the order gets it.
export default function DishReadyAlert() {
  const socket = useSocket();
  const { user } = useAuth();

  useEffect(() => {
    if (!socket) return;
    const onReady = ({ order, ready, items } = {}) => {
      if (!ready || !order || !items?.length || !isMyOrder(order, user)) return;
      const place = order.orderType === 'takeaway' ? (order.takeawayToken || `Parcel #${order.orderNumber}`) : `T${tableLabel(order.tableNumber)}`;
      const dishes = items.map(i => `${i.quantity > 1 ? `${i.quantity} × ` : ''}${i.name}${i.tableNumber && i.tableNumber !== order.tableNumber ? ` (for T${tableLabel(i.tableNumber)})` : ''}`).join(', ');
      playChime();
      toast.success(`${place}: ${dishes} ready ✅`, {
        id: `ready-${order._id}-${items.map(i => i.name).join('|')}`,
        duration: 8000,
        style: { fontWeight: 700, fontSize: 15 },
      });
    };
    socket.on('items-ready', onReady);
    return () => socket.off('items-ready', onReady);
  }, [socket, user]);

  return null;
}
