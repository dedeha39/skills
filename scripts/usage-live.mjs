// Real-time local SSE server for Unified Command Center (Project Brain + Claude Code + Antigravity Usage).
// Polls file mtime/size fingerprints every 3s (near-zero idle CPU) and streams updates via SSE:
//   - Full Command Center: http://localhost:3847
//   - Streamgraph Usage View: http://localhost:3847/usage
//   - Compact 1-line Mini Bar: http://localhost:3847/?mini=1
// Usage: node usage-live.mjs [--port 3847] [--repos "path1,path2"]
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGY_ROOT, CLAUDE_ROOT, collectUsage, renderDashboardHtml } from './usage-report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

function loadBoardModule() {
  const candidates = [join(HERE, 'project-brain-board.js'), join(HERE, '..', 'tools', 'project-brain-board.js')];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      return require(p);
    } catch {
      // Fallback gracefully if board module fails to load
    }
  }
  return null;
}
const boardMod = loadBoardModule();

function parseCli(argv) {
  let port = 3847;
  let reposArg = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--port' || a === '-p') && i + 1 < argv.length) {
      const p = Number(argv[++i]);
      if (Number.isInteger(p) && p > 0 && p < 65536) port = p;
    } else if ((a === '--repos' || a === '-r') && i + 1 < argv.length) {
      reposArg = argv[++i];
    }
  }
  return { port, reposArg };
}

function loadWatchedRepos(reposArg) {
  const rawList = [];
  if (reposArg) {
    for (const part of reposArg.split(/[;,]/)) {
      if (part.trim()) rawList.push(resolve(part.trim()));
    }
  } else {
    const cfgPath = join(HERE, 'repos.json');
    if (existsSync(cfgPath)) {
      try {
        const parsed = JSON.parse(readFileSync(cfgPath, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === 'string' && item.trim()) rawList.push(resolve(item.trim()));
          }
        }
      } catch {
        // Ignore malformed repos.json
      }
    }
  }
  const seen = new Set();
  return rawList.filter((p) => {
    const key = p.toLowerCase();
    if (seen.has(key) || !existsSync(p)) return false;
    seen.add(key);
    return true;
  });
}

const { port: PORT, reposArg } = parseCli(process.argv.slice(2));
const watchedRepos = loadWatchedRepos(reposArg);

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

function fingerprintRepos(parts) {
  for (const repoDir of watchedRepos) {
    for (const rootDoc of ['AGENTS.md', 'GLOSSARY.md']) {
      const f = join(repoDir, rootDoc);
      if (existsSync(f)) {
        try {
          const s = statSync(f);
          parts.push(`${f}:${s.size}:${Math.round(s.mtimeMs)}`);
        } catch {
          // Ignore transient stat error
        }
      }
    }
    fingerprintDir(join(repoDir, 'docs'), (n) => n.endsWith('.md'), parts);
  }
}

function currentFingerprint() {
  const parts = [];
  fingerprintDir(CLAUDE_ROOT, (n) => n.endsWith('.jsonl'), parts);
  fingerprintDir(AGY_ROOT, (n, full) => n === 'transcript.jsonl' && /[\\/]\.system_generated[\\/]logs[\\/]/.test(full), parts);
  fingerprintRepos(parts);
  parts.sort();
  return parts.join('|');
}

function toUsagePayload(collected) {
  return {
    summary: collected.summary,
    stats: collected.stats,
    today: collected.payload.today,
    since7: collected.payload.since7,
    unpriced: collected.payload.unpriced || [],
    rows: collected.payload.rows || [],
    whoRows: collected.payload.whoRows || [],
  };
}

function collectBrainSnapshot(usageCollected) {
  const repos = boardMod && watchedRepos.length > 0 ? boardMod.scanRepos(watchedRepos) : [];
  return {
    generatedAt: usageCollected.summary.generatedAt,
    repos,
    usage: toUsagePayload(usageCollected),
  };
}

let latest = await collectUsage();
let latestBrain = collectBrainSnapshot(latest);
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
    latestBrain = collectBrainSnapshot(latest);
    persistSummary(latest.summary);
    const usageMsg = `data: ${JSON.stringify(latest.payload)}\n\n`;
    const brainMsg = `event: brain\ndata: ${JSON.stringify(latestBrain)}\n\n`;
    for (const res of clients) {
      try {
        res.write(usageMsg);
        res.write(brainMsg);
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
  const fullUrl = req.url || '/';
  const [pathname, query = ''] = fullUrl.split('?');
  const isMini = /(?:^|&)mini=1(?:&|$)/.test(query);

  if (pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(latest.payload)}\n\n`);
    res.write(`event: brain\ndata: ${JSON.stringify(latestBrain)}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(
      JSON.stringify({
        ok: true,
        pid: process.pid,
        port: PORT,
        repos: watchedRepos.length,
        updatedAt: latest.summary.generatedAt,
      })
    );
    return;
  }
  if (pathname === '/api/data') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ summary: latest.summary, stats: latest.stats, payload: latest.payload }));
    return;
  }
  if (pathname === '/api/brain') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(latestBrain));
    return;
  }
  if (pathname === '/usage' || isMini || !boardMod) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(renderDashboardHtml(latest.payload, { live: true }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(boardMod.buildHtml(latestBrain, { live: true }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `AI Usage + Command Center LIVE at http://127.0.0.1:${PORT} (usage: /usage, mini: /?mini=1, repos: ${watchedRepos.length})`
  );
});
