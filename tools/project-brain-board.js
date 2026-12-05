#!/usr/bin/env node
/**
 * Project Brain Board + Unified Flagship Dashboard Bridge
 * Scans Project Brain repositories (`docs/journal/`, `docs/decisions/`, `docs/bugs/`,
 * `docs/plan/`, `GLOSSARY.md`), auto-discovers Brain docs inside local Claude Code &
 * Antigravity projects, and renders via the flagship `usage-report.mjs` renderer when present.
 *
 * Usage:
 *   node project-brain-board.js [repoPath1] [repoPath2 ...] [--out <output.html>] [--no-usage]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

function parseArgs(argv) {
  const repos = [];
  let out = 'project-brain-board.html';
  let noUsage = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') {
      if (i + 1 < argv.length) out = argv[++i];
    } else if (a === '--no-usage') {
      noUsage = true;
    } else if (!a.startsWith('-')) {
      repos.push(path.resolve(a));
    }
  }
  if (repos.length === 0) repos.push(process.cwd());
  return { repos, out: path.resolve(out), noUsage };
}

function readSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function listMd(dir, excludeSet = new Set()) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md') && !excludeSet.has(e.name))
    .map((e) => e.name)
    .sort();
}

function extractHeading(md, fallback) {
  const m = md.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : fallback;
}

function countEvidence(md) {
  const seen = (md.match(/\bseen\b/gi) || []).length;
  const tested = (md.match(/\btested\b/gi) || []).length;
  const read = (md.match(/\bread\b/gi) || []).length;
  return { seen, tested, read };
}

function hasBrainDocs(repoDir) {
  if (!repoDir || !fs.existsSync(repoDir)) return false;
  return (
    fs.existsSync(path.join(repoDir, 'docs', 'journal')) ||
    fs.existsSync(path.join(repoDir, 'docs', 'decisions')) ||
    fs.existsSync(path.join(repoDir, 'docs', 'bugs')) ||
    fs.existsSync(path.join(repoDir, 'docs', 'plan', 'STATUS.md'))
  );
}

function parseJournals(repoDir) {
  const dir = path.join(repoDir, 'docs', 'journal');
  const files = listMd(dir, new Set(['0000-00-00-template.md'])).reverse();
  return files.map((name) => {
    const raw = readSafe(path.join(dir, name));
    const date = name.replace(/\.md$/, '');
    const sections = raw.split(/\r?\n##\s+/).slice(1).map((s) => s.split(/\r?\n/)[0].trim());
    return {
      id: date,
      date,
      file: `docs/journal/${name}`,
      title: extractHeading(raw, date),
      sections,
      evidence: countEvidence(raw),
      raw,
    };
  });
}

function parseDecisions(repoDir) {
  const dir = path.join(repoDir, 'docs', 'decisions');
  const files = listMd(dir, new Set(['0000-template.md'])).reverse();
  return files.map((name) => {
    const raw = readSafe(path.join(dir, name));
    const numMatch = name.match(/^(\d{4})/);
    const statusMatch = raw.match(/\*\*Status:\*\*\s*(.+)/i);
    const dateMatch = raw.match(/\*\*Date:\*\*\s*(.+)/i);
    const status = statusMatch ? statusMatch[1].trim() : 'Accepted';
    return {
      id: name.replace(/\.md$/, ''),
      number: numMatch ? numMatch[1] : '----',
      file: `docs/decisions/${name}`,
      title: extractHeading(raw, name),
      status,
      superseded: /superseded/i.test(status),
      date: dateMatch ? dateMatch[1].trim() : '',
      raw,
    };
  });
}

function parseBugs(repoDir) {
  const dir = path.join(repoDir, 'docs', 'bugs');
  const files = listMd(dir, new Set(['0000-template.md'])).reverse();
  return files.map((name) => {
    const raw = readSafe(path.join(dir, name));
    const numMatch = name.match(/^(\d{4})/);
    const guardMatch = raw.match(/\*\*Guarded by:\*\*\s*(.+)/i);
    const fixedMatch = raw.match(/\*\*Fixed:\*\*\s*(.+)/i);
    return {
      id: name.replace(/\.md$/, ''),
      number: numMatch ? numMatch[1] : '----',
      file: `docs/bugs/${name}`,
      title: extractHeading(raw, name),
      guardedBy: guardMatch ? guardMatch[1].trim() : '',
      fixed: fixedMatch ? fixedMatch[1].trim() : '',
      raw,
    };
  });
}

function parseStatus(repoDir) {
  const raw = readSafe(path.join(repoDir, 'docs', 'plan', 'STATUS.md'));
  if (!raw) return { exists: false, phase: '', baseline: '', assumptions: [], raw: '' };
  const phaseM = raw.match(/\*\*(?:Phase|Last completed milestone|Immediate next step):\*\*\s*(.+)/i);
  const baseM = raw.match(/\*\*Baseline:\*\*\s*(.+)/i);

  let assumptionsText = '';
  const headingAssump = raw.match(/(?:^|\r?\n)##+\s+Assumptions to verify\s*\r?\n([\s\S]*?)(?:\r?\n##+\s|\r?\n<!--|$)/i);
  if (headingAssump) {
    assumptionsText = headingAssump[1];
  } else {
    const inlineAssump = raw.match(/\*\*Assumptions to verify:\*\*\s*([\s\S]*?)(?:\r?\n-\s+\*\*|\r?\n##|\r?\n<!--|$)/i);
    if (inlineAssump) assumptionsText = inlineAssump[1];
  }

  const assumptions = assumptionsText
    ? assumptionsText
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-*]\s*/, '').trim())
        .filter((l) => l && !/^<.*>$/.test(l) && !/^none$/i.test(l))
    : [];

  return {
    exists: true,
    phase: phaseM ? phaseM[1].trim() : '',
    baseline: baseM ? baseM[1].trim() : '',
    assumptions,
    raw,
  };
}

function parseTableOrListCounts(md) {
  if (!md) return { open: 0, done: 0 };
  let open = 0;
  let done = 0;
  for (const line of md.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    if (/^\|\s*(?:B|A|R|P|D)\d+\s*\|/i.test(t) && !/<item>|<question>|<e\.g\./i.test(t)) {
      if (/~~/.test(t) || /\|\s*done\s*\|/i.test(t)) done++;
      else open++;
    } else if (/^-\s+\[( |x)\]/i.test(t)) {
      if (/^-\s+\[x\]/i.test(t)) done++;
      else open++;
    } else if (/^-\s+\*\*P\d+\s*[—-]/i.test(t)) {
      open++;
    }
  }
  return { open, done };
}

function parsePlanDocs(repoDir) {
  const planDir = path.join(repoDir, 'docs', 'plan');
  const names = ['BACKLOG.md', 'owner-actions.md', 'owner-requests.md', 'owner-preferences.md'];
  const docs = {};
  let openTotal = 0;
  let doneTotal = 0;
  for (const name of names) {
    const raw = readSafe(path.join(planDir, name));
    const counts = parseTableOrListCounts(raw);
    openTotal += counts.open;
    doneTotal += counts.done;
    docs[name] = { exists: Boolean(raw), counts, raw, file: `docs/plan/${name}` };
  }
  return { docs, openTotal, doneTotal };
}

function parseGlossary(repoDir) {
  const raw = readSafe(path.join(repoDir, 'GLOSSARY.md'));
  if (!raw) return { exists: false, terms: 0, raw: '' };
  const terms = raw
    .split(/\r?\n/)
    .filter((l) => /^\|\s*[^-|<\s]/.test(l) && !/^\|\s*Term\s*\|/i.test(l)).length;
  return { exists: true, terms, raw };
}

function readGitMeta(repoDir) {
  if (!fs.existsSync(path.join(repoDir, '.git'))) return { isGit: false, commits: 0, lastCommit: '' };
  try {
    const log = execFileSync('git', ['-C', repoDir, 'log', '-n', '30', '--format=%cs|%s'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!log) return { isGit: true, commits: 0, lastCommit: '' };
    const lines = log.split(/\r?\n/);
    return { isGit: true, commits: lines.length, lastCommit: lines[0].split('|')[0] };
  } catch {
    return { isGit: true, commits: 0, lastCommit: '' };
  }
}

function scanRepo(repoDir) {
  const name = path.basename(repoDir.replace(/[\\/]+$/, '')) || 'project';
  const journals = parseJournals(repoDir);
  const decisions = parseDecisions(repoDir);
  const bugs = parseBugs(repoDir);
  const status = parseStatus(repoDir);
  const plan = parsePlanDocs(repoDir);
  const glossary = parseGlossary(repoDir);
  const git = readGitMeta(repoDir);
  return { name, journals, decisions, bugs, status, plan, glossary, git };
}

function scanRepos(repoDirs) {
  return (repoDirs || []).map(scanRepo);
}

function resolveBrainTargets(explicitDirs, projectDirs) {
  const entries = [];
  const byPath = new Map();

  for (const dir of explicitDirs || []) {
    if (!dir) continue;
    const abs = path.resolve(dir);
    if (!fs.existsSync(abs)) continue;
    const norm = abs.toLowerCase();
    if (!byPath.has(norm)) {
      const rec = { dir: abs, usageKey: '' };
      byPath.set(norm, rec);
      entries.push(rec);
    }
  }

  if (projectDirs && typeof projectDirs === 'object') {
    for (const [usageKey, dir] of Object.entries(projectDirs)) {
      if (!dir) continue;
      const abs = path.resolve(dir);
      if (!fs.existsSync(abs)) continue;
      const norm = abs.toLowerCase();
      if (byPath.has(norm)) {
        const existing = byPath.get(norm);
        if (!existing.usageKey) existing.usageKey = usageKey;
      } else if (hasBrainDocs(abs)) {
        const rec = { dir: abs, usageKey };
        byPath.set(norm, rec);
        entries.push(rec);
      }
    }
  }

  return entries;
}

function discoverBrainRepos(explicitDirs, projectDirs) {
  return resolveBrainTargets(explicitDirs, projectDirs).map(({ dir, usageKey }) => {
    const repo = scanRepo(dir);
    if (usageKey) repo.usageKey = usageKey;
    return repo;
  });
}

async function loadUsageModule() {
  const candidates = [
    path.join(__dirname, 'usage-report.mjs'),
    path.join(__dirname, '..', 'scripts', 'usage-report.mjs'),
    path.join(os.homedir(), 'claude-usage', 'usage-report.mjs'),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const mod = await import(pathToFileURL(candidate).href);
      if (typeof mod.collectUsage === 'function' && typeof mod.renderDashboardHtml === 'function') {
        return mod;
      }
    } catch {
      // Fallback to next candidate
    }
  }
  return null;
}

function buildFallbackHtml(repos) {
  const safeJson = JSON.stringify({ generatedAt: new Date().toISOString(), repos }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Project Brain Snapshot</title><style>body{background:#060606;color:#f3f2ee;font:14px/1.5 Inter,sans-serif;padding:28px;max-width:960px;margin:0 auto}.card{background:#0e0e0e;border:1px solid #1f1f1d;border-radius:14px;padding:16px;margin-bottom:12px}</style></head><body><h1>Project Brain Snapshot</h1><p>Install skills/usage-report.mjs next to project-brain-board.js for the full unified dashboard.</p><div id="out"></div><script id="d" type="application/json">${safeJson}</script><script>(function(){var d=JSON.parse(document.getElementById('d').textContent),box=document.getElementById('out');d.repos.forEach(function(r){var el=document.createElement('div');el.className='card';el.innerHTML='<strong>'+r.name+'</strong><div>Journals: '+r.journals.length+' · ADRs: '+r.decisions.length+' · Bugs: '+r.bugs.length+'</div>';box.appendChild(el);});})();</script></body></html>`;
}

if (require.main === module) {
  (async () => {
    const { repos, out, noUsage } = parseArgs(process.argv.slice(2));
    const usageMod = await loadUsageModule();
    let html = '';
    let finalRepos = [];
    let usageIncluded = false;

    if (usageMod && !noUsage) {
      try {
        const usageRes = await usageMod.collectUsage();
        finalRepos = discoverBrainRepos(repos, usageRes.projectDirs);
        html = usageMod.renderDashboardHtml(usageRes.payload, {
          live: false,
          brain: { repos: finalRepos },
          initialView: 'overview',
        });
        usageIncluded = true;
      } catch {
        finalRepos = scanRepos(repos);
      }
    } else {
      finalRepos = scanRepos(repos);
    }

    if (!html) {
      if (usageMod) {
        const today = new Date().toLocaleDateString('sv-SE');
        const since7 = new Date(Date.now() - 6 * 864e5).toLocaleDateString('sv-SE');
        html = usageMod.renderDashboardHtml(
          { generatedAt: new Date().toISOString(), today, since7, unpriced: [], rows: [], whoRows: [] },
          { live: false, brain: { repos: finalRepos }, initialView: 'brain' }
        );
      } else {
        html = buildFallbackHtml(finalRepos);
      }
    }

    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, html, 'utf8');
    console.log(
      `project-brain-board: scanned ${finalRepos.length} repo(s) -> ${out} (usage=${usageIncluded ? 'included' : 'disabled'})`
    );
  })();
}

module.exports = { scanRepo, scanRepos, hasBrainDocs, resolveBrainTargets, discoverBrainRepos, parseArgs };
