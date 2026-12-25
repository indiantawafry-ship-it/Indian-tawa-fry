'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { BanknoteIcon, ClipboardListIcon, CreditCardIcon, IndianRupeeIcon, SmartphoneIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { businessInstant } from '@/lib/business-day';
import { TABLE_SECTIONS, tableLabel } from '@/lib/tables';
import Loader from '../../components/shared/Loader';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const billCount = (n) => `${n} bill${n === 1 ? '' : 's'}`;
const PAID_BY = [
  { mode: 'upi', label: 'GPay (UPI)', color: 'blue', Icon: SmartphoneIcon },
  { mode: 'cash', label: 'Cash', color: 'green', Icon: BanknoteIcon },
  { mode: 'card', label: 'Card', color: 'purple', Icon: CreditCardIcon },
];

function Stat({ icon, color, value, label }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${color}`}>{icon}</div>
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
      </div>
    </div>
  );
}

// Reports for the manager: today only. The admin has the full Reports screen.
export default function TodayReport() {
  const socket = useSocket();
  const { restaurant } = useAuth();
  const [report, setReport] = useState(null);
  const [section, setSection] = useState('all');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const load = () => axios.get('/api/reports/today')
      .then(r => { setReport(r.data); setFailed(false); })
      .catch(() => setFailed(true));
    load();
    // At once on every bill or payment change; the timer is the safety net
    const timer = setInterval(load, 60000);
    const events = ['bill-created', 'bill-updated'];
    if (socket) events.forEach(e => socket.on(e, load));
    return () => {
      clearInterval(timer);
      if (socket) events.forEach(e => socket.off(e, load));
    };
  }, [socket]);

  // The dropdown decides both the figures at the top and the list below
  const bills = (report?.list || []).filter(b => section === 'all' || b.section === section);
  const sum = (list) => ({ bills: list.length, amount: Math.round(list.reduce((s, b) => s + b.amount, 0) * 100) / 100 });
  const total = sum(bills);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Today&apos;s Report</h1>
          <span className="text-sm text-muted">{businessInstant(new Date(), restaurant?.dayStartHour).toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
        </div>
      </div>
      <div className="page-body">
        {!report && !failed && <Loader label="Loading report…" />}
        {failed && <div className="empty-state card mb-16"><p>Could not load the report. Check the internet.</p></div>}
        {report && (
          <>
            <div className="stat-grid">
              <Stat icon={<ClipboardListIcon size={22} />} color="orange" value={total.bills} label="Total Bills" />
              <Stat icon={<IndianRupeeIcon size={22} />} color="orange" value={money(total.amount)} label="Total Amount" />
            </div>
            <div className="stat-grid">
              {PAID_BY.map(({ mode, label, color, Icon }) => {
                const paid = sum(bills.filter(b => b.paymentMode === mode));
                return <Stat key={mode} icon={<Icon size={22} />} color={color} value={money(paid.amount)} label={`${label} · ${billCount(paid.bills)}`} />;
              })}
            </div>

            <div className="flex-between" style={{ margin: '8px 0 14px', gap: 12 }}>
              <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem' }}>Bills</h3>
              <select className="form-select" aria-label="Table section" value={section} onChange={e => setSection(e.target.value)}
                style={{ width: 'auto', minWidth: 150, fontWeight: 700 }}>
                <option value="all">All</option>
                {TABLE_SECTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr><th>BILL NO</th><th>TABLE</th><th>CUSTOMER</th><th>AMOUNT</th><th>PAYMENT</th><th>TIME</th></tr>
                </thead>
                <tbody>
                  {bills.length === 0 && (
                    <tr><td colSpan={6} className="text-center text-muted" style={{ padding: 40 }}>No bills yet today</td></tr>
                  )}
                  {bills.map(b => (
                    <tr key={b.id}>
                      <td><strong>{b.billNo}</strong></td>
                      <td>{b.tables.length ? b.tables.map(tableLabel).join(' + ') : `Parcel ${b.parcel}`.trim()}</td>
                      <td>{b.customer || <span className="text-muted">-</span>}</td>
                      <td><strong style={{ color: '#FF6B35' }}>{money(b.amount)}</strong></td>
                      <td>{PAID_BY.find(p => p.mode === b.paymentMode)?.label || b.paymentMode}</td>
                      <td className="text-sm text-muted">{new Date(b.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
