// Real-time local SSE server for the unified Workspace Brain + AI Usage dashboard.
// Polls file mtime/size fingerprints every 3s (near-zero idle CPU) and streams updates via SSE:
//   - Unified Overview (Telemetry + Project Brain): http://localhost:3847
//   - Focused Telemetry view: http://localhost:3847/usage
//   - Focused Project Brain explorer: http://localhost:3847/brain
//   - Compact 1-line Mini Bar: http://localhost:3847/?mini=1
// Usage: node usage-live.mjs [--port 3847] [--repos "path1,path2"]
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGY_ROOT, CLAUDE_ROOT, CODEX_ROOT, collectUsage, renderDashboardHtml } from './usage-report.mjs';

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
        const rawJson = readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(rawJson);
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

function fingerprintDir(dir, matchName, parts = [], skipGitChildren = false) {
  if (!existsSync(dir)) return parts;
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return parts;
  }
  for (const name of entries) {
    if (name === '.git' || name === 'node_modules') continue;
    const p = join(dir, name);
    let s;
    try {
      s = statSync(p);
    } catch {
      continue;
    }
    if (s.isDirectory()) {
      if (skipGitChildren && existsSync(join(p, '.git'))) continue;
      fingerprintDir(p, matchName, parts, skipGitChildren);
    } else if (matchName(name, p)) {
      parts.push(`${p}:${s.size}:${Math.round(s.mtimeMs)}`);
    }
  }
  return parts;
}

function getActiveRepoDirs(projectDirs) {
  if (boardMod && typeof boardMod.resolveBrainTargets === 'function') {
    return boardMod.resolveBrainTargets(watchedRepos, projectDirs).map((t) => t.dir);
  }
  return watchedRepos;
}

function usageFingerprint() {
  const parts = [];
  fingerprintDir(CLAUDE_ROOT, (n) => n.endsWith('.jsonl'), parts);
  fingerprintDir(AGY_ROOT, (n, full) => n === 'transcript.jsonl' && /[\\/]\.system_generated[\\/]logs[\\/]/.test(full), parts);
  fingerprintDir(CODEX_ROOT, (n) => n.endsWith('.jsonl'), parts);
  parts.sort();
  return parts.join('|');
}

function brainFingerprint(projectDirs = {}) {
  const parts = [];
  for (const repoDir of getActiveRepoDirs(projectDirs)) {
    try {
      for (const entry of readdirSync(repoDir, { withFileTypes: true })) {
        if (!entry.isFile() || entry.isSymbolicLink()) continue;
        if (entry.name === '.brain.json' || /\.md$/i.test(entry.name)) {
          const f = join(repoDir, entry.name);
          const s = statSync(f);
          parts.push(`${f}:${s.size}:${Math.round(s.mtimeMs)}`);
        }
      }
    } catch {
      // Ignore inaccessible repo root
    }
    for (const sub of ['docs', 'plans', 'bench', 'notes', 'adr', 'decisions', 'memory']) {
      fingerprintDir(join(repoDir, sub), (n) => /\.md$/i.test(n), parts, true);
    }
  }
  parts.sort();
  return parts.join('|');
}

function collectBrainRepos(projectDirs) {
  if (!boardMod) return [];
  if (typeof boardMod.discoverBrainRepos === 'function') {
    return boardMod.discoverBrainRepos(watchedRepos, projectDirs);
  }
  return boardMod.scanRepos(watchedRepos);
}

const emptySummary = {
  generatedAt: new Date().toISOString(),
  total: 0,
  last7: 0,
  today: 0,
  last7Agents: 0,
  antigravity: { total: 0, last7: 0, today: 0, calls: 0 },
  codex: { total: 0, last7: 0, today: 0, calls: 0 },
  combined: { total: 0, last7: 0, today: 0, calls: 0 },
};
const emptyToday = new Date().toLocaleDateString('sv-SE');
const emptySince7 = new Date(Date.now() - 6 * 864e5).toLocaleDateString('sv-SE');
let ready = false;
let latest = {
  summary: emptySummary,
  projectDirs: {},
  stats: { daysCount: 0, ccCalls: 0, ccUsd: 0, agyCalls: 0, agyUsd: 0, codexCalls: 0, codexUsd: 0, totalCalls: 0, totalUsd: 0 },
  payload: { generatedAt: emptySummary.generatedAt, today: emptyToday, since7: emptySince7, unpriced: [], rows: [], hourlyToday: [], whoRows: [] },
};
let latestBrain = { repos: collectBrainRepos({}) };
let lastUsageFp = '';
let lastBrainFp = '';
const clients = new Set();

function persistSummary(summary) {
  try {
    mkdirSync(HERE, { recursive: true });
    writeFileSync(join(HERE, 'usage-summary.json'), JSON.stringify(summary), 'utf8');
  } catch {
    // Non-fatal if scripts folder is read-only.
  }
}

let refreshing = false;
async function refreshUsage({ force = false } = {}) {
  if (refreshing) return;
  const uFp = usageFingerprint();
  const bFp = brainFingerprint(latest.projectDirs);
  const usageChanged = force || uFp !== lastUsageFp;
  const brainChanged = !usageChanged && bFp !== lastBrainFp;
  if (!usageChanged && !brainChanged) return;
  refreshing = true;
  try {
    if (usageChanged) {
      latest = await collectUsage();
      latestBrain = { repos: collectBrainRepos(latest.projectDirs) };
      lastUsageFp = usageFingerprint();
      lastBrainFp = brainFingerprint(latest.projectDirs);
      ready = true;
      persistSummary(latest.summary);
      const usageMsg = `data: ${JSON.stringify(latest.payload)}\n\n`;
      const brainMsg = `event: brain\ndata: ${JSON.stringify({ usage: latest.payload, brain: latestBrain })}\n\n`;
      for (const res of clients) {
        try {
          res.write(usageMsg);
          res.write(brainMsg);
        } catch {
          clients.delete(res);
        }
      }
    } else if (brainChanged) {
      latestBrain = { repos: collectBrainRepos(latest.projectDirs) };
      lastBrainFp = brainFingerprint(latest.projectDirs);
      const brainMsg = `event: brain\ndata: ${JSON.stringify({ brain: latestBrain })}\n\n`;
      for (const res of clients) {
        try {
          res.write(brainMsg);
        } catch {
          clients.delete(res);
        }
      }
    }
  } finally {
    refreshing = false;
  }
}

setInterval(() => void refreshUsage(), 1500);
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
  const [pathname] = fullUrl.split('?');

  if (pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(latest.payload)}\n\n`);
    res.write(`event: brain\ndata: ${JSON.stringify({ usage: latest.payload, brain: latestBrain })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(
      JSON.stringify({
        ok: true,
        ready,
        pid: process.pid,
        port: PORT,
        repos: latestBrain.repos.length,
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
    res.end(JSON.stringify({ generatedAt: latest.summary.generatedAt, repos: latestBrain.repos, usage: latest.payload }));
    return;
  }

  const initialView = pathname === '/usage' ? 'telemetry' : pathname === '/brain' ? 'brain' : 'overview';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(renderDashboardHtml(latest.payload, { live: true, brain: latestBrain, initialView }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `Workspace Brain + AI Usage LIVE at http://127.0.0.1:${PORT} (views: /, /usage, /brain, /?mini=1, watched: ${watchedRepos.length})`
  );
  void refreshUsage({ force: true });
});
