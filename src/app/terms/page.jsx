import { activeRestaurant } from '@/server/auth';
import { HOUSE_RULES, HOUSE_THOUGHTS } from '@/lib/house-rules';

export const metadata = {
  title: 'Note & Terms – Restaurant',
  description: 'Please note: house rules, timings and terms of Restaurant.',
};

// Public page: the restaurant's Note from the printed menu, linked from the welcome page
// ("Please Note") and the digital menu.
export default async function TermsPage() {
  const r = await activeRestaurant();
  const name = r?.name || 'Restaurant';

  const h2 = { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 19, color: '#b07a24', margin: '22px 0 8px' };
  const p = { fontSize: 14.5, lineHeight: 1.65, margin: '0 0 8px', color: '#1d1712' };

  return (
    <div className="digital-menu-root">
      <div className="digital-menu-container" style={{ padding: '18px 22px 40px' }}>
        <a href="/menu" style={{ fontSize: 14, fontWeight: 600, color: '#b07a24', textDecoration: 'none' }}>‹ Back to menu</a>
        <h1 className="dm-cafe-name" style={{ textAlign: 'center' }}>Note &amp; Terms</h1>
        <p style={{ ...p, textAlign: 'center', color: '#7a6750', fontSize: 13 }}>{name} · Please read before ordering</p>

        <h2 style={h2}>Please note</h2>
        <ul className="dm-note-list">
          {HOUSE_RULES.map(rule => <li key={rule}>{rule}</li>)}
        </ul>
        <p style={{ ...p, textAlign: 'right', fontStyle: 'italic', color: '#b07a24', fontWeight: 600 }}>— Management</p>

        <div className="dm-note-thoughts">
          {HOUSE_THOUGHTS.map(t => <p key={t}>{t}</p>)}
          <p className="dm-note-thanks">Thanks for visiting <strong>{name}</strong></p>
        </div>

        <p style={{ ...p, textAlign: 'center', marginTop: 22, fontSize: 13 }}>
          <a href="/privacy" style={{ color: '#b07a24', fontWeight: 600 }}>Privacy Policy</a>
        </p>

        <div className="dm-footer" style={{ paddingTop: 18 }}>
          <div className="dm-footer-powered"><span>Powered by <a href="https://www.noortechnolab.online/" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}><strong>NoorTechnolab</strong></a></span></div>
        </div>
      </div>
    </div>
  );
}
