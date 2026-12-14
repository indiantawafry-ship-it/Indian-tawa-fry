'use client';

// Discount (% off / ₹ off, with a reason) and "No GST (family visit)": the same box on the
// Billing page and in Bill History → Edit & Print.
export default function DiscountBox({ type, value, reason, noGst, settingsGst, discountAmount, tooMuch, onType, onValue, onReason, onNoGst }) {
  return (
    <>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Discount</div>
      <div style={{ display: 'flex', gap: 6, marginBottom: type === 'none' ? 0 : 10 }} role="group" aria-label="Discount type">
        {[['none', 'No discount'], ['percent', '% off'], ['amount', '₹ off']].map(([v, label]) => (
          <button key={v} type="button" onClick={() => onType(v)} aria-pressed={type === v}
            className={`btn btn-sm ${type === v ? 'btn-primary' : 'btn-ghost'}`} style={{ flex: 1 }}>
            {label}
          </button>
        ))}
      </div>
      {type !== 'none' && (
        <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 8 }}>
          <input className="form-input" type="number" min="0" max={type === 'percent' ? 100 : undefined} step="any"
            inputMode="decimal" aria-label={type === 'percent' ? 'Discount percent' : 'Discount amount in rupees'}
            placeholder={type === 'percent' ? '10 %' : '₹ 100'} value={value}
            onChange={e => onValue(e.target.value)} />
          <input className="form-input" maxLength={80} aria-label="Discount reason"
            placeholder="Reason (optional), e.g. Friend" value={reason}
            onChange={e => onReason(e.target.value)} />
        </div>
      )}
      {tooMuch && <div className="text-sm" style={{ color: '#E53E3E', marginTop: 6 }}>A discount cannot be more than 100%.</div>}
      {discountAmount > 0 && (
        <div className="text-sm text-muted" style={{ marginTop: 6 }}>
          ₹{discountAmount} off the food amount, before GST.
        </div>
      )}
      {settingsGst > 0 && (
        <label style={{
          display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
          border: noGst ? '1.5px solid #FF6B35' : '1px solid #E2E8F0', background: noGst ? '#FFF7F2' : 'white',
        }}>
          <input type="checkbox" checked={noGst} onChange={e => onNoGst(e.target.checked)} style={{ width: 18, height: 18 }} />
          <span style={{ flex: 1 }}>
            <span style={{ display: 'block', fontWeight: 700, fontSize: 13 }}>No GST (family visit)</span>
            <span className="text-sm text-muted">This bill is made without GST ({settingsGst}% not added).</span>
          </span>
        </label>
      )}
    </>
  );
}
