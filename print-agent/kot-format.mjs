// KOT layout for 80 mm / 58 mm thermal printers, and the ESC/POS bytes to print it.
// No packages needed. Used by agent.mjs (printing) and fake-printer.mjs / tests (as text).

const TITLES = {
  new: '*** KOT ***',
  additional: '** ADDITIONAL KOT **',
  cancelled: '*** CANCELLED ***',
  reprint: '** KOT (REPRINT) **',
  test: '** TEST PRINT **',
};

// Characters per line in the printer's normal font (Font A)
export const columns = (width) => (Number(width) === 58 ? 32 : 48);

// Thermal printers print plain ASCII reliably: turn "–", "₹", "é" ... into safe text.
export function ascii(text) {
  return String(text ?? '')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₹/g, 'Rs')
    .replace(/×/g, 'x')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E\n]/g, '?');
}

// Word-wrap to `width` characters (long words are cut).
export function wrap(text, width) {
  const out = [];
  for (const para of ascii(text).split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (word.length > width) {
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

const both = (left, right, width) => {
  const l = ascii(left); const r = ascii(right);
  const gap = width - l.length - r.length;
  return gap >= 1 ? l + ' '.repeat(gap) + r : `${l} ${r}`.slice(0, width);
};

/**
 * The KOT as a list of lines: { text, align: 'left'|'center', size: 'normal'|'tall'|'big', bold }.
 * 'tall' = double height (same width), 'big' = double height and width (half the characters).
 */
export function kotLines(payload, { width = 80 } = {}) {
  const cols = columns(width);
  const p = payload || {};
  const lines = [];
  const add = (text, o = {}) => lines.push({ text: ascii(text), align: o.align || 'left', size: o.size || 'normal', bold: Boolean(o.bold) });
  const rule = (ch = '-') => add(ch.repeat(cols));

  // Big letters fit half a line; drop the stars when the title is too wide (58 mm paper)
  let title = TITLES[p.kind] || TITLES.new;
  if (title.length > Math.floor(cols / 2)) title = title.replace(/\*/g, '').trim();
  add(title, { align: 'center', size: 'big', bold: true });
  if (p.kind === 'cancelled') add(p.wholeOrder ? 'WHOLE ORDER - STOP PREPARING' : 'STOP PREPARING THESE DISHES', { align: 'center', bold: true });
  add('');
  const place = p.kind === 'test' ? 'KITCHEN PRINTER' : p.takeaway ? `PARCEL ${p.token || ''}`.trim() : `TABLE ${p.tables || '-'}`;
  for (const l of wrap(place, Math.floor(cols / 2))) add(l, { align: 'center', size: 'big', bold: true });
  add('');
  add(both(p.orderNumber ? `Order #${p.orderNumber}` : '', p.time || '', cols));
  const who = p.kind === 'cancelled' || p.kind === 'reprint' || p.kind === 'test' ? (p.by || p.captain) : p.captain;
  const whoLabel = p.kind === 'cancelled' ? 'Cancelled by' : p.kind === 'reprint' ? 'Reprint by' : p.kind === 'test' ? 'By' : 'Captain';
  add(both(who ? `${whoLabel}: ${who}` : '', p.guests ? `Guests: ${p.guests}` : '', cols));
  rule('=');

  let total = 0;
  for (const item of p.items || []) {
    const qty = Number(item.quantity) || 0;
    total += qty;
    const prefix = `${qty} x `;
    const nameLines = wrap(String(item.name || '').toUpperCase(), cols - prefix.length);
    nameLines.forEach((l, i) => add((i === 0 ? prefix : ' '.repeat(prefix.length)) + l, { size: 'tall', bold: true }));
    if (item.forTable) add(`${' '.repeat(prefix.length)}>> for T${item.forTable}`, { bold: true });
    if (item.notes) wrap(`* ${item.notes}`, cols - prefix.length).forEach(l => add(' '.repeat(prefix.length) + l));
  }
  rule('-');
  if (p.notes) wrap(`Note: ${p.notes}`, cols).forEach(l => add(l, { bold: true }));
  if (p.kind !== 'test') add(`Items: ${total}`, { bold: true });
  return lines;
}

/** Plain-text preview of a KOT (fake printer, logs, tests). */
export function kotText(payload, opts) {
  const cols = columns(opts?.width);
  return kotLines(payload, opts).map(l => {
    const shown = l.size === 'big' ? l.text.split('').join(' ').slice(0, cols) : l.text;
    if (l.align !== 'center') return shown;
    const pad = Math.max(0, Math.floor((cols - shown.length) / 2));
    return ' '.repeat(pad) + shown;
  }).join('\n');
}

// ─── ESC/POS ──────────────────────────────────────────────────────────────────
const ESC = 0x1b; const GS = 0x1d;
const SIZE = { normal: 0x00, tall: 0x01, big: 0x11 };

/** The bytes to send to the printer (port 9100). */
export function kotEscPos(payload, { width = 80, copies = 1, beep = false, feedLines = 4 } = {}) {
  const lines = kotLines(payload, { width });
  const parts = [];
  const bytes = (...b) => parts.push(Buffer.from(b));
  const text = (t) => parts.push(Buffer.from(`${t}\n`, 'ascii'));

  for (let c = 0; c < Math.max(1, copies); c++) {
    bytes(ESC, 0x40);                 // initialise
    for (const l of lines) {
      bytes(ESC, 0x61, l.align === 'center' ? 1 : 0);  // align
      bytes(ESC, 0x45, l.bold ? 1 : 0);                // bold
      bytes(GS, 0x21, SIZE[l.size] ?? 0);              // size
      text(l.text);
    }
    bytes(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x61, 0);
    bytes(ESC, 0x64, feedLines);      // feed
    bytes(GS, 0x56, 0x42, 0x00);      // feed & partial cut
  }
  if (beep) bytes(ESC, 0x42, 3, 2);   // buzzer (most kitchen printers; ignored by others)
  return Buffer.concat(parts);
}
