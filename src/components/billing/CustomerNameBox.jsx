'use client';

// The name printed on the bill: the same box on the Billing page and in Bill History → Edit & Print.
// Empty is fine: the bill then prints without a name.
export default function CustomerNameBox({ value, onChange }) {
  return (
    <div>
      <label className="form-label" htmlFor="bill-customer-name">Customer name (optional)</label>
      <input id="bill-customer-name" className="form-input" type="text" placeholder="e.g. Rahul" maxLength={60}
        autoComplete="off" autoCapitalize="words" value={value} onChange={e => onChange(e.target.value)} />
    </div>
  );
}
