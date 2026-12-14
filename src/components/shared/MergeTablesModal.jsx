'use client';

import React, { useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { XIcon } from 'lucide-react';
import { TABLE_SECTIONS, sectionLabel, tableLabel } from '../../lib/tables';

const statusText = (t) => (t.status === 'occupied' ? 'has order' : t.status === 'reserved' ? 'allocated' : 'free');

// Join tables for one party: one order and one bill on the main table; when that bill is made
// (or the order cancelled) every joined table becomes free. Running orders are combined.
// Tables from both sections can be joined (e.g. guests in AC, their driver in Non-AC).

const bySection = (list) => TABLE_SECTIONS
  .map(sec => ({ ...sec, tables: list.filter(t => (t.section || 'dastarkhan') === sec.value) }))
  .filter(g => g.tables.length);
export default function MergeTablesModal({ tables, onClose, onDone }) {
  const sorted = useMemo(() => [...tables].sort((a, b) => a.tableNumber - b.tableNumber), [tables]);
  const [main, setMain] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);

  const mainNo = Number(main) || null;
  const mainChoices = sorted.filter(t => !t.mergedInto);
  const joinChoices = sorted.filter(t => t.tableNumber !== mainNo && (!t.mergedInto || t.mergedInto === mainNo));
  const joined = sorted.filter(t => t.mergedInto);
  const ordersToCombine = [mainNo, ...picked].filter(n => sorted.find(t => t.tableNumber === n)?.status === 'occupied').length;

  const toggle = (n) => setPicked(p => (p.includes(n) ? p.filter(x => x !== n) : [...p, n]));

  const merge = async () => {
    if (!mainNo || !picked.length) return;
    setBusy(true);
    try {
      const res = await axios.post('/api/tables/merge', { mainTable: mainNo, tables: picked });
      toast.success(res.data?.message || 'Tables merged');
      onDone();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not merge the tables');
    } finally {
      setBusy(false);
    }
  };

  const separate = async (n) => {
    setBusy(true);
    try {
      const res = await axios.post('/api/tables/merge', { unmerge: n });
      toast.success(res.data?.message || 'Table separated');
      onDone();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not separate the table');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Merge Tables</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><XIcon size={16} /></button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label className="form-label" htmlFor="merge-main">1. Main table (the order and bill stay here)</label>
            <select id="merge-main" className="form-select" value={main}
              onChange={e => { setMain(e.target.value); setPicked([]); }}>
              <option value="">Choose a table…</option>
              {bySection(mainChoices).map(g => (
                <optgroup key={g.value} label={`${g.label} tables`}>
                  {g.tables.map(t => (
                    <option key={t._id} value={t.tableNumber}>T{tableLabel(t.tableNumber)} · {statusText(t)}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {mainNo && (
            <div className="form-group">
              <div className="form-label">2. Tables to join to T{tableLabel(mainNo)}</div>
              {joinChoices.length === 0 ? (
                <p className="text-sm text-muted">No other tables to join.</p>
              ) : bySection(joinChoices).map(g => (
                <div key={g.value} style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#4A5568', margin: '4px 0 6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {g.label} tables
                  </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 8 }}>
                  {g.tables.map(t => {
                    const on = picked.includes(t.tableNumber) || t.mergedInto === mainNo;
                    const already = t.mergedInto === mainNo;
                    return (
                      <button key={t._id} type="button" disabled={already || busy}
                        onClick={() => toggle(t.tableNumber)}
                        aria-pressed={on}
                        style={{
                          padding: '8px 4px', borderRadius: 8, cursor: already ? 'default' : 'pointer', textAlign: 'center',
                          border: `2px solid ${on ? '#FF6B35' : '#E2E8F0'}`, background: on ? '#fff3ee' : 'white',
                          opacity: already ? 0.6 : 1, font: 'inherit',
                        }}>
                        <div style={{ fontWeight: 800, fontSize: 14 }}>T{tableLabel(t.tableNumber)}</div>
                        <div style={{ fontSize: 10.5, color: t.status === 'occupied' ? '#c05621' : '#718096', fontWeight: 600 }}>
                          {already ? 'joined' : statusText(t)}
                        </div>
                      </button>
                    );
                  })}
                </div>
                </div>
              ))}
              {picked.length > 0 && (
                <div className="wt-hint" style={{ marginTop: 12 }}>
                  T{tableLabel(mainNo)} + {picked.map(n => `T${tableLabel(n)}`).join(' + ')} become one table with <strong>one bill</strong>.
                  {ordersToCombine > 1 && ' Their running orders are combined into one order (nothing is sent to the kitchen again).'}
                  {' '}All of them are freed together when the bill is made.
                </div>
              )}
            </div>
          )}

          {joined.length > 0 && (
            <div className="form-group" style={{ marginTop: 18 }}>
              <div className="form-label">Merged now</div>
              {joined.map(t => (
                <div key={t._id} className="flex-between" style={{ padding: '6px 0', borderBottom: '1px solid #EDF2F7', fontSize: 13 }}>
                  <span><strong>T{tableLabel(t.tableNumber)}</strong> <span className="text-muted">({sectionLabel(t.section)})</span> joined with T{tableLabel(t.mergedInto)}</span>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => separate(t.tableNumber)}>Separate</button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
          <button type="button" className="btn btn-primary" disabled={busy || !mainNo || !picked.length} onClick={merge}>
            {busy ? 'Merging…' : 'Merge Tables'}
          </button>
        </div>
      </div>
    </div>
  );
}
