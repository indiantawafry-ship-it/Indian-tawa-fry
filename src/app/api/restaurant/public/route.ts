import { activeRestaurant } from '@/server/auth';
import { ApiError, json, route } from '@/server/http';
import { guestLinks } from '@/server/mappers';

// Public info for the guest pages the table QR opens: name, GST rate and the guest links
export const GET = route(async () => {
  const r = await activeRestaurant();
  if (!r) throw new ApiError(404, 'Restaurant not found');
  return json({ name: r.name, gstRate: r.gst_rate === null ? 5 : Number(r.gst_rate), ...guestLinks(r) });
});
