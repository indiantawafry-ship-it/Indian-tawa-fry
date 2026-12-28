'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts';

const PAYMENT_COLORS = { CASH: '#38a169', UPI: '#3182ce', CARD: '#805ad5' };
import { useAuth } from '../../context/AuthContext';
import { CircleCheckIcon, ClipboardListIcon, IndianRupeeIcon, TrophyIcon } from 'lucide-react';
import { paidBy, paymentText } from '@/lib/payments';
import { tableLabel } from '@/lib/tables';
import { businessDateString } from '@/lib/business-day';
import Loader from '../../components/shared/Loader';
import { dayLabel, weekday } from '@/lib/reportExcel';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dayCell = { padding: '8px 10px' }; // a whole month fits with less scrolling

export default function Reports() {
  const { restaurant, user } = useAuth();
  // The manager gets the Daily report only; Monthly stays with the admin
  const isAdmin = user?.role === 'admin';
  const [downloading, setDownloading] = useState(false);
  const [tab, setTab] = useState('daily');
  const [daily, setDaily] = useState(null);
  const [monthly, setMonthly] = useState(null);
  const [reportLoading, setReportLoading] = useState(true);
  // Today's business date (after midnight, before the day-start hour, it is still yesterday)
  const [date, setDate] = useState(() => businessDateString(restaurant?.dayStartHour));
  // Monthly tab: bill amount per day, From – To (starts as this month so far)
  const [from, setFrom] = useState(() => `${businessDateString(restaurant?.dayStartHour).slice(0, 8)}01`);
  const [to, setTo] = useState(() => businessDateString(restaurant?.dayStartHour));
  const [refresh, setRefresh] = useState(0);
  const badRange = from > to;

  useEffect(() => {
    if (tab === 'monthly' && badRange) return undefined;
    let old = false; // the dates were changed again before this answer came
    setReportLoading(true);
    const req = tab === 'daily'
      ? axios.get(`/api/reports/daily?date=${date}`).then(r => { if (!old) setDaily(r.data); })
      : axios.get(`/api/reports/daywise?from=${from}&to=${to}`).then(r => { if (!old) setMonthly(r.data.days || []); });
    req.catch(err => {
      if (old) return;
      if (tab === 'monthly') setMonthly(null); // never show another period's amounts
      toast.error(err.response?.data?.message || 'Could not load the report');
    }).finally(() => { if (!old) setReportLoading(false); });
    return () => { old = true; };
  }, [tab, date, from, to, badRange, refresh]);

  // How the day's bills were paid (set per bill from Orders → payment button)
  const payments = daily ? ['cash', 'upi', 'card'].map(mode => ({
    name: mode.toUpperCase(),
    value: Number(daily.paymentBreakdown?.[mode] || 0),
    bills: paidBy(daily.bills || [], mode).bills,
  })) : [];
  const pieData = payments.filter(p => p.value > 0);

  // Excel download of the report on screen (daily: summary, bill-wise, item-wise; monthly: amount per day)
  const downloadExcel = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const excel = await import('@/lib/reportExcel');
      if (tab === 'daily') {
        if (!daily) return;
        await excel.downloadDailyReport(daily, date, restaurant);
      } else {
        if (!monthly) return;
        await excel.downloadMonthlyReport(monthly, from, to, restaurant);
      }
      toast.success('Report downloaded');
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Could not create the Excel report');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Reports & Analytics</h1>
        <div className="flex-gap">
          <button className={`btn btn-sm ${tab === 'daily' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('daily')}>Daily</button>
          {isAdmin && <button className={`btn btn-sm ${tab === 'monthly' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('monthly')}>Monthly</button>}
          <button className="btn btn-sm btn-success" onClick={downloadExcel}
            disabled={downloading || (tab === 'daily' ? !daily : !monthly?.length || badRange || reportLoading)}>
            {downloading ? 'Preparing…' : 'Download Excel'}
          </button>
        </div>
      </div>
      <div className="page-body">
        {tab === 'daily' && (
          <div>
            <div className="card mb-16">
              <div className="flex-gap">
                <label className="form-label" style={{ margin: 0 }}>Select Date:</label>
                <input type="date" className="form-input" style={{ width: 200 }} value={date} onChange={e => setDate(e.target.value)} />
              </div>
            </div>
            {reportLoading ? <Loader label="Loading report…" /> : daily && (
              <>
                <div className="stat-grid">
                  <div className="stat-card">
                    <div className="stat-icon orange"><IndianRupeeIcon size={22} /></div>
                    <div><div className="stat-value">₹{(daily.totalRevenue || 0).toLocaleString()}</div><div className="stat-label">Total Revenue</div></div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon blue"><ClipboardListIcon size={22} /></div>
                    <div><div className="stat-value">{daily.totalOrders}</div><div className="stat-label">Total Orders</div></div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon green"><CircleCheckIcon size={22} /></div>
                    <div><div className="stat-value">{daily.completedOrders}</div><div className="stat-label">Completed</div></div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon purple"><TrophyIcon size={22} /></div>
                    <div>
                      <div className="stat-value" style={{ fontSize: '1.1rem' }}>{daily.topItems?.[0]?.name || '-'}</div>
                      <div className="stat-label">Top Selling Item</div>
                    </div>
                  </div>
                </div>

                <div className="grid-2" style={{ gap: 24 }}>
                  <div className="card">
                    <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem', marginBottom: 16 }}>Top 5 Items</h3>
                    {daily.topItems?.length > 0 ? (
                      <ResponsiveContainer width="100%" height={220}>
                        <BarChart data={daily.topItems}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                          <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Bar dataKey="quantity" fill="#FF6B35" radius={[4, 4, 0, 0]} name="Qty Sold" />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : <div className="empty-state" style={{ padding: 30 }}><p>No data</p></div>}
                  </div>

                  <div className="card">
                    <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem', marginBottom: 16 }}>Payment Breakdown</h3>
                    {pieData.length > 0 ? (
                      <>
                        <ResponsiveContainer width="100%" height={180}>
                          <PieChart>
                            <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={70} label={({ name, value }) => `${name}: ₹${value}`}>
                              {pieData.map(p => <Cell key={p.name} fill={PAYMENT_COLORS[p.name]} />)}
                            </Pie>
                            <Legend />
                          </PieChart>
                        </ResponsiveContainer>
                        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                          {payments.map(p => (
                            <div key={p.name} style={{ flex: 1, textAlign: 'center', background: '#F7FAFC', borderRadius: 8, padding: '8px 4px', borderTop: `3px solid ${PAYMENT_COLORS[p.name]}` }}>
                              <div style={{ fontSize: 11, fontWeight: 700, color: '#718096' }}>{p.name}</div>
                              <div style={{ fontWeight: 800 }}>₹{p.value.toLocaleString()}</div>
                              <div style={{ fontSize: 11, color: '#718096' }}>{p.bills} bill{p.bills === 1 ? '' : 's'}</div>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : <div className="empty-state" style={{ padding: 30 }}><p>No payment data</p></div>}
                  </div>
                </div>

                {daily.bills?.length > 0 && (
                  <div className="card mt-24">
                    <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem', marginBottom: 14 }}>Bills for {date}</h3>
                    <div className="table-wrapper">
                      <table>
                        <thead><tr><th>Bill #</th><th>Order #</th><th>Table</th><th>Total</th><th>Payment</th><th>Time</th></tr></thead>
                        <tbody>
                          {daily.bills.map(b => (
                            <tr key={b._id}>
                              <td><strong>#{b.billNumber}</strong></td>
                              <td>#{b.orderNumber}</td>
                              <td>{tableLabel(b.tableNumber)}</td>
                              <td><strong style={{ color: '#FF6B35' }}>₹{b.totalAmount}</strong></td>
                              <td><span className="badge badge-green" style={{ textTransform: b.paymentMode === 'both' ? 'none' : 'uppercase' }}>{b.paymentMode === 'both' ? paymentText(b) : b.paymentMode}</span></td>
                              <td className="text-sm text-muted">{new Date(b.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'monthly' && (
          <div style={{ maxWidth: 720 }}>
            <div className="card mb-16">
              <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                <div className="flex-gap">
                  <label className="form-label" style={{ margin: 0 }} htmlFor="report-from">From:</label>
                  <input id="report-from" type="date" className="form-input" style={{ width: 170 }} value={from}
                    onChange={e => e.target.value && setFrom(e.target.value)} />
                </div>
                <div className="flex-gap">
                  <label className="form-label" style={{ margin: 0 }} htmlFor="report-to">To:</label>
                  <input id="report-to" type="date" className="form-input" style={{ width: 170 }} value={to}
                    onChange={e => e.target.value && setTo(e.target.value)} />
                </div>
                <button type="button" className="btn btn-primary btn-sm" disabled={badRange || reportLoading} onClick={() => setRefresh(n => n + 1)}>Refresh</button>
              </div>
            </div>
            {badRange ? (
              <div className="empty-state card"><p>The From date must be before the To date.</p></div>
            ) : reportLoading ? <Loader label="Loading report…" /> : monthly && (
              <div className="table-wrapper">
                <table style={{ minWidth: 0 }}>
                  <thead><tr><th style={dayCell}>Bill Date</th><th style={dayCell}>Day</th><th style={{ ...dayCell, textAlign: 'right' }}>Bill Amount</th></tr></thead>
                  <tbody>
                    {monthly.length === 0 && (
                      <tr><td colSpan={3} className="text-center text-muted" style={{ padding: 40 }}>No bills between these dates</td></tr>
                    )}
                    {monthly.map(d => (
                      <tr key={d.date}>
                        <td style={{ ...dayCell, whiteSpace: 'nowrap' }}><strong>{dayLabel(d.date)}</strong></td>
                        <td style={dayCell}>{weekday(d.date)}</td>
                        <td style={{ ...dayCell, textAlign: 'right' }}>{money(d.revenue)}</td>
                      </tr>
                    ))}
                    {monthly.length > 0 && (
                      <tr style={{ background: '#fff3ee', fontWeight: 800 }}>
                        <td colSpan={2} style={{ padding: '12px 10px' }}>TOTAL</td>
                        <td style={{ padding: '12px 10px', textAlign: 'right', color: '#FF6B35', fontSize: '1.05rem' }}>{money(monthly.reduce((s, d) => s + d.revenue, 0))}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
