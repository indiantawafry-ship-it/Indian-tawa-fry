'use client';

import React from 'react';
import Sidebar from '../../components/shared/Sidebar';
import { SocketProvider } from '../../context/SocketContext';
import { useAuth } from '../../context/AuthContext';

// The pages themselves are Next.js routes under src/app/kitchen/*
export default function KitchenLayout({ children }) {
  const { user } = useAuth();
  return (
    <SocketProvider role="kitchen">
      <div className="app-layout">
        <Sidebar role={['admin', 'manager'].includes(user?.role) ? user.role : 'kitchen'} />
        <div className="main-content">
          {children}
        </div>
      </div>
    </SocketProvider>
  );
}
