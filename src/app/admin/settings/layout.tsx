import { requirePageRole } from '@/server/pageAuth';

export const dynamic = 'force-dynamic';

// Staff and Settings are for the admin only (a manager is sent back to the dashboard).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageRole(['admin']);
  return children;
}
