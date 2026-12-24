'use client';

import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from '@/lib/router';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import { POWERED_BY } from '@/lib/brand';
import { BellRingIcon, ChartColumnIcon, ChefHatIcon, CircleCheckIcon, CloudOffIcon, ClipboardListIcon, ConciergeBellIcon, CreditCardIcon, LayoutDashboardIcon, LayoutGridIcon, LogOutIcon, MenuIcon, SettingsIcon, ShoppingBagIcon, UserCogIcon, UtensilsCrossedIcon } from 'lucide-react';

const ico = { size: 18, strokeWidth: 1.9 };

function NavItem({ icon, label, path, navigate, location, onNavigate }) {
  const active = location.pathname === path || location.pathname.startsWith(path + '/');
  return (
    <button className={`nav-item ${active ? 'active' : ''}`} onClick={() => { navigate(path); onNavigate?.(); }}>
      <span className="icon">{icon}</span>
      {label}
    </button>
  );
}

// `drawer`: the menu is hidden at every screen size and slides out only when the page opens it
// (the kitchen tablet), with `open` / `onOpenChange` controlled by the page's own menu button.
export default function Sidebar({ role, drawer = false, open: openProp, onOpenChange }) {
  const { user, restaurant, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const nav = (path) => navigate(path);
  const [openState, setOpenState] = useState(false);
  const open = drawer ? Boolean(openProp) : openState;
  const setOpen = (v) => {
    const next = typeof v === 'function' ? v(open) : v;
    if (drawer) onOpenChange?.(next); else setOpenState(next);
  };

  // Close the mobile drawer whenever the route changes
  useEffect(() => { setOpen(false); }, [location.pathname]);

  const adminLinks = [
    { icon: <LayoutDashboardIcon {...ico} />, label: 'Dashboard', path: '/admin/dashboard' },
    { icon: <LayoutGridIcon {...ico} />, label: 'Tables', path: '/admin/tables' },
    { icon: <ShoppingBagIcon {...ico} />, label: 'Takeaway', path: '/admin/takeaway' },
    { icon: <UtensilsCrossedIcon {...ico} />, label: 'Menu', path: '/admin/menu' },
    { icon: <ClipboardListIcon {...ico} />, label: 'Orders', path: '/admin/orders' },
    { icon: <CreditCardIcon {...ico} />, label: 'Billing', path: '/admin/billing' },
    { icon: <CloudOffIcon {...ico} />, label: 'Offline Billing', path: '/offline-billing' },
    { icon: <ChartColumnIcon {...ico} />, label: 'Reports', path: '/admin/reports' },
    { icon: <UserCogIcon {...ico} />, label: 'Staff', path: '/admin/staff' },
    { icon: <SettingsIcon {...ico} />, label: 'Settings', path: '/admin/settings' },
  ];

  // The manager has everything the admin has except Staff, Settings and Reports
  const managerLinks = adminLinks.filter(l => !['/admin/staff', '/admin/settings', '/admin/reports'].includes(l.path));

  const waiterLinks = [
    { icon: <LayoutGridIcon {...ico} />, label: 'Tables', path: '/waiter/tables' },
    { icon: <ClipboardListIcon {...ico} />, label: 'My Orders', path: '/waiter/orders' },
    { icon: <CloudOffIcon {...ico} />, label: 'Offline Orders', path: '/offline-orders' },
  ];

  const kitchenLinks = [
    { icon: <BellRingIcon {...ico} />, label: 'Live Orders', path: '/kitchen/orders' },
    { icon: <CircleCheckIcon {...ico} />, label: 'Completed', path: '/kitchen/completed' },
  ];

  const links = role === 'admin' ? adminLinks : role === 'manager' ? managerLinks : role === 'waiter' ? waiterLinks : kitchenLinks;

  // Get every menu screen ready in the background, so a click switches at once
  const router = useRouter();
  const prefetchKey = links.map(l => l.path).join('|');
  useEffect(() => {
    const paths = [...prefetchKey.split('|'), ...(role === 'admin' || role === 'manager' ? ['/waiter/tables', '/kitchen/orders'] : [])];
    const t = setTimeout(() => paths.filter(p => !p.startsWith('/offline-')).forEach(p => router.prefetch(p)), 300);
    return () => clearTimeout(t);
  }, [prefetchKey, role, router]);

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  return (
    <>
      {/* Mobile top bar with hamburger — only visible on small screens */}
      {!drawer && <div className="mobile-topbar">
        <button className="hamburger-btn" onClick={() => setOpen(o => !o)} aria-label="Toggle menu">
          <MenuIcon size={22} />
        </button>
        <span className="mobile-topbar-title">{restaurant?.name || 'Indian Tawa Fry'}</span>
      </div>}

      {open && <div className={`sidebar-backdrop ${drawer ? 'sidebar-backdrop-drawer' : ''}`} onClick={() => setOpen(false)} />}

      <div className={`sidebar ${drawer ? 'sidebar-drawer' : ''} ${open ? 'open' : ''}`}>
        <div className="sidebar-logo" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <h2>{restaurant?.name || 'Indian Tawa Fry'}</h2>
            <p>Restaurant Management</p>
          </div>
        </div>
        <nav className="sidebar-nav">
          <div className="nav-section-label">{role === 'kitchen' ? 'Kitchen Panel' : role === 'waiter' ? 'Captain Panel' : role === 'manager' ? 'Manager Panel' : 'Admin Panel'}</div>
          {links.map(l => (
            <NavItem key={l.path} {...l} navigate={nav} location={location} onNavigate={() => setOpen(false)} />
          ))}
          {(role === 'admin' || role === 'manager') && (
            <>
              <div className="nav-section-label" style={{ marginTop: 8 }}>Quick Access</div>
              <NavItem icon={<ConciergeBellIcon {...ico} />} label="Captain View" path="/waiter/tables" navigate={nav} location={location} onNavigate={() => setOpen(false)} />
              <NavItem icon={<ChefHatIcon {...ico} />} label="Kitchen View" path="/kitchen/orders" navigate={nav} location={location} onNavigate={() => setOpen(false)} />
            </>
          )}
        </nav>
        <div className="sidebar-footer">
          <div className="user-info">
            <div className="user-avatar">{user?.name?.charAt(0).toUpperCase()}</div>
            <div>
              <div className="user-name">{user?.name}</div>
              <div className="user-role">{user?.role === 'waiter' ? 'captain' : user?.role}</div>
            </div>
          </div>
          <button className="logout-btn" onClick={handleLogout}>
            <LogOutIcon size={16} /> Logout
          </button>
          <a className="sidebar-powered-by" href={POWERED_BY.url} target="_blank" rel="noopener noreferrer">
            Powered by <strong>{POWERED_BY.name}</strong>
          </a>
        </div>
      </div>
    </>
  );
}
