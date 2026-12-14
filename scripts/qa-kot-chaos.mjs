// QA: kitchen printing under a rush, with the printer and the print program failing mid-rush.
// Saves the restaurant's printer settings / print key / waiting KOTs first and restores them.
//   node scripts/qa-kot-chaos.mjs   (production build of the app running on :3100)
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync, rmSync, readdirSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
config({ path: '.env.local' });
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString('en-IN'), ...a);
const PORT = 9109, BASE = 'http://localhost:3100';

const { data: rest } = await db.from('restaurants').select('id, printer_ip, printer_port, printer_width, kot_copies, print_agent_key_hash, print_agent_seen_at').eq('active', true).single();
const { data: realJobs } = await db.from('kot_jobs').select('id, status, attempts, last_error, printed_at, claimed_at');
const saved = { rest, realJobs };
writeFileSync('e2e/results/kot-chaos-restore.json', JSON.stringify(saved));
log(`saved printer settings and ${realJobs.length} existing KOT job(s)`);

const key = `dkp_${randomBytes(24).toString('base64url')}`;
const procs = {};
const start = (name, args) => { procs[name] = spawn(process.execPath, args, { cwd: 'print-agent', stdio: ['ignore', 'pipe', 'pipe'] }); procs[name].stdout.on('data', () => {}); procs[name].stderr.on('data', d => log(name, 'ERR', String(d).trim())); log(`started ${name}`); };
const stop = (name) => { procs[name]?.kill(); procs[name] = null; log(`STOPPED ${name}`); };

let result = {};
try {
  await db.from('restaurants').update({ printer_ip: '127.0.0.1', printer_port: PORT, printer_width: 80, kot_copies: 1, print_agent_key_hash: createHash('sha256').update(key).digest('hex') }).eq('id', rest.id);
  rmSync('print-agent/fake-prints', { recursive: true, force: true });
  mkdirSync('print-agent/fake-prints', { recursive: true });
  writeFileSync('print-agent/config.json', JSON.stringify({ posUrl: BASE, printKey: key, pollSeconds: 2, mode: 'printer', printerIp: '', printerPort: 9100, beep: false }));
  start('printer', ['fake-printer.mjs', String(PORT)]);
  start('agent', ['agent.mjs']);

  const rush = spawn(process.execPath, ['scripts/qa-peak.mjs', '--base', BASE, '--seatings', '30', '--parcels', '10', '--kot'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let rushOut = '';
  rush.stdout.on('data', d => { rushOut += d; });
  rush.stderr.on('data', d => { rushOut += d; });
  const rushDone = new Promise(r => rush.on('close', r));

  await sleep(15_000); stop('printer');            // printer switched off / paper out
  await sleep(25_000); start('printer', ['fake-printer.mjs', String(PORT)]);
  await sleep(15_000); stop('agent');              // manager PC restarts
  await sleep(20_000); start('agent', ['agent.mjs']);
  await rushDone;
  log('rush finished, letting the queue drain');
  for (let i = 0; i < 60; i++) {
    const { count } = await db.from('kot_jobs').select('*', { count: 'exact', head: true }).neq('status', 'printed');
    if (!count) break;
    await sleep(2000);
  }

  // ── verify: every KOT printed exactly once, in order per order
  const { data: jobs } = await db.from('kot_jobs').select('id, order_id, order_number, kind, status, attempts, created_at, printed_at, payload').order('created_at');
  const qaJobs = jobs.filter(j => /^QA /.test(j.payload?.captain || '') || /^QA /.test(j.payload?.by || ''));
  const slips = readdirSync('print-agent/fake-prints').map(f => readFileSync(`print-agent/fake-prints/${f}`, 'utf8'));
  const printedQa = qaJobs.filter(j => j.status === 'printed');
  // each printed slip shows its order number and kind; match slips to jobs
  const slipKey = (t) => { const no = /Order #(\d+)/.exec(t)?.[1] || '-'; const kind = /ADDITIONAL/.test(t) ? 'additional' : /CANCELLED/.test(t) ? 'cancelled' : /REPRINT/.test(t) ? 'reprint' : /TEST PRINT/.test(t) ? 'test' : 'new'; return `${no}:${kind}`; };
  const slipCount = new Map(); slips.forEach(t => slipCount.set(slipKey(t), (slipCount.get(slipKey(t)) || 0) + 1));
  const jobCount = new Map(); jobs.filter(j => j.status === 'printed').forEach(j => { const k = `${j.order_number ?? '-'}:${j.kind}`; jobCount.set(k, (jobCount.get(k) || 0) + 1); });
  const mismatch = [...new Set([...slipCount.keys(), ...jobCount.keys()])].filter(k => (slipCount.get(k) || 0) !== (jobCount.get(k) || 0)).map(k => `${k} printed ${slipCount.get(k) || 0}x, jobs ${jobCount.get(k) || 0}`);
  // per order: printed in created order
  const outOfOrder = [];
  const byOrder = new Map(); qaJobs.forEach(j => byOrder.set(j.order_id, [...(byOrder.get(j.order_id) || []), j]));
  for (const [, list] of byOrder) for (let i = 1; i < list.length; i++) if (list[i].printed_at && list[i - 1].printed_at && new Date(list[i].printed_at) < new Date(list[i - 1].printed_at)) outOfOrder.push(`order #${list[i].order_number}: ${list[i].kind} printed before ${list[i - 1].kind}`);
  const delays = printedQa.map(j => (new Date(j.printed_at) - new Date(j.created_at)) / 1000).sort((a, b) => a - b);
  result = {
    kotJobs: qaJobs.length, printed: printedQa.length, notPrinted: qaJobs.length - printedQa.length,
    slipsReceivedByPrinter: slips.length, retriedJobs: qaJobs.filter(j => j.attempts > 1).length,
    duplicatesOrMissing: mismatch, outOfOrder,
    secondsFromOrderToPaper: { median: delays[Math.floor(delays.length / 2)], p95: delays[Math.floor(delays.length * 0.95)], max: delays[delays.length - 1] },
    rush: (() => { try { const j = JSON.parse(rushOut.slice(rushOut.indexOf('{'))); return { seconds: j.seconds, requests: j.requests, overall: j.overall, orders: j.orders, serverErrors: j.serverErrors, chaos: j.chaos.map(c => `${c.test} => ${c.result}`), kot: j.kot, issues: j.integrityIssues, problems: j.problemsDuringRun }; } catch { return rushOut.slice(-1500); } })(),
  };
} finally {
  stop('agent'); stop('printer');
  // restore the restaurant's printer settings, key and its own KOT jobs exactly as they were
  const r = saved.rest;
  await db.from('restaurants').update({ printer_ip: r.printer_ip, printer_port: r.printer_port, printer_width: r.printer_width, kot_copies: r.kot_copies, print_agent_key_hash: r.print_agent_key_hash, print_agent_seen_at: r.print_agent_seen_at }).eq('id', r.id);
  for (const j of saved.realJobs) await db.from('kot_jobs').update({ status: j.status, attempts: j.attempts, last_error: j.last_error, printed_at: j.printed_at, claimed_at: j.claimed_at }).eq('id', j.id);
  if (existsSync('print-agent/config.json')) rmSync('print-agent/config.json');
  log('restored printer settings, print key and existing KOT jobs');
}
writeFileSync('e2e/results/kot-chaos.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 1));
process.exit(0);
