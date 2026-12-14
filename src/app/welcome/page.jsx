import GuestWelcome from '@/components/menu/GuestWelcome';
import { activeRestaurant } from '@/server/auth';
import { guestLinks } from '@/server/mappers';

export const metadata = {
  title: 'Restaurant – Welcome',
  description: 'Menu, Wi-Fi, Instagram, WhatsApp and Google reviews for Restaurant.',
};

// Keep the designed cream look: stops Samsung Internet / Chrome "dark mode for websites"
// from force-darkening this page on phones set to dark mode.
export const viewport = {
  colorScheme: 'only light',
  themeColor: '#efe3cc',
};

// The page the table QR code opens (public, no login).
export default async function WelcomePage() {
  const restaurant = await activeRestaurant();
  return <GuestWelcome name={restaurant?.name} links={restaurant ? guestLinks(restaurant) : guestLinks({})} />;
}
