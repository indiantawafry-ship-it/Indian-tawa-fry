'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { useSocket } from '../../context/SocketContext';
import { useAuth } from '../../context/AuthContext';
import { canOpenOrder, isMyOrder } from '@/lib/my-order';
import { BellRingIcon, CheckIcon, ClipboardListIcon, XIcon } from 'lucide-react';
import { tableLabel } from '@/lib/tables';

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

const placeOf = (o) => (o.orderType === 'takeaway'
  ? `Parcel${o.takeawayToken ? ` ${o.takeawayToken}` : ''}`
  : `${[o.tableNumber, ...(o.joinedTables || [])].map(tableLabel).join(' + ')}`);

export default function WaiterOrders() {
  const [allOrders, setOrders]  = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading]   = useState(true);
  const socket = useSocket();
  const { user } = useAuth();
  // A captain sees only their own orders; admin / manager in Captain View see all
  const orders = allOrders.filter(o => canOpenOrder(o, user));

  const load = async () => {
    try {
      const res = await axios.get('/api/orders?active=true');
      setOrders(res.data);
    } catch {
      toast.error('Could not load orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!socket) return;
    // Keep My Orders and Ready live: add new orders, update changed ones, drop billed / cancelled
    const upsert = (updated) => {
      if (!updated?._id) return;
      const closed = ['completed', 'cancelled'].includes(updated.status);
      setOrders(prev => {
        if (closed) return prev.filter(o => o._id !== updated._id);
        return prev.some(o => o._id === updated._id)
          ? prev.map(o => (o._id === updated._id ? updated : o))
          : [updated, ...prev];
      });
      if (selected?._id === updated._id) setSelected(closed ? null : updated);
    };
    const withOrder = ({ order } = {}) => upsert(order);
    const handlers = {
      'new-order': upsert,             // a captain placed an order
      'order-updated': upsert,         // dishes added / changed
      'order-status-updated': upsert,  // kitchen step, served, billed, cancelled
      'items-ready': withOrder,        // the kitchen ticked a dish Ready -> shows in Ready
      'items-served': withOrder,       // dishes served (here or by another captain)
      'table-shifted': withOrder,      // the order moved to another table
      'items-cancelled': load,         // dishes cancelled: reload the list
    };
    Object.entries(handlers).forEach(([e, fn]) => socket.on(e, fn));
    return () => Object.entries(handlers).forEach(([e, fn]) => socket.off(e, fn));
  }, [socket, selected]);

  const markServed = async (id) => {
    try {
      await axios.put(`/api/orders/${id}/status`, { status: 'served' });
      toast.success('Marked as served');
      setSelected(null);
      load();
    } catch {
      toast.error('Could not update order');
    }
  };

  // Ready to Serve: dishes of this captain's own orders that the kitchen finished and that
  // haven't gone to the table yet
  const readyOf = (o) => o.items.filter(i => i.ready && !i.served);
  const readyOrders = orders.filter(o => isMyOrder(o, user) && readyOf(o).length > 0);
  const readyDishCount = readyOrders.reduce((n, o) => n + readyOf(o).reduce((m, i) => m + i.quantity, 0), 0);
  const [serving, setServing] = useState({});
  // Two sections: the order list, and the food-ready notifications
  const [view, setView] = useState('orders');

  // Served: marks just the ready dishes of this table as served
  const serveReady = async (o) => {
    const dishes = readyOf(o);
    setServing(s => ({ ...s, [o._id]: true }));
    try {
      const res = await axios.post(`/api/orders/${o._id}/serve-items`, { itemIds: dishes.map(i => i._id) });
      setOrders(prev => prev.map(x => (x._id === res.data._id ? res.data : x)));
      toast.success(`${placeOf(o)} served`, { duration: 2000 });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not mark as served');
    } finally {
      setServing(s => { const n = { ...s }; delete n[o._id]; return n; });
    }
  };
  const fmt = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  return (
    <div>
      {/* ── Header ── */}
      <div className="page-header">
        <h1>My Orders</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="text-sm text-muted">{orders.length} active</span>
          {readyDishCount > 0 && (
            <button type="button" className="wo-ready-pill" style={{ border: 'none', cursor: 'pointer' }} onClick={() => setView('ready')}>
              {readyDishCount} ready!
            </button>
          )}
        </div>
      </div>

      {/* ── Two sections ── */}
      <div className="wo-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === 'orders'} className={`wo-tab ${view === 'orders' ? 'active' : ''}`} onClick={() => setView('orders')}>
          <ClipboardListIcon size={18} /> My Orders <span className="wo-tab-count">{orders.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={view === 'ready'}
          className={`wo-tab wo-tab-ready ${view === 'ready' ? 'active' : ''} ${readyDishCount > 0 && view !== 'ready' ? 'has-ready' : ''}`} onClick={() => setView('ready')}>
          <BellRingIcon size={18} /> Ready <span className="wo-tab-count">{readyDishCount}</span>
        </button>
      </div>

      <div className="page-body">
        {view === 'ready' ? (
          readyOrders.length === 0 ? (
            <div className="empty-state card">
              <div className="icon"><BellRingIcon size={40} strokeWidth={1.5} /></div>
              <p style={{ fontWeight: 600, marginBottom: 4 }}>No food ready right now</p>
              <p className="text-sm text-muted">When the kitchen finishes a dish, it shows up here.</p>
            </div>
          ) : (
            <div className="rs-grid">
              {readyOrders.map(o => {
                const dishes = readyOf(o);
                const qty = dishes.reduce((n, i) => n + i.quantity, 0);
                const inKitchen = o.items.filter(i => !i.served && !i.ready).length;
                const readyAt = Math.max(...dishes.map(i => (i.readyAt ? new Date(i.readyAt).getTime() : 0)));
                const mins = readyAt ? Math.max(0, Math.floor((Date.now() - readyAt) / 60000)) : null;
                return (
                  <div key={o._id} className="rs-card rs-note">
                    <div className="rs-note-top">
                      <BellRingIcon size={18} />
                      <span>Food ready{mins !== null ? ` · ${mins < 1 ? 'just now' : `${mins} min ago`}` : ''}</span>
                      <span className="rs-order">#{o.orderNumber}</span>
                    </div>
                    <div className="rs-place">{placeOf(o)}</div>
                    <ul className="rs-dishes">
                      {dishes.map(i => (
                        <li key={i._id}>
                          <span className="rs-qty">{i.quantity}×</span>
                          <span className="rs-name">
                            {i.name}
                            {i.tableNumber && i.tableNumber !== o.tableNumber && <em> · for {tableLabel(i.tableNumber)}</em>}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {inKitchen > 0 && <div className="rs-more">{inKitchen} more {inKitchen === 1 ? 'dish' : 'dishes'} still in the kitchen</div>}
                    <button type="button" className="rs-serve" disabled={Boolean(serving[o._id])} onClick={() => serveReady(o)}>
                      <CheckIcon size={22} strokeWidth={3} />
                      {serving[o._id] ? 'Serving…' : `Click to serve · ${placeOf(o)}`}
                    </button>
                    <div className="rs-serve-sub">{qty} {qty === 1 ? 'dish' : 'dishes'} to take to {o.orderType === 'takeaway' ? 'the counter' : 'the table'}</div>
                  </div>
                );
              })}
            </div>
          )
        ) : loading ? (
          <div className="loading-center"><div className="spinner" /></div>
        ) : orders.length === 0 ? (
          <div className="empty-state card">
            <div className="icon"><ClipboardListIcon size={40} strokeWidth={1.5} /></div>
            <p style={{ fontWeight: 600, marginBottom: 4 }}>No active orders</p>
            <p className="text-sm text-muted">Go to Tables to start a new order.</p>
          </div>
        ) : (
          <>
            {/* ── Orders list + desktop side panel ── */}
            <div className="wo-layout" style={{ gridTemplateColumns: selected ? '1fr 340px' : '1fr' }}>

              {/* Cards column */}
              <div className="wo-cards">
                {orders.map(o => (
                  <div
                    key={o._id}
                    className={`wo-card${selected?._id === o._id ? ' wo-card-selected' : ''}`}
                    onClick={() => setSelected(selected?._id === o._id ? null : o)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => e.key === 'Enter' && setSelected(selected?._id === o._id ? null : o)}
                  >
                    {/* Top row */}
                    <div className="wo-card-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="wo-order-num">#{o.orderNumber}</span>
                        <span className="wo-table-chip">{o.orderType === 'takeaway' ? `Parcel ${o.takeawayToken ? `(${o.takeawayToken})` : ''}` : `${[o.tableNumber, ...(o.joinedTables || [])].map(tableLabel).join(' + ')}`}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className={`badge ${STATUS_COLORS[o.status]}`}>
                          {o.status}
                        </span>
                        <strong style={{ color: '#FF6B35' }}>₹{o.totalAmount}</strong>
                      </div>
                    </div>

                    {/* Items preview */}
                    <div className="wo-card-items">
                      {o.items.slice(0, 3).map(i => `${i.name} ×${i.quantity}`).join(' · ')}
                      {o.items.length > 3 && ` +${o.items.length - 3} more`}
                    </div>

                    {/* Footer */}
                    <div className="wo-card-foot">
                      <span className="text-sm text-muted">{fmt(o.createdAt)}</span>
                      {o.customerCount > 0 && (
                        <span className="text-sm text-muted">{o.customerCount} {o.customerCount === 1 ? 'guest' : 'guests'}</span>
                      )}
                      {/* Mobile-only: inline expand detail */}
                      {selected?._id === o._id && (
                        <span className="wo-collapse-hint">▲ Hide</span>
                      )}
                    </div>

                    {/* Inline expanded detail — only on mobile */}
                    {selected?._id === o._id && (
                      <div className="wo-inline-detail" onClick={e => e.stopPropagation()}>
                        <hr className="wo-hr" />
                        <div className="wo-detail-meta">
                          <div className="wo-detail-row">
                            <span className="text-muted">Status</span>
                            <span className={`badge ${STATUS_COLORS[o.status]}`}>{o.status}</span>
                          </div>
                          <div className="wo-detail-row">
                            <span className="text-muted">Guests</span>
                            <span>{o.customerCount}</span>
                          </div>
                        </div>
                        {o.items.map((item, i) => (
                          <div key={i} className="wo-detail-item">
                            <div style={{ flex: 1 }}>
                              <div style={{ fontWeight: 600, fontSize: 13 }}>{item.name}{item.tableNumber && item.tableNumber !== o.tableNumber && (<span style={{ marginLeft: 6, fontSize: 11, fontWeight: 800, color: '#fff', background: '#C05621', borderRadius: 4, padding: '1px 6px', verticalAlign: 'middle' }}>for {tableLabel(item.tableNumber)}</span>)}{item.ready && !item.served && (<span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: '#fff', background: '#38A169', borderRadius: 4, padding: '1px 6px', verticalAlign: 'middle' }}>✅ Ready</span>)}</div>
                              {item.notes && (
                                <div style={{ fontSize: 11, color: '#FF6B35', fontStyle: 'italic' }}>{item.notes}</div>
                              )}
                            </div>
                            <span style={{ fontSize: 13, color: '#718096' }}>×{item.quantity}</span>
                            <strong style={{ fontSize: 13, color: '#FF6B35' }}>₹{item.price * item.quantity}</strong>
                          </div>
                        ))}
                        <div className="wo-detail-total">
                          <span>Total</span>
                          <strong style={{ color: '#FF6B35' }}>₹{o.totalAmount}</strong>
                        </div>
                        {o.status === 'ready' && (
                          <button
                            className="btn btn-success"
                            style={{ width: '100%', minHeight: 48, marginTop: 8, fontSize: 15 }}
                            onClick={() => markServed(o._id)}
                          >
                            Mark as Served
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop side detail panel */}
              {selected && (
                <div className="card wo-side-panel">
                  <div className="flex-between" style={{ marginBottom: 16 }}>
                    <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem' }}>
                      Order #{selected.orderNumber}
                    </h3>
                    <button className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}><XIcon size={16} /></button>
                  </div>
                  <div style={{ marginBottom: 12 }}>
                    <div className="flex-between text-sm" style={{ marginBottom: 6 }}>
                      <span className="text-muted">Table</span><strong>{tableLabel(selected.tableNumber)}</strong>
                    </div>
                    <div className="flex-between text-sm" style={{ marginBottom: 6 }}>
                      <span className="text-muted">Guests</span><span>{selected.customerCount}</span>
                    </div>
                    <div className="flex-between text-sm">
                      <span className="text-muted">Status</span>
                      <span className={`badge ${STATUS_COLORS[selected.status]}`}>{selected.status}</span>
                    </div>
                  </div>
                  <hr style={{ borderColor: '#E2E8F0', margin: '14px 0' }} />
                  {selected.items.map((item, i) => (
                    <div key={i} className="cart-item">
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{item.name}{item.tableNumber && item.tableNumber !== selected.tableNumber && (<span style={{ marginLeft: 6, fontSize: 11, fontWeight: 800, color: '#fff', background: '#C05621', borderRadius: 4, padding: '1px 6px', verticalAlign: 'middle' }}>for {tableLabel(item.tableNumber)}</span>)}{item.ready && !item.served && (<span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: '#fff', background: '#38A169', borderRadius: 4, padding: '1px 6px', verticalAlign: 'middle' }}>✅ Ready</span>)}</div>
                        {item.notes && (
                          <div style={{ fontSize: 11, color: '#FF6B35', fontStyle: 'italic' }}>{item.notes}</div>
                        )}
                      </div>
                      <span style={{ fontSize: 13 }}>×{item.quantity}</span>
                      <strong style={{ fontSize: 13, color: '#FF6B35' }}>₹{item.price * item.quantity}</strong>
                    </div>
                  ))}
                  <hr style={{ borderColor: '#E2E8F0', margin: '14px 0' }} />
                  <div className="flex-between font-bold">
                    <span>Total</span>
                    <span style={{ color: '#FF6B35', fontSize: '1.1rem' }}>₹{selected.totalAmount}</span>
                  </div>
                  {selected.status === 'ready' && (
                    <button
                      className="btn btn-success w-full"
                      style={{ marginTop: 16 }}
                      onClick={() => { markServed(selected._id); setSelected(null); }}
                    >
                      Mark as Served
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}