// Database rows → the JSON shapes the original Express API returned (Mongoose documents),
// so every screen keeps reading `_id`, `orderNumber`, `items[]`, `createdAt`… unchanged.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { paymentOf } from '@/lib/payments';
import { cleanDayStartHour, DEFAULT_DAY_START_HOUR } from '@/lib/business-day';

type Row = Record<string, any>;

const num = (v: unknown) => (v === null || v === undefined ? v : Number(v)) as number;
const byPosition = (a: Row, b: Row) => (a.position ?? 0) - (b.position ?? 0);

export function restaurantInfo(r: Row) {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    phone: r.phone,
    email: r.email,
    address: r.address,
    gstNumber: r.gst_number,
    gstRate: r.gst_rate === null || r.gst_rate === undefined ? 5 : Number(r.gst_rate),
    fssaiNumber: r.fssai_number,
    receiptFooter: r.receipt_footer,
    // Business day start hour (e.g. 6 = 6 AM): "today" on screens follow it
    dayStartHour: cleanDayStartHour(process.env.RESTAURANT_DAY_START_HOUR ?? DEFAULT_DAY_START_HOUR),
    ...guestLinks(r),
  };
}

// Links on the guest page the table QR opens (Settings → Guest Page). Only full https links
// are used, so a half-typed value never becomes a broken button.
export function guestLinks(r: Row) {
  const url = (v: unknown) => (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v) ? v : '');
  return {
    wifiName: r.wifi_name || '',
    wifiPassword: r.wifi_password || '',
    instagramUrl: url(r.instagram_url),
    whatsappNumber: /^\d{10,15}$/.test(r.whatsapp_number || '') ? r.whatsapp_number : '',
    googleReviewUrl: url(r.google_review_url),
  };
}

export function staffUser(s: Row) {
  return { id: s.id, name: s.name, email: s.email, role: s.role, defaultSection: s.default_section ?? null };
}

export function staffDoc(s: Row) {
  return {
    _id: s.id,
    restaurantId: s.restaurant_id,
    name: s.name,
    email: s.email,
    role: s.role,
    defaultSection: s.default_section ?? null,
    active: s.active,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
  };
}

export function tableDoc(t: Row) {
  return {
    _id: t.id,
    restaurantId: t.restaurant_id,
    tableNumber: t.table_number,
    capacity: t.capacity,
    status: t.status,
    currentOrderId: t.current_order_id,
    customerCount: t.customer_count,
    billRequested: t.bill_requested,
    billRequestedAt: t.bill_requested_at,
    mergedInto: t.merged_into ?? null,
    section: t.section ?? 'dastarkhan',
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  };
}

export function categoryDoc(c: Row) {
  return {
    _id: c.id,
    restaurantId: c.restaurant_id,
    name: c.name,
    icon: c.icon,
    isActive: c.is_active,
    sortOrder: c.sort_order,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  };
}

export function menuItemDoc(m: Row) {
  return {
    _id: m.id,
    restaurantId: m.restaurant_id,
    name: m.name,
    // Item code for quick search on the order / parcel screens ('' = none)
    code: m.code || '',
    category: m.category,
    price: num(m.price),
    description: m.description,
    available: m.available,
    isVeg: m.is_veg,
    image: m.image,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
  };
}

export function orderItemDoc(i: Row) {
  return {
    _id: i.id,
    menuItemId: i.menu_item_id,
    name: i.name,
    price: num(i.price),
    quantity: i.quantity,
    notes: i.notes,
    served: i.served,
    addedAt: i.added_at,
    servedAt: i.served_at,
    // Kitchen display: this dish was ticked Ready by the kitchen
    ready: Boolean(i.ready),
    readyAt: i.ready_at ?? null,
    // Kitchen display: the kitchen started cooking this dish (null until the SQL for it is run)
    started: i.started ?? null,
    batchNumber: i.batch_number,
    // Merged tables: the table this dish is for (null = the order's own table)
    tableNumber: i.table_number ?? null,
  };
}

// `o.order_items` must be selected alongside the order.
export function orderDoc(o: Row) {
  const items = [...(o.order_items || [])].sort(byPosition).map(orderItemDoc);
  return {
    _id: o.id,
    restaurantId: o.restaurant_id,
    orderNumber: o.order_number,
    orderType: o.order_type,
    tableId: o.table_id,
    tableNumber: o.table_number,
    // Shift Table: tables this order was moved from (shown on the kitchen screen)
    shiftedFrom: (o.shifted_from || []).map(Number),
    customerName: o.customer_name,
    customerPhone: o.customer_phone,
    customerId: o.customer_id,
    customerCode: o.customer_code,
    appliedReward: o.applied_reward_id
      ? { rewardId: o.applied_reward_id, title: o.applied_reward_title, rewardType: o.applied_reward_type, discountAmount: num(o.applied_reward_discount) }
      : null,
    takeawayToken: o.takeaway_token,
    waiterId: o.waiter_id,
    waiterName: o.waiter_name,
    items,
    status: o.status,
    totalAmount: num(o.total_amount),
    customerCount: o.customer_count,
    notes: o.notes,
    batchCount: o.batch_count,
    lastUpdatedByWaiter: o.last_updated_by_waiter,
    billRequested: o.bill_requested,
    billRequestedAt: o.bill_requested_at,
    paymentPreference: o.payment_preference,
    requestedRewardId: o.requested_reward_id,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
  };
}

export function billDoc(b: Row) {
  return {
    _id: b.id,
    restaurantId: b.restaurant_id,
    billNumber: b.bill_number,
    // Day-wise number printed on the receipt (null on bills made before it existed)
    dailyBillNumber: b.daily_bill_number ?? null,
    // Bill made with no internet on the manager PC: the number printed on it ("OFF-3")
    offlineRef: b.offline_ref ?? null,
    orderId: b.order_id,
    orderNumber: b.order_number,
    orderType: b.order_type,
    tableNumber: b.table_number,
    customerName: b.customer_name,
    customerPhone: b.customer_phone,
    customerId: b.customer_id,
    takeawayToken: b.takeaway_token,
    items: [...(b.bill_items || [])].sort(byPosition).map((i: Row) => ({
      _id: i.id,
      name: i.name,
      quantity: i.quantity,
      price: num(i.price),
      total: num(i.total),
    })),
    subtotal: num(b.subtotal),
    discountAmount: num(b.discount_amount),
    discountType: b.discount_type || '',
    discountValue: num(b.discount_value ?? 0),
    discountReason: b.discount_reason || '',
    // Tables merged into the billed table ("Table No: 1.2 + 11.1")
    joinedTables: (b.joined_tables || []).map(Number),
    // Only present when a reward was applied (the old schema's default sub-object made every
    // receipt print an empty "Reward: FREE" line).
    appliedReward: b.applied_reward_id
      ? { rewardId: b.applied_reward_id, title: b.applied_reward_title, rewardType: b.applied_reward_type, discountAmount: num(b.applied_reward_discount) }
      : undefined,
    gstRate: num(b.gst_rate),
    gstAmount: num(b.gst_amount),
    totalAmount: num(b.total_amount),
    // 'both' = part cash, part UPI, with the ₹ of each
    ...paymentOf(b.total_amount, b.payment_mode, b.split_upi),
    paymentStatus: b.payment_status,
    customerCount: b.customer_count,
    billedBy: b.billed_by,
    billedByName: b.billed_by_name,
    stampAwarded: b.stamp_awarded,
    createdAt: b.created_at,
    updatedAt: b.updated_at,
    // Bill History → Edit & Print: who changed the dishes after billing, and the first total
    editedAt: b.edited_at ?? null,
    editedByName: b.edited_by_name || '',
    editCount: Number(b.edit_count) || 0,
    originalTotal: b.original_total === null || b.original_total === undefined ? null : Number(b.original_total),
  };
}

export type OrderDoc = ReturnType<typeof orderDoc>;
export type BillDoc = ReturnType<typeof billDoc>;
