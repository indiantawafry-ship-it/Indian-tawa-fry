'use client';

import React, { useState } from 'react';
import '@/styles/guest.css';

// The page the table QR opens: Menu, Today's Special, Google review, Instagram, Wi-Fi and WhatsApp.
// Links come from Settings → Guest Page (Table QR).

const Chevron = () => (
  <svg className="gw-chev" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const MenuIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 6.5h16M4 12h16M4 17.5h16" stroke="#1d1712" strokeWidth="2.8" strokeLinecap="round" />
  </svg>
);

const StarIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" fill="#e0a526" stroke="#1d1712" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

const WifiIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M2.5 9a14 14 0 0 1 19 0" stroke="#1d1712" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M5.5 12.3a9.5 9.5 0 0 1 13 0" stroke="#1d1712" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M8.6 15.5a5 5 0 0 1 6.8 0" stroke="#1d1712" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="12" cy="19.2" r="1.7" fill="#1d1712" />
  </svg>
);

const InstagramIcon = () => (
  <svg width="30" height="30" viewBox="0 0 48 48" aria-hidden="true">
    <defs>
      <radialGradient id="gw-ig" cx="0.3" cy="1.05" r="1.25">
        <stop offset="0" stopColor="#fdd56b" />
        <stop offset="0.25" stopColor="#fd8a3c" />
        <stop offset="0.5" stopColor="#e9306a" />
        <stop offset="0.78" stopColor="#c02ea9" />
        <stop offset="1" stopColor="#5b51d8" />
      </radialGradient>
    </defs>
    <rect x="3" y="3" width="42" height="42" rx="12" fill="url(#gw-ig)" />
    <rect x="11" y="11" width="26" height="26" rx="8" fill="none" stroke="#fff" strokeWidth="3.4" />
    <circle cx="24" cy="24" r="6.2" fill="none" stroke="#fff" strokeWidth="3.4" />
    <circle cx="32.4" cy="15.6" r="2.1" fill="#fff" />
  </svg>
);

const WhatsAppIcon = () => (
  <svg width="32" height="32" viewBox="0 0 48 48" aria-hidden="true">
    <path d="M24 4C13 4 4 12.9 4 23.8c0 3.6 1 7 2.8 10L4 44l10.5-2.7A20 20 0 0 0 24 43.6c11 0 20-8.9 20-19.8S35 4 24 4z" fill="#25d366" />
    <path d="M24 4C13 4 4 12.9 4 23.8c0 3.6 1 7 2.8 10L4 44l10.5-2.7A20 20 0 0 0 24 43.6c11 0 20-8.9 20-19.8S35 4 24 4z" fill="none" stroke="#fff" strokeWidth="2.6" />
    <path d="M34.6 29.3c-.5-.3-3.1-1.5-3.6-1.7-.5-.2-.8-.3-1.2.3-.3.5-1.4 1.7-1.7 2-.3.3-.6.4-1.1.1-.5-.3-2.2-.8-4.2-2.6-1.6-1.4-2.6-3.1-2.9-3.6-.3-.5 0-.8.2-1.1l.8-.9c.2-.3.3-.5.5-.9.2-.3.1-.7 0-.9l-1.6-3.9c-.4-1-.9-.9-1.2-.9h-1c-.3 0-.9.1-1.4.7-.5.5-1.8 1.8-1.8 4.4s1.9 5.1 2.2 5.5c.3.3 3.7 5.7 9 8 1.3.5 2.3.9 3 1.1 1.3.4 2.4.3 3.3.2 1-.2 3.1-1.3 3.6-2.5.4-1.2.4-2.3.3-2.5-.2-.3-.5-.4-1-.6z" fill="#fff" />
  </svg>
);

const GoogleIcon = () => (
  <svg width="30" height="30" viewBox="0 0 48 48" aria-hidden="true">
    <path d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z" fill="#4285f4" />
    <path d="M6.3 14.7l7 5.1C15.1 15.1 19.2 11 24 11c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 15.6 2 8.3 6.8 4.6 13.7z" fill="#ea4335" />
    <path d="M24 46c5.5 0 10.4-1.9 14.2-5.1l-6.6-5.6C29.5 36.6 26.9 37 24 37c-6 0-11.1-4-12.9-9.6l-7 5.4C7.9 40.8 15.4 46 24 46z" fill="#34a853" />
    <path d="M44.5 20H24v8.5h11.8c-.9 2.6-2.5 4.8-4.6 6.3l6.6 5.6C42.2 36.4 45 30.7 45 24c0-1.3-.2-2.7-.5-4z" fill="#4285f4" />
    <path d="M11.1 27.4A13 13 0 0 1 11 24c0-1.5.3-2.9.7-4.2l-7-5.1A21.8 21.8 0 0 0 2 24c0 3.2.7 6.2 2 8.9z" fill="#fbbc05" />
  </svg>
);

const Diamond = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <rect x="3" y="3" width="10" height="10" transform="rotate(45 8 8)" fill="none" stroke="#c9963a" strokeWidth="2" />
    <rect x="6.2" y="6.2" width="3.6" height="3.6" transform="rotate(45 8 8)" fill="#c9963a" />
  </svg>
);

function Divider() {
  return <div className="gw-divider" aria-hidden="true"><span /><Diamond /><span /></div>;
}

function Row({ icon, label, href, onClick, external }) {
  const inner = (<><span className="gw-icon">{icon}</span><span className="gw-sep" aria-hidden="true" /><span className="gw-label">{label}</span><Chevron /></>);
  return (
    <li>
      {href ? (
        <a className="gw-link" href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{inner}</a>
      ) : (
        <button type="button" className="gw-link" onClick={onClick}>{inner}</button>
      )}
    </li>
  );
}

export default function GuestWelcome({ name, links }) {
  const [sheet, setSheet] = useState(null); // 'wifi' | { missing: label }
  const [copied, setCopied] = useState(false);
  const restaurant = name || 'Restaurant';
  const wa = links.whatsappNumber
    ? `https://wa.me/${links.whatsappNumber}?text=${encodeURIComponent(`Hi ${restaurant}!`)}`
    : null;

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(links.wifiPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const missing = (label) => () => setSheet({ missing: label });

  return (
    <main className="gw-page">
      <div className="gw-phone" style={{ '--gw-hero-h': 'calc(min(100vw, 480px) * 472 / 941)' }}>
        <img className="gw-hero" src="/brand/hero.webp" alt={restaurant} width="941" height="472" fetchPriority="high" />
        <img className="gw-leaf tl" src="/brand/leaf-tl.png" alt="" aria-hidden="true" />
        <img className="gw-leaf tr" src="/brand/leaf-tr.png" alt="" aria-hidden="true" />
        <img className="gw-leaf bl" src="/brand/leaf-bl.png" alt="" aria-hidden="true" />
        <img className="gw-leaf br" src="/brand/leaf-br.png" alt="" aria-hidden="true" />

        <header className="gw-welcome">
          <div className="gw-welcome-small">Welcome</div>
          <h1 className="gw-welcome-big" style={{ margin: 0 }}>Guest</h1>
          <Divider />
          <div className="gw-tagline">Enjoy your dining experience with us</div>
          <Divider />
        </header>

        <ul className="gw-links">
          <Row icon={<MenuIcon />} label="View Menu" href="/menu" />
          <Row icon={<StarIcon />} label="Today's Special" href="/special" />
          <Row icon={<GoogleIcon />} label="Google Review"
            href={links.googleReviewUrl || undefined} external onClick={missing('Google Review')} />
          <Row icon={<InstagramIcon />} label="Instagram"
            href={links.instagramUrl || undefined} external onClick={missing('Instagram')} />
          <Row icon={<WifiIcon />} label="Connect to Wi-Fi" onClick={() => setSheet('wifi')} />
          <Row icon={<WhatsAppIcon />} label="WhatsApp" href={wa || undefined} external onClick={missing('WhatsApp')} />
        </ul>

        <footer className="gw-footer">
          <span>Powered by <a href="https://www.noortechnolab.online/" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}><strong>NoorTechnolab</strong></a></span>
        </footer>
      </div>

      {sheet && (
        <div className="gw-sheet-backdrop" onClick={() => setSheet(null)}>
          <div className="gw-sheet" role="dialog" aria-modal="true" aria-labelledby="gw-sheet-title" onClick={e => e.stopPropagation()}>
            {sheet === 'wifi' && !links.wifiName ? (
              <div className="gw-soon">
                <span className="gw-icon"><WifiIcon /></span>
                <h2 id="gw-sheet-title">Free Wi-Fi Coming Soon!</h2>
                <p>We&apos;re getting things set up to bring you high-speed guest Wi-Fi very soon.</p>
                <p className="gw-soon-end">Until then, sit back, relax and enjoy your food.</p>
              </div>
            ) : sheet === 'wifi' ? (
              <>
                <h2 id="gw-sheet-title">Free Wi-Fi</h2>
                <p>Open your phone&apos;s Wi-Fi settings, choose this network and paste the password.</p>
                <div className="gw-field">
                  <small>Network</small>
                  <strong>{links.wifiName}</strong>
                </div>
                {links.wifiPassword ? (
                  <div className="gw-field">
                    <small>Password</small>
                    <div className="gw-field-row">
                      <strong>{links.wifiPassword}</strong>
                      <button type="button" className="gw-btn gold" onClick={copyPassword}>{copied ? 'Copied ✓' : 'Copy'}</button>
                    </div>
                  </div>
                ) : (
                  <p>No password needed.</p>
                )}
              </>
            ) : (
              <>
                <h2 id="gw-sheet-title">{sheet.missing}</h2>
                <p>This is coming soon. Please ask our staff.</p>
              </>
            )}
            <button type="button" className="gw-btn ghost" onClick={() => setSheet(null)}>Close</button>
          </div>
        </div>
      )}
    </main>
  );
}
