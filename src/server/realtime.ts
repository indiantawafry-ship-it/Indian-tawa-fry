import 'server-only';
import { env } from './env';
import type { OrderDoc } from './mappers';

// Supabase Realtime Broadcast topics (private; enforced by RLS on realtime.messages):
//   staff-<restaurantId>     all signed-in staff (admin, manager, waiter, kitchen)
//   public-<restaurantId>    menu / categories (public data, e.g. the view-only QR menu)

export const staffTopic = (restaurantId: string) => `staff-${restaurantId}`;
export const publicTopic = (restaurantId: string) => `public-${restaurantId}`;

type Message = { topic: string; event: string; payload: unknown };

// Publishes through the Realtime REST API with the service-role key. Failures are logged,
// never thrown: the database change already happened and screens also refresh on focus.
export async function broadcast(messages: Message[]) {
  if (!messages.length) return;
  try {
    const res = await fetch(`${env.supabaseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.serviceRoleKey,
        Authorization: `Bearer ${env.serviceRoleKey}`,
      },
      body: JSON.stringify({
        messages: messages.map(m => ({ topic: m.topic, event: m.event, payload: m.payload ?? {}, private: true })),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) console.error(`Realtime broadcast failed (${res.status}): ${await res.text()}`);
  } catch (err) {
    console.error('Realtime broadcast failed:', err);
  }
}

// An order event for the staff screens.
export function orderMessages(event: string, order: OrderDoc): Message[] {
  return [{ topic: staffTopic(order.restaurantId), event, payload: order }];
}

export const staffMessage = (restaurantId: string, event: string, payload?: unknown): Message => ({
  topic: staffTopic(restaurantId), event, payload: payload ?? {},
});

export const publicMessage = (restaurantId: string, event: string, payload?: unknown): Message => ({
  topic: publicTopic(restaurantId), event, payload: payload ?? {},
});
