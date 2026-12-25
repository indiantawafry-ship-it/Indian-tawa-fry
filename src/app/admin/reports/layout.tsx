import { requirePageRole } from '@/server/pageAuth';

export const dynamic = 'force-dynamic';

// Reports: the admin sees everything, the manager only today (see page.jsx).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageRole(['admin', 'manager']);
  return children;
}
