// Today's Special page: "Chicken Ajmeri(HALF)" and "Chicken Ajmeri(FULL)" become one dish with two prices.
const title = (s) => s.replace(/(^|\s)[a-z]/g, c => c.toUpperCase());

export function groupSpecials(items) {
  const dishes = new Map();
  for (const item of items) {
    const raw = String(item.name || '').trim();
    const [, base, size] = raw.match(/^(.*?)\s*\(\s*(half|full)\s*\)$/i) || [null, raw, ''];
    const key = base.toLowerCase();
    const dish = dishes.get(key) || { name: title(base), isVeg: item.isVeg !== false, description: '', prices: [] };
    dish.description = dish.description || item.description || '';
    dish.prices.push({ size: size ? title(size.toLowerCase()) : '', price: Number(item.price) || 0 });
    dishes.set(key, dish);
  }
  return [...dishes.values()].map(d => ({ ...d, prices: d.prices.sort((a, b) => a.price - b.price) }));
}
