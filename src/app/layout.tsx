import type { Metadata, Viewport } from 'next';
import Providers from './providers';
import { currentSession } from '@/server/pageAuth';
import '@/styles/index.css';

// Every page depends on the signed-in session
export const dynamic = 'force-dynamic';

// Fonts are added by a small script so the page never waits for Google: on weak internet the
// screen would stay blank until that request gave up. System fonts show until they arrive.
const FONTS = 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Playfair+Display:wght@600;700&family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&display=swap';
const LOAD_FONTS = `(function(){var l=document.createElement('link');l.rel='stylesheet';l.href=${JSON.stringify(FONTS)};document.head.appendChild(l)})()`;

export const metadata: Metadata = {
  title: 'Indian Tawa Fry POS · by Noor Technolab',
  description: 'Indian Tawa Fry restaurant POS, powered by Noor Technolab',
  manifest: '/manifest.webmanifest',
  // Restaurant logo for browser tabs and Google search (Google needs a square icon in multiples of 48px).
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/favicon-48x48.png', sizes: '48x48', type: 'image/png' },
      { url: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/favicon-144x144.png', sizes: '144x144', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1a1a2e',
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await currentSession();
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <script dangerouslySetInnerHTML={{ __html: LOAD_FONTS }} />
      </head>
      <body>
        <Providers initialUser={session?.user ?? null} initialRestaurant={session?.restaurant ?? null}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
