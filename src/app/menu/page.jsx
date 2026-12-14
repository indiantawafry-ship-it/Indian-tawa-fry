import DigitalMenu from '@/components/menu/DigitalMenu';
import { activeRestaurant } from '@/server/auth';
import { db, fetchAll, must } from '@/server/db';
import { categoryDoc, menuItemDoc } from '@/server/mappers';

export const metadata = {
  title: "Restaurant - Menu",
  description: "The full Restaurant menu with prices.",
};

// Keep the designed cream look: stops Samsung Internet / Chrome "dark mode for websites"
// from force-darkening this page on phones set to dark mode.
export const viewport = {
  colorScheme: 'only light',
  themeColor: '#efe3cc',
};

// The dishes are already in the page, so guests don't wait for scripts to load first.
export default async function MenuPage() {
  const r = await activeRestaurant();
  if (!r) return <DigitalMenu />;
  const [items, categories] = await Promise.all([
    fetchAll((from, to) => db().from('menu_items').select('id, name, category, price, is_veg, available')
      .eq('restaurant_id', r.id).eq('available', true).order('category').order('name').range(from, to)),
    db().from('categories').select('id, name').eq('restaurant_id', r.id).order('sort_order').order('name').then(must),
  ]);
  return (
    <DigitalMenu
      initialItems={items.map(menuItemDoc).map(({ _id, name, category, price, isVeg }) => ({ _id, name, category, price, isVeg }))}
      initialCategories={categories.map(categoryDoc).map(({ _id, name }) => ({ _id, name }))}
      contact={{ name: r.name || '', phone: r.phone || '', address: r.address || '' }}
    />
  );
}
