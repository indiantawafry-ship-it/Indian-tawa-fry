import { lookupStaff } from '@/server/auth';
import { json, route } from '@/server/http';
import { publicTopic, staffTopic } from '@/server/realtime';

// Which Realtime topics this browser should join: only signed-in staff (no public menu).
export const GET = route(async () => {
  const staff = await lookupStaff();
  if (staff.ok) {
    return json({ topics: [staffTopic(staff.ctx.restaurantId), publicTopic(staff.ctx.restaurantId)] });
  }
  return json({ topics: [] });
});
