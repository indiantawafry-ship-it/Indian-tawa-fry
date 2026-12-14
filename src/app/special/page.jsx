import GuestHero from '@/components/menu/GuestHero';
import { activeRestaurant } from '@/server/auth';
import { db, must } from '@/server/db';
import { menuItemDoc } from '@/server/mappers';
import { groupSpecials } from '@/lib/specials';

export const dynamic = 'force-dynamic'; // always today's dishes and prices

export const metadata = {
  title: "Today's Special – Restaurant",
  description: "Today's special dishes at Restaurant, with prices.",
};

export const viewport = { colorScheme: 'only light', themeColor: '#efe3cc' };

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

// Welcome page → Today's Special: the available dishes of the "Today's Special" menu category.
export default async function SpecialPage() {
  const restaurant = await activeRestaurant();
  const rows = restaurant
    ? must(await db().from('menu_items').select('*').eq('restaurant_id', restaurant.id)
      .eq('available', true).ilike('category', 'today%special%').order('name'))
    : [];
  const dishes = groupSpecials(rows.map(menuItemDoc));

  return (
    <div className="digital-menu-root">
      <div className="digital-menu-container">
        <GuestHero title="Today's Special" line="Specially for you, today" />
        <main className="ts">
          {dishes.length === 0 && <p className="ts-none">No special dish right now. Please see our full menu.</p>}
          {dishes.map(d => (
            <article key={d.name} className="ts-dish">
              <h2 className="ts-name">
                <span className={`dm-veg-mark ${d.isVeg ? 'veg' : 'non-veg'}`} role="img" aria-label={d.isVeg ? 'Vegetarian' : 'Non-vegetarian'}><span className="dm-veg-mark-dot" /></span>
                {d.name}
              </h2>
              {d.description && <p className="ts-about">{d.description}</p>}
              <div className="ts-prices">
                {d.prices.map(p => (
                  <div key={p.size + p.price} className="ts-price">
                    {p.size && <span>{p.size}</span>}
                    <strong>{inr.format(p.price)}</strong>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </main>
        <a className="ts-menu" href="/menu">View Full Menu</a>
      </div>
    </div>
  );
}
