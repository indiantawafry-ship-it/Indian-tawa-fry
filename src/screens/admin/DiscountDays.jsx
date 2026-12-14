'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';

const prettyDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const range = (o) => (o.from === o.to ? prettyDate(o.from) : `${prettyDate(o.from)} – ${prettyDate(o.to)}`);

// Settings: a % discount on every bill from one date to another (both days included),
// e.g. 15 % for the Eid week. While it runs, the bill screen starts with this discount;
// the cashier can still change or remove it on a bill.
export default function DiscountDays() {
  const [offers, setOffers] = useState([]);
  const [today, setToday] = useState('');
  const [form, setForm] = useState({ from: '', to: '', percent: '', reason: '' });
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const res = await axios.get('/api/discount-days');
      setOffers(res.data.days || []);
      setToday(res.data.today || '');
    } catch {
      toast.error('Could not load the discount offers');
    }
  };

  useEffect(() => { load(); }, []);

  const save = async (e) => {
    e.preventDefault();
    if (form.to && form.from && form.to < form.from) { toast.error('The To date must be on or after the From date'); return; }
    setSaving(true);
    try {
      const to = form.to || form.from;
      await axios.post('/api/discount-days', { from: form.from, to, percent: Number(form.percent), reason: form.reason });
      toast.success(`${form.percent}% discount set for ${range({ from: form.from, to })}`);
      setForm({ from: '', to: '', percent: '', reason: '' });
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the discount');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (o) => {
    if (!window.confirm(`Remove the ${o.percent}% discount (${range(o)})?`)) return;
    try {
      await axios.delete(`/api/discount-days/${o._id}`);
      toast.success('Discount removed');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not remove the discount');
    }
  };

  return (
    <form className="card" onSubmit={save}>
      <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem', marginBottom: 4 }}>Discount Days</h3>
      <p className="text-sm text-muted" style={{ marginBottom: 16 }}>
        Every bill from the From date to the To date (both included) gets this % off the total bill.
        The cashier can still change it on a bill.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <div className="form-group">
          <label className="form-label" htmlFor="dd-from">From</label>
          <input id="dd-from" className="form-input" type="date" required min={today || undefined}
            value={form.from}
            onChange={e => setForm(p => ({ ...p, from: e.target.value, to: p.to && p.to < e.target.value ? e.target.value : p.to }))} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="dd-to">To</label>
          <input id="dd-to" className="form-input" type="date" required min={form.from || today || undefined}
            value={form.to} onChange={e => setForm(p => ({ ...p, to: e.target.value }))} />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 10 }}>
        <div className="form-group">
          <label className="form-label" htmlFor="dd-percent">Discount %</label>
          <input id="dd-percent" className="form-input" type="number" required min="1" max="100" step="any" inputMode="decimal"
            placeholder="10" value={form.percent} onChange={e => setForm(p => ({ ...p, percent: e.target.value }))} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="dd-reason">Reason (optional)</label>
          <input id="dd-reason" className="form-input" maxLength={80} placeholder="e.g. Eid offer, Anniversary"
            value={form.reason} onChange={e => setForm(p => ({ ...p, reason: e.target.value }))} />
        </div>
      </div>
      <button type="submit" className="btn btn-primary w-full" disabled={saving}>
        {saving ? 'Saving…' : 'Save Discount'}
      </button>

      <div style={{ marginTop: 18 }}>
        <div className="form-label">Current &amp; upcoming</div>
        {offers.length === 0 ? (
          <p className="text-sm text-muted">No discount offers set.</p>
        ) : offers.map(o => {
          const running = today && o.from <= today && o.to >= today;
          return (
            <div key={o._id} className="flex-between" style={{ padding: '8px 0', borderBottom: '1px solid #EDF2F7', gap: 8 }}>
              <div style={{ fontSize: 13, minWidth: 0 }}>
                <strong>{range(o)}</strong>
                {running && <span className="badge badge-green" style={{ marginLeft: 6 }}>Running now</span>}
                <div className="text-muted">{o.percent}% off{o.reason ? ` · ${o.reason}` : ''}</div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" style={{ color: '#E53E3E' }} onClick={() => remove(o)}>Remove</button>
            </div>
          );
        })}
      </div>
    </form>
  );
}
