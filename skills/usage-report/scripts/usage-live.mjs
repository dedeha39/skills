#!/usr/bin/env node
// Real-time local dashboard server (zero dependencies).
//   /             Overview (usage + Project Brain)   /usage  Telemetry   /brain  Memory explorer
//   /?mini=1      1-line strip (few KB)              /api/data /api/mini /api/brain[?lite=1] /api/health
//   /events       SSE: `delta` (changed rows only), `brain` (docs changed), `mini` (with ?mini=1)
// Log files are read incrementally (only appended bytes), so an idle or busy machine costs little CPU.
// Binds 127.0.0.1 by default and rejects foreign Host headers (DNS-rebinding guard).
// Usage: node usage-live.mjs [--port 3847] [--host 127.0.0.1] [--open] [--repos a,b] [--demo] [--help]
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageCollector, buildSnapshot } from './lib/collector.mjs';
import { HELP, dataDir, isAllowedHost, legacyDir, parseOptions } from './lib/config.mjs';
import { diffPayload } from './lib/delta.mjs';
import { Limits } from './lib/limits.mjs';
import { OllamaCollector } from './lib/ollama.mjs';
import { getPricing, miniSummary, openExternal, renderDashboardHtml, renderMiniHtml, writeSummaryFiles } from './usage-report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const opts = parseOptions(process.argv.slice(2), { scriptDir: HERE });
if (opts.help) {
  console.log(HELP);
  process.exit(0);
}

// project-brain-board.js lives in the sibling project-brain skill; legacy installs keep a flat copy.
function loadBoardModule() {
  const candidates = [
    join(HERE, 'project-brain-board.js'),
    join(HERE, '..', '..', 'project-brain', 'scripts', 'project-brain-board.js'),
    join(legacyDir(), 'project-brain-board.js'),
    join(homedir(), '.claude', 'skills', 'project-brain', 'scripts', 'project-brain-board.js'),
    join(homedir(), '.agents', 'skills', 'project-brain', 'scripts', 'project-brain-board.js'),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      return require(p);
    } catch {
      // try the next candidate
    }
  }
  return null;
}
const boardMod = loadBoardModule();

let demo = null;
let roots = opts.roots;
let watchedRepos = opts.repos;
if (opts.demo) {
  const { createDemoWorkspace } = await import('./lib/demo.mjs');
  demo = createDemoWorkspace();
  roots = demo.roots;
  watchedRepos = demo.repos;
  const bye = () => {
    demo.cleanup();
    process.exit(0);
  };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
  process.on('exit', () => demo.cleanup());
}

const pricing = getPricing();
const collector = new UsageCollector({ roots, pricing });
const stateDir = existsSync(legacyDir()) ? legacyDir() : dataDir();
const ollama = opts.demo ? null : new OllamaCollector({ historyFile: join(stateDir, 'ollama-history.jsonl') });
const limits = opts.demo ? null : new Limits(join(stateDir, 'limits.flag'));
const allRows = () => (ollama ? [...collector.rows(), ...ollama.rows()] : collector.rows());

/** [day, hour, agent, project, tokens, usd, calls] buckets: the hour-by-hour landscape. */
let grid = { v: -1, rows: [] };
function hourGrid() {
  if (grid.v === version) return grid;
  const g = new Map();
  for (const r of allRows()) {
    const k = `${r.day}|${r.hour}|${r.agent}|${r.project}`;
    let a = g.get(k);
    if (!a) g.set(k, (a = [r.day, Number(r.hour), r.agent, r.project, 0, 0, 0]));
    a[4] += r.input + r.output + r.cacheRead + r.cacheWrite;
    a[5] += r.cost;
    a[6]++;
  }
  grid = { v: version, rows: [...g.values()] };
  return grid;
}

const UI = join(HERE, 'ui');
const ASSETS = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2' };

// ------------------------------------------------------------------ state
let ready = false;
let version = 0;
let snapshot = buildSnapshot([], { pricing });
let brain = { repos: [] };
let brainLite = { repos: [] };
let brainVersion = 0;
let brainFp = null;
let activeRepoDirs = watchedRepos;
let activeKey = null;
const clients = new Set(); // { res, mini }
const pageHtml = {};
const miniHtml = renderMiniHtml();

function stripRaw(value) {
  if (Array.isArray(value)) return value.map(stripRaw);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) if (k !== 'raw') out[k] = stripRaw(v);
    return out;
  }
  return value;
}

function fingerprintDir(dir, parts, depth = 0) {
  if (depth > 5) return;
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (existsSync(join(p, '.git'))) continue;
      fingerprintDir(p, parts, depth + 1);
    } else if (/\.md$/i.test(e.name)) {
      try {
        const s = statSync(p);
        parts.push(`${p}:${s.size}:${Math.round(s.mtimeMs)}`);
      } catch {
        // vanished
      }
    }
  }
}

function brainFingerprint() {
  const parts = [activeRepoDirs.join('|')];
  for (const repoDir of activeRepoDirs) {
    try {
      for (const e of readdirSync(repoDir, { withFileTypes: true })) {
        if (e.isFile() && (e.name === '.brain.json' || /\.md$/i.test(e.name))) {
          const s = statSync(join(repoDir, e.name));
          parts.push(`${repoDir}:${e.name}:${s.size}:${Math.round(s.mtimeMs)}`);
        }
      }
    } catch {
      // inaccessible
    }
    for (const sub of ['docs', 'plans', 'notes', 'adr', 'decisions', 'memory']) fingerprintDir(join(repoDir, sub), parts);
  }
  return parts.sort().join('|');
}

function refreshActiveRepos() {
  const key = Object.keys(snapshot.projectDirs).sort().join('|');
  if (key === activeKey) return;
  activeKey = key;
  if (boardMod && typeof boardMod.resolveBrainTargets === 'function') {
    try {
      activeRepoDirs = boardMod.resolveBrainTargets(watchedRepos, snapshot.projectDirs).map((t) => t.dir);
      return;
    } catch {
      // fall through
    }
  }
  activeRepoDirs = watchedRepos;
}

function scanBrain() {
  if (!boardMod) return false;
  const fp = brainFingerprint();
  if (fp === brainFp) return false;
  brainFp = fp;
  try {
    const repos =
      typeof boardMod.discoverBrainRepos === 'function'
        ? boardMod.discoverBrainRepos(watchedRepos, snapshot.projectDirs)
        : boardMod.scanRepos(watchedRepos);
    brain = { repos };
    brainLite = { repos: stripRaw(repos) };
    brainVersion++;
    return true;
  } catch {
    return false;
  }
}

function broadcast(event, data, { mini = false } = {}) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) {
    if (c.mini !== mini) continue;
    try {
      c.res.write(msg);
    } catch {
      clients.delete(c);
    }
  }
}

// ------------------------------------------------------------------ main loop
let lastSummaryWrite = 0;
let lastBrainCheck = 0;
let lastDay = '';

async function tick() {
  const logs = await collector.refresh();
  const local = ollama ? await ollama.refresh() : false;
  const changed = logs || local;
  const day = new Date().toDateString();
  const dayRolled = lastDay !== '' && day !== lastDay;
  lastDay = day;
  if (changed || dayRolled || !ready) {
    const prev = snapshot.payload;
    snapshot = buildSnapshot(allRows(), { projectDirs: collector.projectDirs, pricing });
    const base = version;
    version++;
    if (ready) {
      const p = snapshot.payload;
      broadcast('delta', {
        v: version,
        base,
        generatedAt: p.generatedAt,
        today: p.today,
        since7: p.since7,
        unpriced: p.unpriced,
        unpricedCalls: p.unpricedCalls,
        pricing: p.pricing,
        ...diffPayload(prev, p),
      });
      broadcast('mini', miniSummary(p), { mini: true });
    }
    ready = true;
    refreshActiveRepos();
    if (!opts.demo && Date.now() - lastSummaryWrite > 30000) {
      lastSummaryWrite = Date.now();
      writeSummaryFiles(snapshot.summary);
    }
  }
  if (Date.now() - lastBrainCheck > 5000) {
    lastBrainCheck = Date.now();
    if (scanBrain()) broadcast('brain', { v: brainVersion });
  }
}

async function loop() {
  try {
    await tick();
  } catch (err) {
    console.error('usage-live: refresh failed:', err && err.message);
  }
  setTimeout(loop, opts.intervalMs);
}

setInterval(() => {
  for (const c of clients) {
    try {
      c.res.write(': keepalive\n\n');
    } catch {
      clients.delete(c);
    }
  }
}, 25000);

if (demo) setInterval(() => demo.tick(), 4000);

// ------------------------------------------------------------------ http
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'SAMEORIGIN',
};

function sendJson(res, obj) {
  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(obj));
}

function emptyPayload() {
  const p = snapshot.payload;
  return { generatedAt: p.generatedAt, today: p.today, since7: p.since7, unpriced: [], rows: [], hourlyToday: [], whoRows: [] };
}

const server = createServer((req, res) => {
  if (!isAllowedHost(req.headers.host, { host: opts.host, port: opts.port, allowHosts: opts.allowHosts })) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Forbidden: unexpected Host header (DNS-rebinding protection). Use http://127.0.0.1:${opts.port}/ or pass --allow-host.`);
    return;
  }
  if (req.method === 'POST' && req.url === '/api/limits' && limits) {
    // the custom header forces a CORS preflight, so another site cannot flip the switch
    if (req.headers['x-usage-report'] !== '1') {
      res.writeHead(403);
      res.end();
      return;
    }
    limits.set(!limits.on);
    limits.get().then((d) => sendJson(res, d));
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;
  const mini = url.searchParams.get('mini') === '1';

  if (pathname === '/events') {
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    if (mini) res.write(`event: mini\ndata: ${JSON.stringify(miniSummary(snapshot.payload))}\n\n`);
    const c = { res, mini };
    clients.add(c);
    req.on('close', () => clients.delete(c));
    return;
  }
  if (pathname === '/api/health') {
    return sendJson(res, {
      ok: true,
      ready,
      pid: process.pid,
      port: opts.port,
      demo: !!demo,
      repos: brain.repos.length,
      files: collector.files.size,
      updatedAt: snapshot.summary.generatedAt,
      pricesLastVerified: pricing.lastVerified,
    });
  }
  if (pathname === '/api/data') return sendJson(res, { v: version, summary: snapshot.summary, stats: snapshot.stats, payload: snapshot.payload });
  if (pathname === '/api/grid') return sendJson(res, hourGrid());
  if (pathname === '/api/local') {
    if (!ollama) return sendJson(res, { live: { up: false, models: [] }, models: [], days: {}, calls: 0 });
    ollama.pollLive().then(() => sendJson(res, ollama.summary()));
    return;
  }
  if (pathname === '/api/limits') {
    if (!limits) return sendJson(res, { on: false, providers: [] });
    limits.get().then((d) => sendJson(res, d));
    return;
  }
  const asset = /^\/ui\/((?:vendor\/)?[a-z0-9.-]+\.(js|css|woff2))$/.exec(pathname);
  if (asset && existsSync(join(UI, asset[1]))) {
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': ASSETS[asset[2]], 'Cache-Control': 'no-cache' });
    res.end(readFileSync(join(UI, asset[1])));
    return;
  }
  if (pathname === '/api/mini') return sendJson(res, miniSummary(snapshot.payload));
  if (pathname === '/api/brain') {
    const lite = url.searchParams.get('lite') === '1';
    return sendJson(res, { v: brainVersion, generatedAt: snapshot.summary.generatedAt, repos: (lite ? brainLite : brain).repos });
  }
  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (mini) {
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(miniHtml);
    return;
  }
  if (pathname === '/' || pathname === '/detail') {
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(readFileSync(join(UI, pathname === '/' ? 'index.html' : 'detail.html')));
    return;
  }
  if (pathname !== '/classic' && pathname !== '/usage' && pathname !== '/brain') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const initialView = pathname === '/usage' ? 'telemetry' : pathname === '/brain' ? 'brain' : 'overview';
  if (!pageHtml[initialView]) pageHtml[initialView] = renderDashboardHtml(emptyPayload(), { live: true, initialView });
  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(pageHtml[initialView]);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`usage-live: port ${opts.port} is in use (another instance running?). Try --port ${opts.port + 10}.`);
  else console.error('usage-live:', err.message);
  process.exit(1);
});

server.listen(opts.port, opts.host, () => {
  const shown = opts.host === '0.0.0.0' || opts.host === '::' ? '127.0.0.1' : opts.host.includes(':') ? `[${opts.host}]` : opts.host;
  const url = `http://${shown}:${opts.port}/`;
  console.log(`usage-live${demo ? ' (DEMO data)' : ''} at ${url}  (views: /, /usage, /brain, /?mini=1; repos: ${watchedRepos.length})`);
  if (!['127.0.0.1', 'localhost', '::1'].includes(opts.host)) {
    console.warn(`usage-live: WARNING bound to ${opts.host}; anyone who can reach it can read your usage data and docs.`);
  }
  if (opts.open) openExternal(url);
  void loop();
});
