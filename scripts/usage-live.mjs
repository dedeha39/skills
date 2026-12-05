// Real-time local SSE server for Claude Code + Antigravity usage tracking (zero dependencies).
// Polls file mtime/size fingerprints every 3s (near-zero idle CPU) and streams updates to http://localhost:3847
// (or http://localhost:3847/?mini=1 for a compact single-line live strip).
// Usage: node usage-live.mjs [--port 3847]
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGY_ROOT, CLAUDE_ROOT, collectUsage, renderDashboardHtml } from './usage-report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

function parsePort(argv) {
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--port' || argv[i] === '-p') && i + 1 < argv.length) {
      const p = Number(argv[i + 1]);
      if (Number.isInteger(p) && p > 0 && p < 65536) return p;
    }
  }
  return 3847;
}
const PORT = parsePort(process.argv.slice(2));

function fingerprintDir(dir, matchName, parts = []) {
  if (!existsSync(dir)) return parts;
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return parts;
  }
  for (const name of entries) {
    const p = join(dir, name);
    let s;
    try {
      s = statSync(p);
    } catch {
      continue;
    }
    if (s.isDirectory()) {
      fingerprintDir(p, matchName, parts);
    } else if (matchName(name, p)) {
      parts.push(`${p}:${s.size}:${Math.round(s.mtimeMs)}`);
    }
  }
  return parts;
}

function currentFingerprint() {
  const parts = [];
  fingerprintDir(CLAUDE_ROOT, (n) => n.endsWith('.jsonl'), parts);
  fingerprintDir(AGY_ROOT, (n, full) => n === 'transcript.jsonl' && /[\\/]\.system_generated[\\/]logs[\\/]/.test(full), parts);
  parts.sort();
  return parts.join('|');
}

let latest = await collectUsage();
let lastFingerprint = currentFingerprint();
const clients = new Set();

function persistSummary(summary) {
  try {
    mkdirSync(HERE, { recursive: true });
    writeFileSync(join(HERE, 'usage-summary.json'), JSON.stringify(summary), 'utf8');
  } catch {
    // Non-fatal if scripts folder is read-only.
  }
}
persistSummary(latest.summary);

let refreshing = false;
async function checkForUpdates() {
  if (refreshing) return;
  const fp = currentFingerprint();
  if (fp === lastFingerprint) return;
  refreshing = true;
  try {
    lastFingerprint = fp;
    latest = await collectUsage();
    persistSummary(latest.summary);
    const msg = `data: ${JSON.stringify(latest.payload)}\n\n`;
    for (const res of clients) {
      try {
        res.write(msg);
      } catch {
        clients.delete(res);
      }
    }
  } finally {
    refreshing = false;
  }
}

setInterval(() => void checkForUpdates(), 3000);
setInterval(() => {
  for (const res of clients) {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clients.delete(res);
    }
  }
}, 25000);

const server = createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(latest.payload)}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url === '/api/data') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ summary: latest.summary, stats: latest.stats, payload: latest.payload }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(renderDashboardHtml(latest.payload, { live: true }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`AI Usage LIVE server listening at http://127.0.0.1:${PORT} (mini bar: http://127.0.0.1:${PORT}/?mini=1)`);
});
