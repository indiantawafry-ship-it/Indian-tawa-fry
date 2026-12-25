'use client';

import React, { useEffect, useState } from 'react';
import { MenuIcon } from 'lucide-react';
import Sidebar from '../../components/shared/Sidebar';
import { SocketProvider } from '../../context/SocketContext';
import { useOfflinePages } from '@/lib/use-offline-pages';
import { useAuth } from '../../context/AuthContext';

function Clock() {
  const [now, setNow] = useState(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);
  if (!now) return null;
  return <span className="kds-clock">{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>;
}

export function KitchenTopbar({ children }) {
  const { restaurant } = useAuth();
  return (
    <header className="kds-topbar">
      {children}
      <div className="kds-brand">
        <span className="kds-title">Kitchen</span>
        <span className="kds-sub">{restaurant?.name || 'Indian Tawa Fry'}</span>
      </div>
      <Clock />
    </header>
  );
}

// The kitchen's own tablet: with no internet it opens the saved Kitchen screen
function KitchenTablet() {
  useOfflinePages('/offline-kitchen');
  return null;
}

// Kitchen tablet: full screen. The menu stays hidden behind the ☰ button.
// The pages themselves are Next.js routes under src/app/kitchen/*
export default function KitchenLayout({ children }) {
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  // Admin / manager opening Kitchen View: keep their usual sidebar, always open
  if (['admin', 'manager'].includes(user?.role)) {
    return (
      <SocketProvider role="kitchen">
        <div className="app-layout kds-in-admin">
          <Sidebar role={user.role} />
          <div className="main-content kds-layout">{children}</div>
        </div>
      </SocketProvider>
    );
  }
  return (
    <SocketProvider role="kitchen">
      <div className="kds-layout">
        <Sidebar role="kitchen" drawer open={menuOpen} onOpenChange={setMenuOpen} />
        <KitchenTablet />
        <KitchenTopbar>
          <button type="button" className="kds-menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <MenuIcon size={26} />
          </button>
        </KitchenTopbar>
        <main className="kds-main">{children}</main>
      </div>
    </SocketProvider>
  );
}
