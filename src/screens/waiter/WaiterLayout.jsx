'use client';

import React from 'react';
import Sidebar from '../../components/shared/Sidebar';
import { SocketProvider } from '../../context/SocketContext';
import { useAuth } from '../../context/AuthContext';
import DishReadyAlert from '../../components/shared/DishReadyAlert';

// The pages themselves are Next.js routes under src/app/waiter/*
export default function WaiterLayout({ children }) {
  const { user } = useAuth();
  return (
    <SocketProvider role="waiter">
      <DishReadyAlert />
      <div className="app-layout">
        <Sidebar role={['admin', 'manager'].includes(user?.role) ? user.role : 'waiter'} />
        <div className="main-content">
          {children}
        </div>
      </div>
    </SocketProvider>
  );
}
