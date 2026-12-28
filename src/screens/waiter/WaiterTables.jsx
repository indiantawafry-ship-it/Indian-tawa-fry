'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { useSocket } from '../../context/SocketContext';
import OrderModal from './OrderModal';
import { ArmchairIcon, XIcon } from 'lucide-react';
import TableSectionSelect, { useTableSection } from '../../components/shared/TableSectionSelect';
import MergeTablesModal from '../../components/shared/MergeTablesModal';
import ShiftTableModal from '../../components/shared/ShiftTableModal';
import { useAuth } from '../../context/AuthContext';
import { canOpenOrder, lockedMessage } from '@/lib/my-order';
import { TABLE_SECTIONS, sectionLabel, tableLabel, typedGuestName } from '../../lib/tables';
import { readyDishes, useCaptainOrders } from './WaiterLayout';

export default function WaiterTables() {
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState(null);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [pendingTable, setPendingTable] = useState(null);
  const [customerCount, setCustomerCount] = useState(2);
  const [customerName, setCustomerName] = useState('');
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useTableSection();
  const [showMerge, setShowMerge] = useState(false);
  const [showShift, setShowShift] = useState(false);
  const socket = useSocket();
  const { orders } = useCaptainOrders();
  const orderOf = (tableNumber) => orders.find(x => x.orderType !== 'takeaway' && (x.tableNumber === tableNumber || (x.joinedTables || []).includes(tableNumber)));
  // The order of a table that runs with another captain: this captain only sees that it is running
  const { user } = useAuth();
  const lockOf = (tableNumber) => {
    const o = orderOf(tableNumber);
    return o && !canOpenOrder(o, user) ? o : null;
  };
  // Dishes waiting at the kitchen for each table, and dishes still cooking
  const kitchenOf = (tableNumber) => {
    const o = orderOf(tableNumber);
    if (!o) return { ready: 0, cooking: 0 };
    const mine = (i) => !i.tableNumber || i.tableNumber === tableNumber || o.tableNumber === tableNumber;
    return { ready: readyDishes(o).filter(mine).length, cooking: o.items.filter(i => !i.served && !i.ready && mine(i)).length };
  };

  const load = async () => {
    try {
      const res = await axios.get('/api/tables');
      setTables(res.data);
    } catch {
      toast.error('Could not load tables');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!socket) return;
    socket.on('table-updated', load);
    return () => {
      socket.off('table-updated', load);
    };
  }, [socket]);

  // Tables merged into a main table: { main table number: [joined table numbers] }
  const joinedOf = (mainNo) => tables.filter(x => x.mergedInto === mainNo).map(x => x.tableNumber);

  const handleTableClick = (clicked) => {
    const lock = lockOf(clicked.tableNumber);
    if (lock) { toast.error(lockedMessage(lock, clicked.tableNumber), { id: 'table-locked' }); return; }
    // A merged table orders on the main table's shared order (one bill); its dishes are
    // marked for this table so the kitchen knows where to serve them.
    const main = clicked.mergedInto ? tables.find(x => x.tableNumber === clicked.mergedInto) : clicked;
    if (!main) return;
    const table = { ...main, joined: joinedOf(main.tableNumber), ...(clicked.mergedInto ? { forTable: clicked.tableNumber } : {}) };
    if (table.status === 'occupied') {
      setSelectedTable(table);
      setShowOrderModal(true);
    } else if (table.status === 'available' || table.status === 'reserved') {
      setPendingTable(table);
      setCustomerCount(2);
      setCustomerName('');
      setShowCustomerModal(true);
    }
  };

  const startOrder = () => {
    setSelectedTable({ ...pendingTable, customerCount, customerName: customerName.trim() });
    setShowCustomerModal(false);
    setShowOrderModal(true);
  };

  // Only the chosen block (AC / Non-AC) is shown
  const counts = Object.fromEntries(TABLE_SECTIONS.map(x => [x.value, tables.filter(t => (t.section || 'dastarkhan') === x.value).length]));
  const shown = tables.filter(t => (t.section || 'dastarkhan') === section);
  const available = shown.filter(t => t.status === 'available').length;
  const occupied  = shown.filter(t => t.status === 'occupied').length;
  const reserved  = shown.filter(t => t.status === 'reserved').length;

  const statusConfig = {
    available: { label: 'Free',     color: '#276749', bg: '#f0fff4', border: '#68d391', dot: '#38a169', cta: 'Tap to order' },
    occupied:  { label: 'Occupied', color: '#c05621', bg: '#fff3ee', border: '#F6AD55', dot: '#FF6B35', cta: 'Add items'    },
    reserved:  { label: 'Allocated', color: '#744210', bg: '#fffff0', border: '#FBD38D', dot: '#ED8936', cta: 'Seat & order' },
  };

  return (
    <div>
      {/* ── Header ── */}
      <div className="page-header">
        <h1>Tables</h1>
        <div className="flex-gap">
          <TableSectionSelect value={section} onChange={setSection} counts={counts} />
          <button className="btn btn-ghost" onClick={() => setShowShift(true)}>Shift Table</button>
          <button className="btn btn-ghost" onClick={() => setShowMerge(true)}>Merge Tables</button>
        </div>
        <div className="wt-legend">
          <span className="wt-legend-dot" style={{ background: '#38a169' }} />
          <span>{available} Free</span>
          <span className="wt-legend-dot" style={{ background: '#FF6B35', marginLeft: 10 }} />
          <span>{occupied} Busy</span>
          {reserved > 0 && (
            <>
              <span className="wt-legend-dot" style={{ background: '#ED8936', marginLeft: 10 }} />
              <span>{reserved} Allocated</span>
            </>
          )}
        </div>
      </div>

      <div className="page-body">
        {/* ── Hint bar ── */}
        <div className="wt-hint">
          <strong style={{ color: '#276749' }}>Green</strong> = free, tap to order &nbsp;·&nbsp;
          <strong style={{ color: '#c05621' }}>Orange</strong> = busy, tap to add dishes
        </div>

        {/* ── Loading ── */}
        {loading ? (
          <div className="loading-center"><div className="spinner" /></div>
        ) : shown.length === 0 ? (
          <div className="empty-state card">
            <div className="icon"><ArmchairIcon size={40} strokeWidth={1.5} /></div>
            <p>{tables.length === 0 ? 'No tables yet. Ask your admin to add tables.' : `No ${sectionLabel(section)} tables.`}</p>
          </div>
        ) : (
          <div className="wt-grid">
            {shown.map(t => {
              // A merged table shows its main table's state and orders on that table's order
              const mainOf = t.mergedInto ? tables.find(x => x.tableNumber === t.mergedInto) : null;
              const shownStatus = mainOf ? (mainOf.status === 'occupied' ? 'occupied' : 'reserved') : t.status;
              const cfg = statusConfig[shownStatus] || statusConfig.reserved;
              const clickable = !t.mergedInto || Boolean(mainOf);
              const locked = Boolean(lockOf(t.tableNumber));
              const kitchen = locked ? { ready: 0, cooking: 0 } : kitchenOf(t.tableNumber);
              const guest = shownStatus === 'occupied' && !locked ? typedGuestName(orderOf(t.tableNumber)?.customerName) : '';
              return (
                <button
                  key={t._id}
                  className="wt-card"
                  style={{
                    background: cfg.bg,
                    borderColor: cfg.border,
                    cursor: clickable ? 'pointer' : 'not-allowed',
                    opacity: 1,
                  }}
                  onClick={() => clickable && handleTableClick(t)}
                  disabled={!clickable}
                  aria-label={`Table ${tableLabel(t.tableNumber)}, ${t.status}${guest ? `, ${guest}` : ''}`}
                >
                  <div className="wt-card-label">TABLE</div>
                  <div className="wt-card-number">{tableLabel(t.tableNumber)}</div>
                  {guest && <div className="wt-card-name">{guest}</div>}

                  <div className="wt-card-status">
                    <span className="wt-card-dot" style={{ background: cfg.dot }} />
                    <span style={{ color: cfg.color, fontWeight: 700, fontSize: 12 }}>{cfg.label}</span>
                  </div>

                  <div className="wt-card-cap">
                    {t.capacity} seats
                  </div>

                  {t.status === 'occupied' && !locked && t.customerCount > 0 && (
                    <div className="wt-card-guests">{t.customerCount} guests</div>
                  )}

                  {!t.mergedInto && tables.some(x => x.mergedInto === t.tableNumber) && (
                    <div className="wt-card-guests" style={{ background: '#FEFCBF', color: '#744210', fontWeight: 800 }}>
                      + {tables.filter(x => x.mergedInto === t.tableNumber).map(x => `${tableLabel(x.tableNumber)}`).join(', ')}
                    </div>
                  )}

                  {t.mergedInto && (
                    <div className="wt-card-guests" style={{ background: '#FEFCBF', color: '#744210', fontWeight: 800 }}>Joined with {tableLabel(t.mergedInto)}</div>
                  )}

                  {kitchen.ready > 0 && (
                    <div className="wt-card-ready">{kitchen.ready} ready to serve</div>
                  )}
                  {kitchen.ready === 0 && kitchen.cooking > 0 && (
                    <div className="wt-card-cooking">{kitchen.cooking} cooking</div>
                  )}

                  {(t.billRequested || mainOf?.billRequested) && !locked && (
                    <div className="wt-card-guests" style={{ background: '#FEEBC8', color: '#9C4221', fontWeight: 800 }}>Bill requested</div>
                  )}

                  {cfg.cta && clickable && !locked && (
                    <div className="wt-card-cta" style={{ color: cfg.color }}>
                      {cfg.cta}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Customer count modal ── */}
      {showCustomerModal && pendingTable && (
        <div className="modal-overlay" onClick={() => setShowCustomerModal(false)}>
          <div className="modal wt-guest-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Table {tableLabel(pendingTable.forTable || pendingTable.tableNumber)}{pendingTable.joined?.length ? ` (merged: ${[pendingTable.tableNumber, ...pendingTable.joined].map(tableLabel).join(' + ')})` : ''}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowCustomerModal(false)}><XIcon size={16} /></button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label" htmlFor="wt-customer-name">Customer name</label>
                <input id="wt-customer-name" className="form-input" type="text" placeholder="e.g. Rahul" maxLength={60}
                  autoComplete="off" autoCapitalize="words" value={customerName} onChange={e => setCustomerName(e.target.value)} />
              </div>
              <p className="text-sm text-muted" style={{ marginBottom: 20 }}>How many guests are seated?</p>
              <div className="wt-guest-picker">
                <button
                  className="wt-guest-btn"
                  onClick={() => setCustomerCount(c => Math.max(1, c - 1))}
                  aria-label="Decrease"
                >−</button>
                <div className="wt-guest-count">
                  <span className="wt-guest-num">{customerCount}</span>
                  <span className="wt-guest-sub">guests</span>
                </div>
                <button
                  className="wt-guest-btn"
                  onClick={() => setCustomerCount(c => Math.min(pendingTable.capacity, c + 1))}
                  aria-label="Increase"
                >+</button>
              </div>
              <p className="text-sm text-muted text-center" style={{ marginTop: 8 }}>
                Max capacity: {pendingTable.capacity}
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setShowCustomerModal(false)}>Cancel</button>
              <button className="btn btn-primary btn-lg" style={{ flex: 1 }} onClick={startOrder}>
                Start Order
              </button>
            </div>
          </div>
        </div>
      )}

      {showMerge && (
        <MergeTablesModal tables={tables.filter(t => !lockOf(t.tableNumber))} onClose={() => setShowMerge(false)} onDone={() => { setShowMerge(false); load(); }} />
      )}
      {showShift && (
        <ShiftTableModal tables={tables.filter(t => !lockOf(t.tableNumber))} onClose={() => setShowShift(false)} onDone={() => { setShowShift(false); load(); }} />
      )}

      {/* ── Order modal ── */}
      {showOrderModal && selectedTable && (
        <OrderModal
          table={selectedTable}
          onClose={() => { setShowOrderModal(false); setSelectedTable(null); }}
          onSuccess={() => { setShowOrderModal(false); setSelectedTable(null); load(); }}
        />
      )}
    </div>
  );
}