export const DEFAULT_DAY_START_HOUR: number;
export function cleanDayStartHour(value: unknown): number;
export function businessInstant(date: Date | string | number, dayStartHour?: number): Date;
export function businessDateString(dayStartHour?: number, now?: Date): string;
