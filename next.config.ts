import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';
const CSP = [
  "default-src 'self'",
  // Next.js puts small inline scripts in every page; the dev server also needs eval
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co${isDev ? ' ws: http://localhost:*' : ''}`,
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Lets phones / tablets on the restaurant Wi-Fi open the dev server (npm run dev) at
  // http://<this PC's IP>:3000. Only affects development, not the live site.
  allowedDevOrigins: ['192.168.1.9', '192.168.1.*', '192.168.0.*'],
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        // The browser may only load code / data from this site, Supabase (data + live updates)
        // and Google Fonts. An injected script from anywhere else is blocked (audit SEC-01).
        { key: 'Content-Security-Policy', value: CSP },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
      ],
    }];
  },
};

export default nextConfig;
