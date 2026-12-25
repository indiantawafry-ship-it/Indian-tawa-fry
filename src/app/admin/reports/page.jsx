'use client';

import dynamic from 'next/dynamic';
import { useAuth } from '@/context/AuthContext';
import Loader from '@/components/shared/Loader';
import TodayReport from '@/screens/admin/TodayReport';

// The admin's screen brings the charts with it; the manager's PC does not need to load them
const Reports = dynamic(() => import('@/screens/admin/Reports'), { loading: () => <Loader label="Loading report…" /> });

export default function Page() {
  const { user } = useAuth();
  return user?.role === 'admin' ? <Reports /> : <TodayReport />;
}
