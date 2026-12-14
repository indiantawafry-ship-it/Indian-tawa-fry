#!/usr/bin/env node
// Restaurant KOT print program — runs on the manager PC.
//
// Every few seconds it asks the POS for new KOTs (with its print key) and sends them to the
// kitchen's network thermal printer (port 9100, ESC/POS). A KOT that can't be printed (printer
// off, paper out, cable out) stays in the POS queue and is printed as soon as the printer is
// back — in the same order. Settings: config.json (see config.example.json).
//
//   node agent.mjs            run (normally started hidden by start-hidden.vbs at Windows start)
//   node agent.mjs --once     check once and exit (for testing)

import { readFileSync, appendFileSync, statSync, renameSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { kotEscPos, kotText } from './kot-format.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'agent.log');
const ONCE = process.argv.includes('--once');

// ─── log (agent.log next to this file, kept under ~1 MB) ─────────────────────
function log(...args) {
  const line = `${new Date().toLocaleString('en-IN')}  ${args.join(' ')}`;
  console.log(line);
  try {
    if (existsSync(LOG) && statSync(LOG).size > 1_000_000) renameSync(LOG, join(HERE, 'agent.old.log'));
    appendFileSync(LOG, `${line}\n`);
  } catch { /* logging must never stop printing */ }
}

// ─── settings ────────────────────────────────────────────────────────────────
function loadConfig() {
  const file = join(HERE, 'config.json');
  if (!existsSync(file)) {
    log('ERROR: config.json not found. Copy config.example.json to config.json and fill it in.');
    process.exit(1);
  }
  const cfg = JSON.parse(readFileSync(file, 'utf8'));
  cfg.posUrl = String(cfg.posUrl || '').trim().replace(/\/+$/, '');
  cfg.printKey = String(cfg.printKey || '').trim();
  cfg.pollSeconds = Math.min(30, Math.max(1, Number(cfg.pollSeconds) || 2));
  cfg.mode = cfg.mode === 'file' ? 'file' : 'printer';
  if (!/^https?:\/\//.test(cfg.posUrl)) { log('ERROR: posUrl in config.json must start with https://'); process.exit(1); }
  if (!cfg.printKey.startsWith('dkp_')) { log('ERROR: printKey in config.json is missing (POS -> Settings -> Kitchen -> Set up the kitchen printer -> Create print key).'); process.exit(1); }
  return cfg;
}

// ─── printer ─────────────────────────────────────────────────────────────────
function sendToPrinter(ip, port, data) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: ip, port });
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(err); else resolve();
    };
    socket.setTimeout(8000, () => finish(new Error(`Printer ${ip}:${port} did not answer (off, cable out, or wrong IP?)`)));
    socket.on('error', (err) => finish(new Error(`Printer ${ip}:${port} not reachable: ${err.code || err.message}`)));
    socket.on('connect', () => {
      socket.write(data, (err) => {
        if (err) return finish(err);
        socket.end();
      });
    });
    socket.on('close', () => finish());
  });
}

async function printJob(job, printer, cfg) {
  const width = printer.width || 80;
  if (cfg.mode === 'file') {
    // Test mode: save the KOT as a text file instead of printing
    const dir = join(HERE, 'fake-prints');
    mkdirSync(dir, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${job.kind}-${job.payload?.orderNumber ?? 'test'}.txt`;
    writeFileSync(join(dir, name), `${kotText(job.payload, { width })}\n`);
    return;
  }
  // The printer saved in POS Settings, unless config.json names its own (printerIp + printerPort)
  const ip = cfg.printerIp || printer.ip;
  const port = Number((cfg.printerIp && cfg.printerPort) || printer.port || 9100);
  if (!ip) throw new Error('No printer IP (POS -> Settings -> Kitchen -> Set up the kitchen printer)');
  await sendToPrinter(ip, port, kotEscPos(job.payload, { width, copies: printer.copies || 1, beep: Boolean(cfg.beep) }));
}

// ─── talking to the POS ──────────────────────────────────────────────────────
async function api(cfg, path, init = {}) {
  const res = await fetch(`${cfg.posUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cfg.printKey}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.message || `POS answered ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

const report = (cfg, id, result, error) =>
  api(cfg, `/api/print-agent/jobs/${id}`, { method: 'POST', body: JSON.stringify({ result, error }) })
    .catch(err => log('Could not report KOT', id, result, '-', err.message));

let lastProblem = '';
function problem(msg) {
  if (msg !== lastProblem) log('PROBLEM:', msg);
  lastProblem = msg;
}

/** One round: fetch waiting KOTs and print them in order. Returns ms to wait before the next round. */
async function round(cfg) {
  let res;
  try {
    res = await api(cfg, '/api/print-agent/jobs?limit=5');
  } catch (err) {
    problem(err.status === 401 ? err.message : `Can't reach the POS (${cfg.posUrl}): ${err.message}`);
    return err.status === 401 ? 30_000 : 10_000;
  }
  if (lastProblem) { log('OK again: connected to the POS'); lastProblem = ''; }
  if (res.message && !res.jobs?.length) { problem(res.message); return 10_000; }

  const jobs = res.jobs || [];
  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    try {
      await printJob(job, res.printer, cfg);
      await report(cfg, job.id, 'printed');
      log(`Printed ${job.kind.toUpperCase()} KOT`, job.payload?.orderNumber ? `#${job.payload.orderNumber}` : '', job.payload?.tables ? `T${job.payload.tables}` : job.payload?.token || '');
    } catch (err) {
      problem(err.message);
      await report(cfg, job.id, 'failed', err.message);
      // Keep the order: the rest wait for the next round
      for (const rest of jobs.slice(i + 1)) await report(cfg, rest.id, 'release');
      return 5_000;
    }
  }
  return jobs.length ? 300 : cfg.pollSeconds * 1000;
}

async function main() {
  const cfg = loadConfig();
  log(`Restaurant KOT print program started. POS: ${cfg.posUrl}  Mode: ${cfg.mode}${cfg.printerIp ? `  Printer: ${cfg.printerIp}` : ''}`);
  if (ONCE) { await round(cfg); return; }
  for (;;) {
    let wait;
    try {
      wait = await round(cfg);
    } catch (err) {
      log('Unexpected error:', err?.stack || err);
      wait = 5_000;
    }
    await new Promise(r => setTimeout(r, wait));
  }
}

process.on('uncaughtException', (err) => log('Uncaught error:', err?.stack || err));
process.on('unhandledRejection', (err) => log('Unhandled error:', err?.stack || err));
main();
