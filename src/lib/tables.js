// Table numbers and AC / Non-AC sections, shared by the server and every screen.
//
// The database keeps whole numbers; the restaurant names tables "block.table":
//   101 -> "1.1", 1102 -> "11.2". Numbers below 100 show as they are ("7").

export const TABLE_SECTIONS = [
  { value: 'dastarkhan', label: 'Dastarkhan' },
  { value: 'upper', label: 'Upper' },
  { value: 'lower', label: 'Lower' },
];

export const DEFAULT_SECTION = 'dastarkhan';

export const isSection = (value) => TABLE_SECTIONS.some(s => s.value === value);

export const sectionLabel = (section) =>
  TABLE_SECTIONS.find(s => s.value === section)?.label || 'Dastarkhan';

export function tableLabel(n) {
  const num = Number(n);
  if (!Number.isInteger(num) || num <= 0) return n == null ? '' : String(n);
  return num >= 100 ? `${Math.floor(num / 100)}.${num % 100}` : String(num);
}

// "1.1" -> 101, "11.2" -> 1102, "7" -> 7. Anything else (or a plain number of 100+,
// which would clash with a "block.table" number) -> null.
export function parseTableNumber(input) {
  const s = String(input ?? '').trim();
  let m = /^(\d{1,2})\.(\d{1,2})$/.exec(s);
  if (m) {
    const block = Number(m[1]);
    const table = Number(m[2]);
    return block >= 1 && table >= 1 ? block * 100 + table : null;
  }
  m = /^\d{1,2}$/.exec(s);
  if (m && Number(s) >= 1) return Number(s);
  return null;
}
