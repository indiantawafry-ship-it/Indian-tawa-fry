'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';

import { useNavigate } from '@/lib/router';
import CancelDishModal from '../../components/shared/CancelDishModal';
import { BanknoteIcon, CreditCardIcon, SmartphoneIcon, XIcon } from 'lucide-react';
import { tableLabel } from '@/lib/tables';
import { useSocket } from '../../context/SocketContext';
import Loader from '../../components/shared/Loader';

const PAYMENT_OPTIONS = [
  { mode: 'cash', label: 'Cash' },
  { mode: 'card', label: 'Card' },
  { mode: 'upi', label: 'UPI' },
];

// "completed" is not in the manual flow: an order is completed only by generating its bill
const STATUS_FLOW = ['pending', 'accepted', 'preparing', 'ready', 'served'];
const STATUS_COLORS = {
  awaiting: 'badge-red', pending: 'badge-orange', accepted: 'badge-blue', preparing: 'badge-purple',
  ready: 'badge-green', served: 'badge-green', completed: 'badge-gray', cancelled: 'badge-red'
};

export default function Orders() {
  const navigate = useNavigate();
  const socket = useSocket();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('active');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'dine_in' | 'takeaway'
  const [selected, setSelected] = useState(null);
  const [paymentOrder, setPaymentOrder] = useState(null); // billed order whose payment mode is being set
  const [savingPayment, setSavingPayment] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null); // { order, dish } | { order, wholeOrder: true }
  const [cancellations, setCancellations] = useState([]); // of the selected order

  const load = async () => {
    const query = filter === 'active' ? '?active=true' : filter !== 'all' ? `?status=${filter}` : '';
    let res;
    try {
      res = await axios.get(`/api/orders${query}`);
    } finally {
      setLoading(false);
    }
    setOrders(res.data);
    // keep the open order panel in step (KOT status, items)
    setSelected(prev => (prev ? res.data.find(o => o._id === prev._id) || prev : prev));
  };

  useEffect(() => { load(); }, [filter]);

  // KOT printed / waiting comes back from the print program: refresh the list
  useEffect(() => {
    if (!socket) return;
    const onKot = () => load();
    socket.on('kot-updated', onKot);
    socket.on('items-ready', onKot); // the kitchen ticked a dish Ready
    socket.on('table-shifted', onKot);
    return () => { socket.off('kot-updated', onKot); socket.off('items-ready', onKot); socket.off('table-shifted', onKot); };
  }, [socket, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const reprintKot = async (order) => {
    try {
      const res = await axios.post(`/api/orders/${order._id}/kot`);
      toast.success(res.data.message);
      setTimeout(load, 3000);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not reprint the KOT');
    }
  };

  // Cancelled dishes of the open order (what, how many, why, who)
  useEffect(() => {
    if (!selected?._id) return;
    let live = true;
    axios.get(`/api/orders/${selected._id}/cancel`).then(r => live && setCancellations(r.data || [])).catch(() => live && setCancellations([]));
    return () => { live = false; };
  }, [selected?._id, selected?.updatedAt]);

  const updateStatus = async (id, status) => {
    try {
      await axios.put(`/api/orders/${id}/status`, { status });
      toast.success(`Order marked as ${status}`);
      load();
      if (selected?._id === id) setSelected(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update the order');
    }
  };

  // How the customer paid a billed order — saved on the bill, used by Reports and the Excel download
  const savePayment = async (mode) => {
    if (!paymentOrder || savingPayment) return;
    setSavingPayment(true);
    try {
      await axios.put(`/api/orders/${paymentOrder._id}/payment`, { paymentMode: mode });
      toast.success(`Order #${paymentOrder.orderNumber} marked as paid by ${mode.toUpperCase()}`);
      setPaymentOrder(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the payment mode');
    } finally {
      setSavingPayment(false);
    }
  };

  const afterCancel = (updated) => {
    setCancelTarget(null);
    load();
    if (updated && selected?._id === updated._id) setSelected(updated);
  };

  const displayedOrders = orders.filter(o => {
    if (typeFilter === 'takeaway') return o.orderType === 'takeaway';
    if (typeFilter === 'dine_in') return o.orderType !== 'takeaway';
    return true;
  });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Orders</h1>
          <p className="text-muted text-sm" style={{ marginTop: 2 }}>Manage dine-in tables and takeaway parcel orders</p>
        </div>
        <div className="flex-gap">
          <button
            className="btn btn-primary btn-sm"
            onClick={() => navigate('/admin/takeaway')}
            style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            New Takeaway Order
          </button>
        </div>
      </div>

      <div className="page-body">
        {/* Filter Toolbar */}
        <div className="card mb-16" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          {/* Status Filters */}
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#718096', marginRight: 4 }}>Status:</span>
            {['active', 'pending', 'preparing', 'ready', 'completed', 'cancelled', 'all'].map(f => (
              <button key={f} className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setFilter(f)} style={{ textTransform: 'capitalize' }}>{f}</button>
            ))}
          </div>

          {/* Type Filters */}
          <div className="flex-gap">
            <span style={{ fontSize: 12, fontWeight: 700, color: '#718096', marginRight: 4 }}>Type:</span>
            <button
              className={`btn btn-sm ${typeFilter === 'all' ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={() => setTypeFilter('all')}
              style={{ background: typeFilter === 'all' ? '#2D3748' : '', color: typeFilter === 'all' ? 'white' : '' }}
            >
              All Types
            </button>
            <button
              className={`btn btn-sm ${typeFilter === 'dine_in' ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={() => setTypeFilter('dine_in')}
              style={{ background: typeFilter === 'dine_in' ? '#2B6CB0' : '', color: typeFilter === 'dine_in' ? 'white' : '' }}
            >
              Dine-In
            </button>
            <button
              className={`btn btn-sm ${typeFilter === 'takeaway' ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={() => setTypeFilter('takeaway')}
              style={{ background: typeFilter === 'takeaway' ? '#6B46C1' : '', color: typeFilter === 'takeaway' ? 'white' : '' }}
            >
              Takeaway
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: selected ? '1fr 380px' : '1fr', gap: 20 }}>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Order Type / Table</th>
                  <th>Customer</th>
                  <th>Items</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Time</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={8}><Loader label="Loading orders…" /></td></tr>
                ) : displayedOrders.length === 0 && (
                  <tr><td colSpan={8} className="text-center text-muted" style={{ padding: 40 }}>No orders found</td></tr>
                )}
                {displayedOrders.map(o => (
                  <tr key={o._id} onClick={() => setSelected(selected?._id === o._id ? null : o)}
                    style={{ cursor: 'pointer', background: selected?._id === o._id ? '#fff3ee' : '' }}>
                    <td><strong>#{o.orderNumber}</strong></td>
                    <td>
                      {o.orderType === 'takeaway' ? (
                        <span className="badge" style={{ background: '#FAF5FF', color: '#6B46C1', border: '1px solid #D6BCFA', fontWeight: 700 }}>
                          Parcel {o.takeawayToken ? `(${o.takeawayToken})` : ''}
                        </span>
                      ) : (
                        <span className="badge" style={{ background: '#EBF8FF', color: '#2B6CB0', border: '1px solid #BEE3F8', fontWeight: 600 }}>
                          Table T{[o.tableNumber, ...(o.joinedTables || [])].map(tableLabel).join(' + T')}
                        </span>
                      )}
                    </td>
                    <td className="text-sm">
                      {o.customerName ? (
                        <div>
                          <strong>{o.customerName}</strong>
                          {o.customerPhone && <div style={{ fontSize: 11, color: '#718096' }}>{o.customerPhone}</div>}
                        </div>
                      ) : (
                        <span className="text-muted">-</span>
                      )}
                    </td>
                    <td>{o.items.length} items</td>
                    <td><strong>₹{o.totalAmount}</strong></td>
                    <td><span className={`badge ${STATUS_COLORS[o.status]}`}>{o.status}</span></td>
                    <td className="text-sm text-muted">{new Date(o.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</td>
                    <td onClick={e => e.stopPropagation()}>
                      {o.status === 'completed' && o.bill && (
                        <button
                          className={`badge ${o.bill.paymentMode === 'cash' ? 'badge-green' : o.bill.paymentMode === 'upi' ? 'badge-blue' : 'badge-purple'}`}
                          onClick={() => setPaymentOrder(o)}
                          title="Change how the customer paid"
                          style={{ border: '1.5px solid currentColor', cursor: 'pointer', fontWeight: 700, textTransform: 'uppercase', padding: '5px 10px' }}
                        >
                          {o.bill.paymentMode}
                        </button>
                      )}
                      {!['completed', 'cancelled'].includes(o.status) && (
                        <div className="flex-gap">
                          {STATUS_FLOW[STATUS_FLOW.indexOf(o.status) + 1] ? (
                            <button className="btn btn-sm btn-success"
                              onClick={() => updateStatus(o._id, STATUS_FLOW[STATUS_FLOW.indexOf(o.status) + 1])}>
                              <span style={{ textTransform: 'capitalize' }}>Mark {STATUS_FLOW[STATUS_FLOW.indexOf(o.status) + 1]}</span>
                            </button>
                          ) : (
                            <button className="btn btn-sm btn-success" onClick={() => navigate('/admin/billing')}>
                              Bill
                            </button>
                          )}
                          {o.kot && (
                            <span className={`badge ${o.kot.status === 'printed' ? 'badge-green' : 'badge-yellow'}`}
                              title={o.kot.status === 'printed' ? 'KOT printed in the kitchen' : (o.kot.lastError || 'KOT waiting for the printer')}>
                              {o.kot.status === 'printed' ? 'KOT ✓' : 'KOT waiting…'}
                            </span>
                          )}
                          <button className="btn btn-sm btn-danger" title="Cancel the whole order" onClick={() => setCancelTarget({ order: o, wholeOrder: true })}><XIcon size={16} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selected && (
            <div className="card" style={{ alignSelf: 'flex-start', position: 'sticky', top: 80 }}>
              <div className="flex-between mb-16">
                <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem' }}>Order #{selected.orderNumber}</h3>
                <button className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}><XIcon size={16} /></button>
              </div>
              <div className="text-sm" style={{ marginBottom: 14 }}>
                <div className="flex-between" style={{ marginBottom: 6 }}>
                  <span className="text-muted">{selected.orderType === 'takeaway' ? 'Order Type' : 'Table'}</span>
                  <strong>{selected.orderType === 'takeaway' ? `Takeaway / Parcel (${selected.takeawayToken || `#${selected.orderNumber}`})` : `T${tableLabel(selected.tableNumber)}`}</strong>
                </div>
                {selected.customerName && (
                  <div className="flex-between" style={{ marginBottom: 6 }}>
                    <span className="text-muted">Customer</span>
                    <strong>{selected.customerName} {selected.customerPhone ? `(${selected.customerPhone})` : ''}</strong>
                  </div>
                )}
                {selected.notes && (
                  <div style={{ background: '#FFF5F5', padding: '6px 10px', borderRadius: 6, border: '1px solid #FEB2B2', fontSize: 12, color: '#C53030', marginBottom: 8 }}>
                    Note: {selected.notes}
                  </div>
                )}
                <div className="flex-between" style={{ marginBottom: 6 }}>
                  <span className="text-muted">Status</span>
                  <span className={`badge ${STATUS_COLORS[selected.status]}`}>{selected.status}</span>
                </div>
                <div className="flex-between" style={{ marginBottom: 6 }}>
                  <span className="text-muted">Placed By</span><span>{selected.waiterName || 'Admin'}</span>
                </div>
                <div className="flex-between">
                  <span className="text-muted">Time</span><span>{new Date(selected.createdAt).toLocaleTimeString('en-IN')}</span>
                </div>
              </div>
              <hr style={{ margin: '14px 0', borderColor: '#E2E8F0' }} />
              <div style={{ marginBottom: 14 }}>
                {selected.items.map((item, i) => (
                  <div key={i} className="cart-item">
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{item.name}{item.tableNumber && item.tableNumber !== selected.tableNumber && (<span style={{ marginLeft: 6, fontSize: 11, fontWeight: 800, color: '#fff', background: '#C05621', borderRadius: 4, padding: '1px 6px', verticalAlign: 'middle' }}>for T{tableLabel(item.tableNumber)}</span>)}{item.ready && !item.served && (<span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: '#fff', background: '#38A169', borderRadius: 4, padding: '1px 6px', verticalAlign: 'middle' }}>✅ Ready</span>)}</div>
                      {item.notes && <div className="text-sm" style={{ color: '#FF6B35', fontStyle: 'italic' }}>{item.notes}</div>}
                    </div>
                    <div className="text-sm">×{item.quantity}</div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>₹{item.price * item.quantity}</div>
                    {!['completed', 'cancelled'].includes(selected.status) && (
                      <button className="btn btn-ghost btn-sm" title={`Cancel ${item.name}`} style={{ color: '#E53E3E', padding: '2px 8px' }}
                        onClick={() => setCancelTarget({
                          order: selected,
                          dish: { name: item.name, maxQuantity: selected.items.filter(x => x.name === item.name).reduce((n, x) => n + x.quantity, 0) },
                        })}><XIcon size={16} /></button>
                    )}
                  </div>
                ))}
              </div>

              {cancellations.length > 0 && (
                <div style={{ background: '#FFF5F5', border: '1px solid #FED7D7', borderRadius: 8, padding: '10px 12px', marginBottom: 14 }}>
                  <div style={{ fontWeight: 700, fontSize: 12, color: '#C53030', marginBottom: 6 }}>Cancelled dishes</div>
                  {cancellations.map((c, i) => (
                    <div key={i} style={{ fontSize: 12, color: '#4A5568', marginBottom: 4 }}>
                      <strong>{c.quantity} × {c.name}</strong> (₹{c.price * c.quantity}){c.wasServed ? ' · was served' : ''}
                      <div style={{ color: '#718096' }}>{c.reason} · {c.by || 'Staff'} · {new Date(c.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ background: '#F7FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '8px 12px', marginBottom: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                <span>
                  <strong>Kitchen KOT: </strong>
                  {!selected.kot ? <span className="text-muted">not printed</span>
                    : selected.kot.status === 'printed'
                      ? <span style={{ color: '#276749', fontWeight: 600 }}>printed{selected.kot.printedAt ? ` ${new Date(selected.kot.printedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''} ✓</span>
                      : <span style={{ color: '#B7791F', fontWeight: 600 }}>waiting{selected.kot.lastError ? ` · ${selected.kot.lastError}` : '…'}</span>}
                </span>
                {selected.items.length > 0 && (
                  <button className="btn btn-ghost btn-sm" onClick={() => reprintKot(selected)}>Reprint KOT</button>
                )}
              </div>
              <hr style={{ margin: '14px 0', borderColor: '#E2E8F0' }} />
              <div className="flex-between font-bold" style={{ marginBottom: 16 }}>
                <span>Total</span><span style={{ color: '#FF6B35', fontSize: '1.1rem' }}>₹{selected.totalAmount}</span>
              </div>

              {!['completed', 'cancelled'].includes(selected.status) && (
                <button
                  className="btn btn-success w-full"
                  onClick={() => navigate('/admin/billing')}
                  style={{ fontWeight: 700 }}
                >
                  Proceed to Billing
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {cancelTarget && (
        <CancelDishModal order={cancelTarget.order} dish={cancelTarget.dish} wholeOrder={Boolean(cancelTarget.wholeOrder)}
          onClose={() => setCancelTarget(null)} onDone={afterCancel} />
      )}

      {/* ─── PAYMENT MODE MODAL ─── */}
      {paymentOrder && (
        <div className="modal-overlay" onClick={() => setPaymentOrder(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>How did the customer pay?</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setPaymentOrder(null)}><XIcon size={16} /></button>
            </div>
            <div className="modal-body">
              <div style={{ background: '#F7FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 14px', marginBottom: 18, fontSize: 13 }}>
                <div className="flex-between">
                  <span className="text-muted">Order</span>
                  <strong>#{paymentOrder.orderNumber} — {paymentOrder.orderType === 'takeaway' ? `Parcel ${paymentOrder.takeawayToken || ''}` : `Table T${tableLabel(paymentOrder.tableNumber)}`}</strong>
                </div>
                <div className="flex-between" style={{ marginTop: 4 }}>
                  <span className="text-muted">Bill No</span>
                  <strong>{paymentOrder.bill.dailyBillNumber ?? paymentOrder.bill.billNumber}</strong>
                </div>
                <div className="flex-between" style={{ marginTop: 4 }}>
                  <span className="text-muted">Amount</span>
                  <strong style={{ color: '#FF6B35' }}>₹{paymentOrder.bill.totalAmount}</strong>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {PAYMENT_OPTIONS.map(({ mode, label }) => (
                  <button key={mode} disabled={savingPayment} onClick={() => savePayment(mode)}
                    className={`btn btn-lg ${paymentOrder.bill.paymentMode === mode ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ flex: 1, flexDirection: 'column', gap: 4, padding: '14px 8px' }}>
                    {mode === 'cash' ? <BanknoteIcon size={22} /> : mode === 'upi' ? <SmartphoneIcon size={22} /> : <CreditCardIcon size={22} />}
                    <span style={{ fontWeight: 700 }}>{label}</span>
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted" style={{ marginTop: 12, textAlign: 'center' }}>
                Currently: <strong style={{ textTransform: 'uppercase' }}>{paymentOrder.bill.paymentMode}</strong>. Tap a method to change it.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
