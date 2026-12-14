import { requirePageRole } from '@/server/pageAuth';

export const dynamic = 'force-dynamic';

// Reports: admin only (like Staff and Settings).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageRole(['admin']);
  return children;
}
