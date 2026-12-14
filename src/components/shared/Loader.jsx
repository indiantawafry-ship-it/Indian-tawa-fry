'use client';

import React from 'react';

// Shown while a screen's data is loading, so it never flashes "No items found" first.
//   <Loader label="Loading menu…" />            spinner + text (lists, panels)
//   <SkeletonCards count={8} height={120} />     shimmering placeholder cards (menu grids)

export default function Loader({ label = 'Loading…', compact = false }) {
  return (
    <div className={`app-loader${compact ? ' compact' : ''}`} role="status" aria-live="polite">
      <span className="app-loader-ring" aria-hidden="true" />
      <span className="app-loader-label">{label}</span>
    </div>
  );
}

export function SkeletonCards({ count = 8, height = 120, minWidth = 200, label = 'Loading…' }) {
  return (
    <div role="status" aria-live="polite" aria-label={label}>
      <div className="skeleton-grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${minWidth}px, 1fr))` }}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="skeleton-card" style={{ height }}>
            <span className="skeleton-line" style={{ width: '35%' }} />
            <span className="skeleton-line" style={{ width: '80%', height: 14 }} />
            <span className="skeleton-line" style={{ width: '55%' }} />
            <span className="skeleton-line" style={{ width: '100%', height: 28, marginTop: 'auto', borderRadius: 8 }} />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
