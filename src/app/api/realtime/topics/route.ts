import { activeRestaurant, lookupStaff } from '@/server/auth';
import { json, route } from '@/server/http';
import { publicTopic, staffTopic } from '@/server/realtime';

// Which Realtime topics this browser should join: staff get the staff topic, everyone
// (including guests reading the menu from the table QR) gets the public menu topic.
export const GET = route(async () => {
  const staff = await lookupStaff();
  if (staff.ok) {
    return json({ topics: [staffTopic(staff.ctx.restaurantId), publicTopic(staff.ctx.restaurantId)] });
  }
  // Anonymous: public events only (menu changes)
  const restaurant = await activeRestaurant();
  return json({ topics: restaurant ? [publicTopic(restaurant.id)] : [] });
});
