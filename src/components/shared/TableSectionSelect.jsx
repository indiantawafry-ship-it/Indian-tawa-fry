'use client';

import React, { useEffect, useState } from 'react';
import { DEFAULT_SECTION, TABLE_SECTIONS, isSection } from '../../lib/tables';
import { useAuth } from '../../context/AuthContext';

// The Dastarkhan / Upper / Lower choice for a table screen. Each login opens on its own
// default section (set per captain under Admin → Staff); a switch is kept for the rest of
// that browser tab's session, per user, so a shared device doesn't mix captains up.
export function useTableSection() {
  const { user } = useAuth() || {};
  const fallback = isSection(user?.defaultSection) ? user.defaultSection : DEFAULT_SECTION;
  const key = `srms.tableSection.${user?.id || 'anon'}`;
  const [section, setSection] = useState(fallback);
  useEffect(() => {
    let next = fallback;
    try {
      const saved = window.sessionStorage.getItem(key);
      if (isSection(saved)) next = saved;
    } catch { /* storage blocked: use the default */ }
    setSection(next);
  }, [key, fallback]);
  const choose = (value) => {
    setSection(value);
    try { window.sessionStorage.setItem(key, value); } catch { /* ignore */ }
  };
  return [section, choose];
}

// withAll: adds an "All" choice at the top (value 'all'), for Billing and the report
export default function TableSectionSelect({ value, onChange, counts = {}, withAll = false, style }) {
  return (
    <select
      className="form-select"
      aria-label="Table section"
      value={value}
      onChange={e => onChange(e.target.value)}
      style={{ width: 'auto', minWidth: 150, fontWeight: 700, ...style }}
    >
      {withAll && <option value="all">All</option>}
      {TABLE_SECTIONS.map(s => (
        <option key={s.value} value={s.value}>
          {s.label}{counts[s.value] !== undefined ? ` (${counts[s.value]})` : ''}
        </option>
      ))}
    </select>
  );
}
