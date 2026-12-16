'use client';

import React, { useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { XIcon } from 'lucide-react';
import { TABLE_SECTIONS, tableLabel } from '../../lib/tables';

const bySection = (list) => TABLE_SECTIONS
  .map(sec => ({ ...sec, tables: list.filter(t => (t.section || 'dastarkhan') === sec.value) }))
  .filter(g => g.tables.length);

// One group of table buttons (AC / Non-AC); one table can be chosen
function TablePicker({ list, value, onPick, busy, sub, empty }) {
  if (!list.length) return <p className="text-sm text-muted">{empty}</p>;
  return bySection(list).map(g => (
    <div key={g.value} style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: '#4A5568', margin: '4px 0 6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {g.label} tables
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 8 }}>
        {g.tables.map(t => {
          const on = value === t.tableNumber;
          return (
            <button key={t._id} type="button" disabled={busy} aria-pressed={on} onClick={() => onPick(t.tableNumber)}
              style={{
                padding: '10px 4px', borderRadius: 8, cursor: 'pointer', textAlign: 'center', font: 'inherit',
                border: `2px solid ${on ? '#FF6B35' : '#E2E8F0'}`, background: on ? '#fff3ee' : 'white',
              }}>
              <div style={{ fontWeight: 800, fontSize: 14 }}>T{tableLabel(t.tableNumber)}</div>
              <div style={{ fontSize: 10.5, color: '#718096', fontWeight: 600 }}>{sub(t)}</div>
            </button>
          );
        })}
      </div>
    </div>
  ));
}

// Guests who already ordered move to another, free table. The same order moves to the new table.
export default function ShiftTableModal({ tables, onClose, onDone }) {
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [busy, setBusy] = useState(false);

  const sorted = useMemo(() => [...tables].sort((a, b) => a.tableNumber - b.tableNumber), [tables]);
  const isMerged = (t) => t.mergedInto || tables.some(x => x.mergedInto === t.tableNumber);
  const busyTables = sorted.filter(t => t.status === 'occupied' && !isMerged(t));
  const freeTables = sorted.filter(t => t.status === 'available' && !t.mergedInto);
  // The lists update live: a table that was just taken or billed is no longer chosen
  const fromNo = busyTables.some(t => t.tableNumber === from) ? from : null;
  const toNo = freeTables.some(t => t.tableNumber === to) ? to : null;

  const shift = async () => {
    if (!fromNo || !toNo || busy) return;
    setBusy(true);
    try {
      const res = await axios.post('/api/tables/shift', { from: fromNo, to: toNo });
      toast.success(res.data.message);
      onDone();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not shift the table');
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="shift-title" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="shift-title">Shift Table</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><XIcon size={16} /></button>
        </div>
        <div className="modal-body">
          <div className="form-group" role="group" aria-label="From table">
            <div className="form-label">1. Table the guests are leaving</div>
            <TablePicker list={busyTables} value={fromNo} onPick={setFrom} busy={busy}
              sub={t => `${t.customerCount || 1} guest${t.customerCount > 1 ? 's' : ''}`} empty="No table has a running order." />
            {sorted.some(t => t.status === 'occupied' && isMerged(t)) && (
              <p className="text-sm text-muted">Merged tables are not shown. Separate them first.</p>
            )}
          </div>
          {fromNo && (
            <div className="form-group" role="group" aria-label="To table">
              <div className="form-label">2. New table (free tables)</div>
              <TablePicker list={freeTables} value={toNo} onPick={setTo} busy={busy} sub={t => `${t.capacity} seats`} empty="No free table right now." />
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
          <button type="button" className="btn btn-primary" disabled={busy || !fromNo || !toNo} onClick={shift}>
            {busy ? 'Shifting…' : fromNo && toNo ? `Shift T${tableLabel(fromNo)} to T${tableLabel(toNo)}` : 'Shift Table'}
          </button>
        </div>
      </div>
    </div>
  );
}
