'use client';

import React from 'react';
import Sidebar from '../../components/shared/Sidebar';
import { SocketProvider } from '../../context/SocketContext';
import { useAuth } from '../../context/AuthContext';
import KotAlert from '../../components/shared/KotAlert';

// The pages themselves are Next.js routes under src/app/admin/*
export default function AdminLayout({ children }) {
  const { user } = useAuth();
  const role = user?.role === 'manager' ? 'manager' : 'admin'; // the manager sees the same screens, minus Staff / Settings
  return (
    <SocketProvider role={role}>
      <div className="app-layout">
        <Sidebar role={role} />
        <div className="main-content">
          <KotAlert />
          {children}
        </div>
      </div>
    </SocketProvider>
  );
}
