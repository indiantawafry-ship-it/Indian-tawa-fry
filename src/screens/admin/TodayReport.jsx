'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { BanknoteIcon, ClipboardListIcon, CreditCardIcon, IndianRupeeIcon, SmartphoneIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { businessInstant } from '@/lib/business-day';
import { TABLE_SECTIONS } from '@/lib/tables';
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
  const [data, setData] = useState(null);
  const [section, setSection] = useState('all');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const load = () => axios.get('/api/reports/today')
      .then(r => { setData(r.data); setFailed(false); })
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

  const report = section === 'all' ? data : data?.sections?.[section];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Today&apos;s Report</h1>
          <span className="text-sm text-muted">{businessInstant(new Date(), restaurant?.dayStartHour).toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
        </div>
        <select className="form-select" aria-label="Table section" value={section} onChange={e => setSection(e.target.value)}
          style={{ width: 'auto', minWidth: 150, fontWeight: 700 }}>
          <option value="all">All</option>
          {TABLE_SECTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>
      <div className="page-body">
        {!report && !failed && <Loader label="Loading report…" />}
        {failed && <div className="empty-state card mb-16"><p>Could not load the report. Check the internet.</p></div>}
        {report && (
          <>
            <div className="stat-grid">
              <Stat icon={<ClipboardListIcon size={22} />} color="orange" value={report.total.bills} label="Total Bills" />
              <Stat icon={<IndianRupeeIcon size={22} />} color="orange" value={money(report.total.amount)} label="Total Amount" />
            </div>
            <div className="stat-grid">
              {PAID_BY.map(({ mode, label, color, Icon }) => (
                <Stat key={mode} icon={<Icon size={22} />} color={color} value={money(report[mode].amount)} label={`${label} · ${billCount(report[mode].bills)}`} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
