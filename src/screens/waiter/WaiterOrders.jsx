'use client';

import React, { useState } from 'react';
import { CheckIcon, ClipboardListIcon } from 'lucide-react';
import { tableLabel } from '@/lib/tables';
import { readyDishes, useCaptainOrders } from './WaiterLayout';

// Captain "My Orders": the ready food first (dish by dish, with Serve buttons), then every
// running order with each dish coloured by where it is: Waiting, Cooking, Ready or Served.

const STATUS_COLORS = {
  awaiting:  'badge-red',
  pending:   'badge-orange',
  accepted:  'badge-blue',
  preparing: 'badge-purple',
  ready:     'badge-green',
  served:    'badge-green',
  completed: 'badge-gray',
  cancelled: 'badge-red',
};
const STATUS_LABEL = { pending: 'New', accepted: 'New', preparing: 'Cooking', ready: 'Ready', served: 'Served' };

// Waiting = in the kitchen's New tab; Cooking = the kitchen started it
const isStarted = (o, i) => (i.started ?? (i.ready || !['pending', 'accepted'].includes(o.status)));
const dishState = (o, i) => (i.served ? 'served' : i.ready ? 'ready' : isStarted(o, i) ? 'cooking' : 'waiting');
const STATE = {
  ready:   { label: 'Ready',   order: 0 },
  cooking: { label: 'Cooking', order: 1 },
  waiting: { label: 'Waiting', order: 2 },
  served:  { label: 'Served',  order: 3 },
};

const placeOf = (o) => (o.orderType === 'takeaway'
  ? `Parcel${o.takeawayToken ? ` ${o.takeawayToken}` : ''}`
  : `T${[o.tableNumber, ...(o.joinedTables || [])].map(tableLabel).join(' + T')}`);
const fmt = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

export default function WaiterOrders() {
  const { orders, loading, serveItems } = useCaptainOrders();
  const [openId, setOpenId] = useState(null);

  const readyOrders = orders.filter(o => readyDishes(o).length > 0);
  const readyTotal = readyOrders.reduce((n, o) => n + readyDishes(o).length, 0);
  // Tables with food waiting at the kitchen first, then the newest
  const sorted = [...orders].sort((a, b) =>
    (readyDishes(b).length > 0) - (readyDishes(a).length > 0) || new Date(b.createdAt) - new Date(a.createdAt));

  return (
    <div>
      {/* ── Header ── */}
      <div className="page-header">
        <h1>My Orders</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="text-sm text-muted">{orders.length} active</span>
          {readyTotal > 0 && <span className="wo-ready-pill">{readyTotal} {readyTotal === 1 ? 'dish' : 'dishes'} ready!</span>}
        </div>
      </div>

      <div className="page-body">
        {loading ? (
          <div className="loading-center"><div className="spinner" /></div>
        ) : orders.length === 0 ? (
          <div className="empty-state card">
            <div className="icon"><ClipboardListIcon size={40} strokeWidth={1.5} /></div>
            <p style={{ fontWeight: 600, marginBottom: 4 }}>No active orders</p>
            <p className="text-sm text-muted">Go to Tables to start a new order.</p>
          </div>
        ) : (
          <>
            {/* ── Ready to serve: the actual dishes, per table ── */}
            {readyOrders.length > 0 && (
              <div className="wo-ready-banner">
                <div className="wo-ready-title">Ready to Serve · pick up from the kitchen</div>
                {readyOrders.map(o => {
                  const ready = readyDishes(o);
                  const stillCooking = o.items.filter(i => !i.served && !i.ready).length;
                  return (
                    <div key={o._id} className="wo-ready-table">
                      <div className="wo-ready-head">
                        <span className="wo-ready-place">{placeOf(o)}</span>
                        <span className="text-sm text-muted">#{o.orderNumber}{stillCooking > 0 ? ` · ${stillCooking} still in kitchen` : ''}</span>
                      </div>
                      {ready.map(i => (
                        <div key={i._id} className="wo-ready-dish">
                          <span className="wo-ready-qty">{i.quantity}</span>
                          <span className="wo-ready-name">
                            {i.name}
                            {i.tableNumber && i.tableNumber !== o.tableNumber && <span className="wo-for">for T{tableLabel(i.tableNumber)}</span>}
                            {i.notes && <span className="wo-note">{i.notes}</span>}
                          </span>
                          <button type="button" className="btn btn-success wo-serve-one" onClick={() => serveItems(o, [i])}>
                            <CheckIcon size={16} strokeWidth={3} /> Serve
                          </button>
                        </div>
                      ))}
                      {ready.length > 1 && (
                        <button type="button" className="btn btn-success wo-serve-btn wo-serve-all" onClick={() => serveItems(o, ready)}>
                          Serve all {ready.length} dishes
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* ── All running orders ── */}
            <div className="wo-cards">
              {sorted.map(o => {
                const counts = { ready: 0, cooking: 0, waiting: 0, served: 0 };
                o.items.forEach(i => { counts[dishState(o, i)] += 1; });
                const dishes = [...o.items].sort((a, b) => STATE[dishState(o, a)].order - STATE[dishState(o, b)].order);
                const open = openId === o._id;
                return (
                  <div key={o._id}
                    className={`wo-card${counts.ready ? ' wo-card-has-ready' : ''}${open ? ' wo-card-selected' : ''}`}
                    onClick={() => setOpenId(open ? null : o._id)}
                    role="button" tabIndex={0}
                    onKeyDown={e => e.key === 'Enter' && setOpenId(open ? null : o._id)}>

                    <div className="wo-card-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="wo-order-num">#{o.orderNumber}</span>
                        <span className="wo-table-chip">{placeOf(o)}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className={`badge ${STATUS_COLORS[o.status]}`}>{STATUS_LABEL[o.status] || o.status}</span>
                        <strong style={{ color: '#FF6B35' }}>₹{o.totalAmount}</strong>
                      </div>
                    </div>

                    {/* How many dishes are where */}
                    <div className="wo-counts">
                      {['ready', 'cooking', 'waiting', 'served'].filter(s => counts[s]).map(s => (
                        <span key={s} className={`wo-count c-${s}`}>{counts[s]} {STATE[s].label}</span>
                      ))}
                    </div>

                    {/* Every dish, coloured by state (ready first) */}
                    <div className="wo-dish-chips">
                      {(open ? dishes : dishes.slice(0, 6)).map(i => (
                        <span key={i._id} className={`wo-chip c-${dishState(o, i)}`}>
                          {i.quantity} × {i.name}
                        </span>
                      ))}
                      {!open && dishes.length > 6 && <span className="wo-chip c-more">+{dishes.length - 6} more</span>}
                    </div>

                    <div className="wo-card-foot">
                      <span className="text-sm text-muted">{fmt(o.createdAt)}</span>
                      {o.customerCount > 0 && o.orderType !== 'takeaway' && (
                        <span className="text-sm text-muted">{o.customerCount} {o.customerCount === 1 ? 'guest' : 'guests'}</span>
                      )}
                      <span className="wo-collapse-hint">{open ? '▲ Less' : '▼ Details'}</span>
                    </div>

                    {open && (
                      <div className="wo-inline-detail" onClick={e => e.stopPropagation()}>
                        <hr className="wo-hr" />
                        {dishes.map(i => {
                          const s = dishState(o, i);
                          return (
                            <div key={i._id} className="wo-detail-item">
                              <div style={{ flex: 1 }}>
                                <div style={{ fontWeight: 600, fontSize: 13 }}>
                                  {i.name}
                                  {i.tableNumber && i.tableNumber !== o.tableNumber && <span className="wo-for">for T{tableLabel(i.tableNumber)}</span>}
                                </div>
                                {i.notes && <div style={{ fontSize: 11, color: '#FF6B35', fontStyle: 'italic' }}>{i.notes}</div>}
                              </div>
                              <span className={`wo-state c-${s}`}>{STATE[s].label}</span>
                              <span style={{ fontSize: 13, color: '#718096' }}>×{i.quantity}</span>
                              <strong style={{ fontSize: 13, color: '#FF6B35' }}>₹{i.price * i.quantity}</strong>
                            </div>
                          );
                        })}
                        <div className="wo-detail-total">
                          <span>Total</span>
                          <strong style={{ color: '#FF6B35' }}>₹{o.totalAmount}</strong>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
