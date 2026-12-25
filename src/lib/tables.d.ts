export const TABLE_SECTIONS: { value: 'dastarkhan' | 'upper' | 'lower'; label: string }[];
export const DEFAULT_SECTION: 'dastarkhan';
export function isSection(value: unknown): boolean;
export function sectionLabel(section: string | null | undefined): string;
export function sectionOfTable(n: unknown): 'dastarkhan' | 'upper' | 'lower' | null;
export function tableLabel(n: number | string | null | undefined): string;
export function typedGuestName(name: string | null | undefined): string;
export function parseTableNumber(input: unknown): number | null;
export function sectionOfBill(bill: { tableNumber?: number | null; customerName?: string | null }, sections?: Record<number, string>): string | null;
