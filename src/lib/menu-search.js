// Dish search on the captain's order screen and the parcel (takeaway) screen:
// type part of the dish name ("seekh") OR its item code ("035", ".01").
// A code matches from its start, so "03" finds 030–039 and "035" finds exactly 035.
// A number that IS a dish's code ("266") shows that dish with the 5 dishes before and after it.

export function matchesDishSearch(item, search) {
  const q = String(search || '').trim().toLowerCase();
  if (!q) return true;
  if (String(item?.name || '').toLowerCase().includes(q)) return true;
  const code = String(item?.code || '').toLowerCase();
  return Boolean(code) && code.startsWith(q.replace(/^#/, ''));
}

// Same list, with dishes whose code is exactly the search first (typing "035" puts 035 on top).
export function sortByCodeMatch(items, search) {
  const q = String(search || '').trim().toLowerCase().replace(/^#/, '');
  if (!q) return items;
  const exact = (i) => (String(i?.code || '').toLowerCase() === q ? 0 : 1);
  return [...items].sort((a, b) => exact(a) - exact(b));
}

const cleanQuery = (search) => String(search || '').trim().toLowerCase().replace(/^#/, '');

/** The dish whose code is exactly what was typed (shown highlighted). */
export function isExactCode(item, search) {
  const q = cleanQuery(search);
  return Boolean(q) && String(item?.code || '').toLowerCase() === q;
}

/**
 * The search list. Typing a number that is a dish's code ("266") gives the dishes around it in
 * code order: 5 before, that dish (or dishes, when two share the code), 5 after. Anything else:
 * the dishes whose name or code matches, with an exact code first.
 */
export function searchDishes(items, search, around = 5) {
  const q = cleanQuery(search);
  if (/^\d+$/.test(q)) {
    const numbered = items
      .filter(i => /^\d+$/.test(String(i?.code || '')))
      .sort((a, b) => Number(a.code) - Number(b.code) || String(a.name).localeCompare(String(b.name)));
    const first = numbered.findIndex(i => isExactCode(i, q));
    if (first >= 0) {
      let last = first;
      while (last + 1 < numbered.length && isExactCode(numbered[last + 1], q)) last += 1;
      return numbered.slice(Math.max(0, first - around), last + 1 + around);
    }
  }
  return sortByCodeMatch(items.filter(i => matchesDishSearch(i, search)), search);
}

/** After a code search, scroll the highlighted dish into the middle of the list. */
export function showCodeHit() {
  requestAnimationFrame(() => document.querySelector('[data-code-hit]')?.scrollIntoView({ block: 'center' }));
}
