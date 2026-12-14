export type KotKind = 'new' | 'additional' | 'cancelled' | 'reprint' | 'test';
export type KotLine = { name: string; quantity: number; notes: string; forTable: string };
export type KotPayload = {
  kind: KotKind;
  orderNumber: number | null;
  takeaway: boolean;
  tables: string;
  token: string;
  captain: string;
  by: string;
  guests: number | null;
  time: string;
  notes: string;
  wholeOrder: boolean;
  items: KotLine[];
};
/* eslint-disable @typescript-eslint/no-explicit-any */
export const KOT_KINDS: KotKind[];
export function kotItems(order: any, opts?: { kind?: KotKind; batch?: number; removed?: { name: string; quantity: number; notes?: string }[] }): KotLine[];
export function kotTime(date: Date | string | number, timeZone?: string): string;
export function kotPayload(order: any, opts: { kind: KotKind; items: KotLine[]; joinedTables?: number[]; timeZone?: string; wholeOrder?: boolean; by?: string }): KotPayload;
