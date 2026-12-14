// Business day: the restaurant is open past midnight (till ~6 AM), so a "day" for bill numbers,
// reports and discount days runs from DAY_START_HOUR to DAY_START_HOUR next morning.
// Example with 6: everything from 1 Dec 6:00 AM to 2 Dec 5:59 AM belongs to 1 Dec.
// The date printed on a bill is the real date, not this one.

export const DEFAULT_DAY_START_HOUR = 6;

/** 0–11; anything else falls back to the default. */
export function cleanDayStartHour(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 11 ? n : DEFAULT_DAY_START_HOUR;
}

/** The moment shifted back by the day-start hour: its calendar date IS the business date. */
export function businessInstant(date, dayStartHour = DEFAULT_DAY_START_HOUR) {
  return new Date(new Date(date).getTime() - cleanDayStartHour(dayStartHour) * 3600_000);
}

/** Today's business date as "YYYY-MM-DD" on this device (screens: Reports default date). */
export function businessDateString(dayStartHour = DEFAULT_DAY_START_HOUR, now = new Date()) {
  return businessInstant(now, dayStartHour).toLocaleDateString('en-CA');
}
