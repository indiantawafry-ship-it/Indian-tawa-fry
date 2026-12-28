'use client';

import React, { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import BillComposer from '../../components/billing/BillComposer';
import BillReceipt from '../../components/billing/BillReceipt';
import BillableOrderList from '../../components/billing/BillableOrderList';
import EditBillModal from '../../components/billing/EditBillModal';
import PaymentModal from '../../components/billing/PaymentModal';
import { printReceipt, receiptBillNo } from '../../components/billing/receipt';
import { DEFAULT_BILL_COPIES, getBillCopies, setBillCopies } from '../../components/billing/bill-copies';
import { ReceiptIcon } from 'lucide-react';
import TableSectionSelect from '../../components/shared/TableSectionSelect';
import { paymentText } from '@/lib/payments';
import { sectionOfBill, tableLabel } from '@/lib/tables';

const actionBtn = {
  display: 'inline-flex', alignItems: 'center', gap: 5,
  padding: '5px 10px', borderRadius: 6, border: '1.5px solid #E2E8F0',
  background: 'white', cursor: 'pointer', fontSize: 12, fontWeight: 600,
  color: '#2D3748', whiteSpace: 'nowrap'
};

export default function Billing() {
  const { restaurant } = useAuth();
  const socket = useSocket();
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [bills, setBills] = useState([]);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [lastBill, setLastBill] = useState(null);
  const [payBill, setPayBill] = useState(null); // just printed: ask how the customer paid
  const [tab, setTab] = useState('generate');
  const [editBill, setEditBill] = useState(null); // Bill History → Edit & Print
  // Filter for both lists: All, or the tables of one section (parcels are only in All)
  const [section, setSection] = useState('all');
  const [tableSections, setTableSections] = useState({}); // { table number: section }
  useEffect(() => {
    axios.get('/api/tables').then(r => setTableSections(Object.fromEntries(r.data.map(t => [t.tableNumber, t.section])))).catch(() => {});
  }, []);
  const inSection = (x, chosen = section) => chosen === 'all' || sectionOfBill(x, tableSections) === chosen;
  const chooseSection = (next) => {
    setSection(next);
    // Don't leave a bill open on the right for an order that is no longer in the list
    if (selectedOrder && !inSection(selectedOrder, next)) setSelectedOrder(null);
  };
  // How many copies this computer prints of every bill (remembered on this computer)
  const [copies, setCopies] = useState(DEFAULT_BILL_COPIES);
  useEffect(() => { setCopies(getBillCopies()); }, []);
  const chooseCopies = (n) => { setCopies(n); setBillCopies(n); toast.success(`Bills will print ${n} cop${n === 1 ? 'y' : 'ies'} on this computer`); };

  const loadOrders = useCallback(async () => {
    try {
      const res = await axios.get('/api/orders?active=true');
      // Orders still waiting for a waiter's Accept can't be billed yet
      const billable = res.data.filter(o => o.status !== 'awaiting');
      setOrders(billable);
      setSelectedOrder(prev => (prev ? billable.find(o => o._id === prev._id) || null : prev));
    } catch {
      toast.error('Could not load orders');
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const loadBills = useCallback(async () => {
    try {
      const res = await axios.get('/api/bills');
      setBills(res.data);
    } catch {
      toast.error('Could not load bills');
    }
  }, []);

  useEffect(() => { loadOrders(); loadBills(); }, [loadOrders, loadBills]);

  useEffect(() => {
    if (!socket) return;
    const orderEvents = ['order-created', 'order-updated', 'order-status-updated', 'bill-requested', 'table-shifted'];
    const onBill = () => { loadOrders(); loadBills(); };
    orderEvents.forEach(ev => socket.on(ev, loadOrders));
    socket.on('bill-created', onBill);
    socket.on('bill-updated', loadBills);
    return () => {
      orderEvents.forEach(ev => socket.off(ev, loadOrders));
      socket.off('bill-created', onBill);
      socket.off('bill-updated', loadBills);
    };
  }, [socket, loadOrders, loadBills]);

  const handleBilled = (bill) => {
    setLastBill(bill);
    setPayBill(bill);
    setSelectedOrder(null);
    loadOrders();
    loadBills();
  };

  const shownOrders = orders.filter(o => inSection(o));
  const shownBills = bills.filter(b => inSection(b));

  // Hide the GST column when GST is 0% and none of the listed bills carry GST
  const showGst = (restaurant?.gstRate ?? 5) > 0 || bills.some(b => b.gstAmount > 0);

  return (
    <div>
      <div className="page-header">
        <h1>Billing</h1>
        <div className="flex-gap">
          <div role="group" aria-label="Print copies" title="How many copies of each bill this computer prints"
            style={{ display: 'flex', alignItems: 'center', gap: 4, marginRight: 8, fontSize: 12, fontWeight: 600, color: '#4A5568' }}>
            Print copies:
            {[1, 2, 3].map(n => (
              <button key={n} type="button" onClick={() => chooseCopies(n)} aria-pressed={copies === n}
                className={`btn btn-sm ${copies === n ? 'btn-primary' : 'btn-ghost'}`} style={{ minWidth: 30, padding: '4px 8px' }}>{n}</button>
            ))}
          </div>
          <button className={`btn btn-sm ${tab === 'generate' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('generate')}>Generate Bill</button>
          <button className={`btn btn-sm ${tab === 'history' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('history')}>Bill History</button>
        </div>
      </div>

      <div className="page-body">
        {tab === 'generate' && (
          <div className="grid-2" style={{ gap: 24, alignItems: 'start' }}>
            <div>
              <div className="flex-between" style={{ marginBottom: 14, gap: 12 }}>
                <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem' }}>Select Order / Parcel</h3>
                <TableSectionSelect withAll value={section} onChange={chooseSection} />
              </div>
              <BillableOrderList
                loading={ordersLoading}
                orders={shownOrders}
                selectedId={selectedOrder?._id}
                onSelect={(o) => { setSelectedOrder(o); setLastBill(null); }}
              />
            </div>

            <div>
              {selectedOrder ? (
                <BillComposer key={selectedOrder._id} order={selectedOrder} onBilled={handleBilled} />
              ) : lastBill ? (
                <BillReceipt bill={lastBill} />
              ) : (
                <div className="empty-state card">
                  <div className="icon"><ReceiptIcon size={40} strokeWidth={1.5} /></div>
                  <p>Select an order to see the bill</p>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'history' && (
          <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
            <TableSectionSelect withAll value={section} onChange={chooseSection} />
          </div>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>BILL NO</th>
                  <th>ORDER #</th>
                  <th>TYPE / TABLE</th>
                  <th>CUSTOMER</th>
                  <th>SUBTOTAL</th>
                  <th>DISCOUNT</th>
                  {showGst && <th>GST</th>}
                  <th>TOTAL</th>
                  <th>PAYMENT</th>
                  <th>DATE & TIME</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {shownBills.length === 0 && (
                  <tr>
                    <td colSpan={showGst ? 11 : 10} className="text-center text-muted" style={{ padding: 40 }}>No bills found</td>
                  </tr>
                )}
                {shownBills.map(b => (
                  <tr key={b._id}>
                    <td>
                      <strong>{receiptBillNo(b)}</strong>
                      {Number(b.gstRate) === 0 && (restaurant?.gstRate ?? 5) > 0 && (
                        <span className="badge" title="Billed without GST (family visit)"
                          style={{ marginLeft: 6, background: '#EBF8FF', color: '#2B6CB0', border: '1px solid #90CDF4', fontSize: 10 }}>No GST</span>
                      )}
                      {b.editCount > 0 && (
                        <span className="badge" title={`Edited by ${b.editedByName || 'staff'} · was ₹${b.originalTotal ?? ''}`}
                          style={{ marginLeft: 6, background: '#FFFBEB', color: '#92400E', border: '1px solid #F6AD55', fontSize: 10 }}>Edited</span>
                      )}
                      {b.offlineRef && (
                        <span className="badge" title="Made with no internet on the manager PC; this number is printed on the paper bill"
                          style={{ marginLeft: 6, background: '#FFFAF0', color: '#9C4221', border: '1px solid #F6AD55', fontSize: 10 }}>{b.offlineRef}</span>
                      )}
                      {b.dailyBillNumber != null && <div style={{ fontSize: 11, color: '#718096' }}>#{b.billNumber}</div>}
                    </td>
                    <td>#{b.orderNumber}</td>
                    <td>
                      {b.orderType === 'takeaway' ? (
                        <span className="badge" style={{ background: '#FAF5FF', color: '#6B46C1', border: '1px solid #D6BCFA', fontWeight: 700 }}>
                          Parcel {b.takeawayToken ? `(${b.takeawayToken})` : ''}
                        </span>
                      ) : (
                        <span className="badge" style={{ background: '#EBF8FF', color: '#2B6CB0', border: '1px solid #BEE3F8' }}>
                          {tableLabel(b.tableNumber)}
                        </span>
                      )}
                    </td>
                    <td className="text-sm">
                      {b.customerName ? (
                        <div>
                          <strong>{b.customerName}</strong>
                          {b.customerPhone && <div style={{ fontSize: 11, color: '#718096' }}>{b.customerPhone}</div>}
                        </div>
                      ) : (
                        <span className="text-muted">-</span>
                      )}
                    </td>
                    <td>₹{b.subtotal}</td>
                    <td>{b.discountAmount > 0 ? `-₹${b.discountAmount}` : '-'}</td>
                    {showGst && <td>₹{b.gstAmount}</td>}
                    <td><strong style={{ color: '#FF6B35' }}>₹{b.totalAmount}</strong></td>
                    <td>
                      <span className={`badge ${b.paymentMode === 'cash' ? 'badge-green' : b.paymentMode === 'upi' ? 'badge-blue' : 'badge-purple'}`}>
                        {b.paymentMode === 'both' ? paymentText(b) : b.paymentMode}
                      </span>
                    </td>
                    <td className="text-sm text-muted">
                      {new Date(b.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td>
                      <div className="flex-gap" style={{ gap: 6 }}>
                        <button onClick={() => printReceipt(b, restaurant)} title="Print Bill" style={actionBtn}>Print</button>
                        <button onClick={() => setEditBill(b)} title="Change the dishes of this bill and print it again"
                          style={{ ...actionBtn, borderColor: '#F6AD55', color: '#C05621' }}>Edit &amp; Print</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {payBill && (
        <PaymentModal justBilled orderId={payBill.orderId} orderNumber={payBill.orderNumber} orderType={payBill.orderType}
          takeawayToken={payBill.takeawayToken} tableNumber={payBill.tableNumber} bill={payBill}
          onClose={() => setPayBill(null)}
          onSaved={(updated) => { setPayBill(null); setLastBill(prev => (prev?._id === updated._id ? updated : prev)); loadBills(); }} />
      )}

      {editBill && (
        <EditBillModal bill={editBill} restaurant={restaurant} onClose={() => setEditBill(null)}
          onSaved={(updated) => { setEditBill(null); setBills(prev => prev.map(x => (x._id === updated._id ? updated : x))); }} />
      )}
    </div>
  );
}
