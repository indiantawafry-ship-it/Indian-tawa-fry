import { requirePageRole } from '@/server/pageAuth';
import Shell from './shell';

export const dynamic = 'force-dynamic';

// Server-side guard: the admin and the manager may open these screens
// (Staff and Settings have their own admin-only layout).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageRole(['admin', 'manager']);
  return <Shell>{children}</Shell>;
}
