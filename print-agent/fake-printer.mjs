#!/usr/bin/env node
// A pretend network printer for testing without the real one.
// It listens on port 9100 like a thermal printer, turns the ESC/POS bytes back into text,
// shows them here and saves them in fake-prints/.
//
//   node fake-printer.mjs            (then set the printer IP in POS to this PC, e.g. 127.0.0.1)
//   node fake-printer.mjs 9101       (another port)

import net from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2]) || 9100;
const dir = join(HERE, 'fake-prints');
mkdirSync(dir, { recursive: true });

// Strip the printer commands this program sends (ESC/GS + their arguments); keep the text.
export function escPosToText(buf) {
  const out = [];
  let cuts = 0;
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b === 0x1b) {                       // ESC
      const cmd = buf[i + 1];
      if (cmd === 0x40) i += 1;             // init
      else if (cmd === 0x42) i += 3;        // buzzer n t
      else i += 2;                          // ESC a n / ESC E n / ESC d n
      continue;
    }
    if (b === 0x1d) {                       // GS
      const cmd = buf[i + 1];
      if (cmd === 0x56) { i += 3; cuts++; out.push('\n- - - - - - - - - - - - (cut) - - - - - - - - - - - -\n'); }
      else i += 2;                          // GS ! n
      continue;
    }
    out.push(String.fromCharCode(b));
  }
  return { text: out.join(''), cuts };
}

const server = net.createServer((socket) => {
  const chunks = [];
  socket.on('data', (c) => chunks.push(c));
  socket.on('end', () => {
    const { text, cuts } = escPosToText(Buffer.concat(chunks));
    const file = join(dir, `printer-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`);
    writeFileSync(file, text);
    console.log(`\n===== received ${cuts} slip(s) from ${socket.remoteAddress} =====\n${text}`);
  });
  socket.on('error', () => {});
});

server.listen(port, () => console.log(`Fake printer listening on port ${port}. Saving to ${dir}`));
