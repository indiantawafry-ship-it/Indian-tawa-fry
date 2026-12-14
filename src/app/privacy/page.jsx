import { activeRestaurant } from '@/server/auth';

export const metadata = {
  title: 'Privacy Policy – Restaurant',
  description: 'How Restaurant handles your information.',
};

// Public privacy policy, linked from the menu footer. Contact details come from Settings.
export default async function PrivacyPage() {
  const r = await activeRestaurant();
  const name = r?.name || 'Restaurant';
  const phone = r?.phone || '';
  // A placeholder address from setup (e.g. owner@example.com) is not shown to guests
  const email = r?.email && !/@example\./i.test(r.email) ? r.email : '';
  const address = r?.address || '';

  const h2 = { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 19, color: '#b07a24', margin: '22px 0 6px' };
  const p = { fontSize: 14.5, lineHeight: 1.65, margin: '0 0 8px', color: '#1d1712' };

  return (
    <div className="digital-menu-root">
      <div className="digital-menu-container" style={{ padding: '18px 22px 40px' }}>
        <a href="/menu" style={{ fontSize: 14, fontWeight: 600, color: '#b07a24', textDecoration: 'none' }}>‹ Back to menu</a>
        <h1 className="dm-cafe-name" style={{ textAlign: 'center' }}>Privacy Policy</h1>
        <p style={{ ...p, textAlign: 'center', color: '#7a6750', fontSize: 13 }}>{name} · Last updated 24 November 2026</p>

        <h2 style={h2}>Viewing our menu</h2>
        <p style={p}>
          You can view our menu and guest page without signing up or giving us any personal details.
          We do not use advertising or tracking cookies on these pages.
        </p>

        <h2 style={h2}>Information we collect</h2>
        <p style={p}>
          When you order, our staff record your table number and what you ordered so we can prepare and bill it.
          For a takeaway order, our staff may note your name and phone number so we can
          call you when your order is ready.
        </p>

        <h2 style={h2}>How we use it</h2>
        <p style={p}>
          We use this information only to serve you, prepare your bill and keep our own accounts and GST records.
          We do not sell or share it with anyone for marketing.
        </p>

        <h2 style={h2}>Links to other apps</h2>
        <p style={p}>
          Our Instagram, WhatsApp and Google review buttons open those services. When you use them,
          their own privacy policies apply.
        </p>

        <h2 style={h2}>Keeping your information safe</h2>
        <p style={p}>
          Order and billing records are stored securely and can only be seen by our signed-in staff.
          Bills are kept for as long as the law requires for tax purposes.
        </p>

        <h2 style={h2}>Contact us</h2>
        <p style={p}>
          For any question about your information, or to ask us to remove your name or phone number, please contact us
          {phone ? <> on <a href={`tel:${phone}`} style={{ color: '#b07a24', fontWeight: 600 }}>{phone}</a></> : ''}
          {email ? <> or at <a href={`mailto:${email}`} style={{ color: '#b07a24', fontWeight: 600 }}>{email}</a></> : ''}
          {address ? <>, or visit us at {address}</> : ''}.
        </p>

        <p style={{ ...p, textAlign: 'center', marginTop: 22, fontSize: 13 }}>
          <a href="/terms" style={{ color: '#b07a24', fontWeight: 600 }}>Note &amp; Terms</a>
        </p>

        <div className="dm-footer" style={{ paddingTop: 18 }}>
          <div className="dm-footer-powered"><span>Powered by <a href="https://www.noortechnolab.online/" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}><strong>NoorTechnolab</strong></a></span></div>
        </div>
      </div>
    </div>
  );
}
