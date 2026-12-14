import 'server-only';
import { cleanDayStartHour, DEFAULT_DAY_START_HOUR } from '@/lib/business-day';

function required(name: string): string {
  // Trimmed: a key pasted with a stray space (e.g. in the Vercel dashboard) still works
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env.local and fill it in.`);
  return value;
}

export const env = {
  get supabaseUrl() { return required('NEXT_PUBLIC_SUPABASE_URL'); },
  get supabaseAnonKey() { return required('NEXT_PUBLIC_SUPABASE_ANON_KEY'); },
  get serviceRoleKey() { return required('SUPABASE_SERVICE_ROLE_KEY'); },
  get customerSessionSecret() {
    const secret = required('CUSTOMER_SESSION_SECRET');
    if (secret.length < 32) throw new Error('CUSTOMER_SESSION_SECRET must be at least 32 characters long.');
    return secret;
  },
  // Day boundaries for reports and bill filters follow the restaurant's local time.
  get timeZone() { return process.env.RESTAURANT_TIMEZONE || 'Asia/Kolkata'; },
  // Hour the business day starts (0–11). Default 6: the night until 5:59 AM still counts as the
  // previous day for bill numbers, reports and discount days.
  get dayStartHour() { return cleanDayStartHour(process.env.RESTAURANT_DAY_START_HOUR ?? DEFAULT_DAY_START_HOUR); },
};
