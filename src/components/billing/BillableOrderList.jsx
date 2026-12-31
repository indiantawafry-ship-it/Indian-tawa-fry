'use client';

import React from 'react';
import { ClipboardListIcon } from 'lucide-react';
import { tableLabel, typedGuestName } from '@/lib/tables';
import Loader from '../../components/shared/Loader';

// Open orders waiting for a bill. Tables that tapped "Call for Bill" are listed first.
export const sortForBilling = (orders) => [...orders].sort((a, b) => {
  if (a.billRequested !== b.billRequested) return a.billRequested ? -1 : 1;
  if (a.billRequested) return new Date(a.billRequestedAt) - new Date(b.billRequestedAt);
  return new Date(b.createdAt) - new Date(a.createdAt);
});

// A table's row: order, table, customer's name and [the captain who took the order]
export default function BillableOrderList({ orders, selectedId, onSelect, loading = false }) {
  if (loading) return <div className="card"><Loader compact label="Loading orders…" /></div>;
  if (orders.length === 0) {
    return (
      <div className="empty-state card">
        <div className="icon"><ClipboardListIcon size={40} strokeWidth={1.5} /></div>
        <p>No open orders to bill</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {sortForBilling(orders).map(o => {
        const isTakeaway = o.orderType === 'takeaway';
        const isSelected = selectedId === o._id;
        const accent = o.billRequested ? '#DD6B20' : isTakeaway ? '#805ad5' : '#FF6B35';
        return (
          <div key={o._id} onClick={() => onSelect(o)}
            style={{
              padding: 14, borderRadius: 10, cursor: 'pointer', transition: 'all 0.2s',
              border: `2px solid ${isSelected || o.billRequested ? accent : '#E2E8F0'}`,
              background: isSelected ? (isTakeaway ? '#FAF5FF' : '#fff3ee') : o.billRequested ? '#FFFBEB' : 'white'
            }}>
            <div className="flex-between">
              <strong>
                {isTakeaway
                  ? `Parcel ${o.takeawayToken ? `(${o.takeawayToken})` : `#${o.orderNumber}`}${o.customerName ? ` • ${o.customerName}` : ''}`
                  : `Order #${o.orderNumber} — Table ${[o.tableNumber, ...(o.joinedTables || [])].map(tableLabel).join(' + ')}${typedGuestName(o.customerName) ? ` • ${typedGuestName(o.customerName)}` : ''}${o.waiterName ? ` [${o.waiterName}]` : ''}`}
              </strong>
              <span className="badge badge-orange">₹{o.totalAmount}</span>
            </div>
            <div className="text-sm text-muted" style={{ marginTop: 4, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span>{o.items.length} items • <span style={{ textTransform: 'capitalize' }}>{o.status}</span></span>
              {o.billRequested && (
                <span className="badge" style={{ background: '#FEEBC8', color: '#9C4221', fontWeight: 700 }}>
                  Bill requested {o.billRequestedAt ? new Date(o.billRequestedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''}
                  {o.paymentPreference ? ` • ${o.paymentPreference.toUpperCase()}` : ''}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
