import { describe, expect, test } from 'vitest';
import { kotItems, kotPayload, kotTime } from '@/lib/kot';
import { kotLines, kotText, kotEscPos, wrap, ascii, columns } from '../print-agent/kot-format.mjs';

const order = {
  orderNumber: 1008,
  orderType: 'dine_in',
  tableNumber: 102,
  customerCount: 5,
  waiterName: 'Ravi',
  notes: 'Serve soups first',
  batchCount: 2,
  items: [
    { name: 'Chicken Biryani', quantity: 1, notes: '', batchNumber: 1, tableNumber: null },
    { name: 'Chicken Biryani', quantity: 1, notes: '', batchNumber: 1, tableNumber: null },
    { name: 'Butter Naan', quantity: 2, notes: '', batchNumber: 1, tableNumber: 701 },
    { name: 'Dal Fry', quantity: 1, notes: 'less spicy', batchNumber: 2, tableNumber: 701 },
    { name: 'Jeera Rice', quantity: 1, notes: '', batchNumber: 2, tableNumber: null },
  ],
};

describe('what goes on a KOT', () => {
  test('new order: every dish, same dish grouped, merged-table dishes marked', () => {
    expect(kotItems(order, { kind: 'new' })).toEqual([
      { name: 'Chicken Biryani', quantity: 2, notes: '', forTable: '' },
      { name: 'Butter Naan', quantity: 2, notes: '', forTable: '7.1' },
      { name: 'Dal Fry', quantity: 1, notes: 'less spicy', forTable: '7.1' },
      { name: 'Jeera Rice', quantity: 1, notes: '', forTable: '' },
    ]);
  });

  test('additional KOT: only the dishes the captain just added (that batch)', () => {
    expect(kotItems(order, { kind: 'additional', batch: 2 }).map(i => i.name)).toEqual(['Dal Fry', 'Jeera Rice']);
  });

  test('cancelled KOT: only the cancelled dishes', () => {
    expect(kotItems(order, { kind: 'cancelled', removed: [{ name: 'Butter Naan', quantity: 1 }] }))
      .toEqual([{ name: 'Butter Naan', quantity: 1, notes: '', forTable: '' }]);
  });

  test('payload: merged tables and parcel token', () => {
    const p = kotPayload(order, { kind: 'new', items: [], joinedTables: [701] });
    expect(p.tables).toBe('1.2 + 7.1');
    expect(p.captain).toBe('Ravi');
    expect(p.guests).toBe(5);
    const parcel = kotPayload({ ...order, orderType: 'takeaway', tableNumber: null, takeawayToken: 'TK-12' }, { kind: 'new', items: [] });
    expect(parcel.takeaway).toBe(true);
    expect(parcel.token).toBe('TK-12');
    expect(parcel.tables).toBe('');
  });

  test('time in India', () => {
    expect(kotTime('2026-11-21T10:19:00Z', 'Asia/Kolkata')).toBe('21-11-2026 03:49 PM');
  });
});

describe('KOT layout (print program)', () => {
  const payload = kotPayload(order, { kind: 'new', items: kotItems(order, { kind: 'new' }), joinedTables: [701], timeZone: 'Asia/Kolkata' });

  test('80 mm: 48 characters a line, nothing wider', () => {
    expect(columns(80)).toBe(48);
    const lines = kotLines(payload, { width: 80 });
    lines.forEach((l: { text: string; size: string }) => {
      expect(l.text.length).toBeLessThanOrEqual(l.size === 'big' ? 24 : 48);
    });
    const text = kotText(payload, { width: 80 });
    expect(text).toContain('2 x CHICKEN BIRYANI');
    expect(text).toContain('>> for T7.1');
    expect(text).toContain('* less spicy');
    expect(text).toContain('Items: 6');
  });

  test('58 mm: the cancelled title still fits', () => {
    const lines = kotLines({ ...payload, kind: 'cancelled' }, { width: 58 });
    expect(lines[0].text.length).toBeLessThanOrEqual(16);
  });

  test('printer-safe text and wrapping', () => {
    expect(ascii('Soup – Veg ₹174')).toBe('Soup - Veg Rs174');
    expect(wrap('Chicken Mongolian Hot Pot Soup', 12).every((l: string) => l.length <= 12)).toBe(true);
  });

  test('ESC/POS bytes: starts with init, ends with a paper cut, copies repeat', () => {
    const one = kotEscPos(payload, { width: 80, copies: 1 });
    expect([...one.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...one.subarray(one.length - 4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    const two = kotEscPos(payload, { width: 80, copies: 2 });
    expect(two.length).toBe(one.length * 2);
  });
});
