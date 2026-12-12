#!/usr/bin/env node
/**
 * Project Brain Board + Universal Memory Discovery Engine
 * Discovers repository memory across 3 tiers:
 *   Tier 1 (mode='brain'): Structured Project Brain (`docs/journal/`, `docs/decisions/`, `docs/bugs/`, `docs/plan/STATUS.md`)
 *   Tier 2 (mode='docs') : Zero-config universal scan (`AGENTS.md`, `CLAUDE.md`, `*STATUS*`, `*DURUM*`, `*PLAN*`, `*HANDOFF*`, `adr/`, `bench/`, `notes/`, `memory/`, `docs/`)
 *   Tier 3 (.brain.json) : Optional per-repo custom path mapping
 *
 * Usage:
 *   node project-brain-board.js [repoPath1] [repoPath2 ...] [--out <output.html>] [--no-usage]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'vendor',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
  'out',
  'target',
  '.turbo',
  '.cache',
  '.agents',
  '.claude',
]);

const MAX_SCAN_DEPTH = 4;
const MAX_SCAN_FILES = 80;
const MAX_FILE_BYTES = 160 * 1024;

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

function readSafe(file, maxBytes = MAX_FILE_BYTES) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return '';
    if (st.size <= maxBytes) return fs.readFileSync(file, 'utf8');
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(maxBytes);
    const n = fs.readSync(fd, buf, 0, maxBytes, 0);
    fs.closeSync(fd);
    return buf.toString('utf8', 0, n) + '\n\n*(truncated — exceeds 160 KB preview limit)*';
  } catch {
    return '';
  }
}

function readBrainConfig(repoDir) {
  const cfgFile = path.join(repoDir, '.brain.json');
  if (!fs.existsSync(cfgFile)) return null;
  try {
    const raw = fs.readFileSync(cfgFile, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function listMd(dir, excludeSet = new Set()) {
  if (!fs.existsSync(dir)) return [];
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.isSymbolicLink() && e.name.endsWith('.md') && !excludeSet.has(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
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

function hasSuperpowersDocs(repoDir) {
  if (!repoDir || !fs.existsSync(repoDir)) return false;
  return (
    fs.existsSync(path.join(repoDir, 'docs', 'superpowers', 'plans')) ||
    fs.existsSync(path.join(repoDir, 'docs', 'superpowers', 'specs')) ||
    fs.existsSync(path.join(repoDir, 'docs', 'plans'))
  );
}

function classifyUniversalRel(rel) {
  const norm = rel.replace(/\\/g, '/');
  const base = path.posix.basename(norm);
  const lowBase = base.toLowerCase();
  if (/template/i.test(lowBase) && !/readme/i.test(lowBase)) return null;
  if (/(?:^|\/)(?:docs\/)?(?:superpowers\/)?plans?\//i.test(norm) || /^(?:.*(?:status|durum|plan|handoff|roadmap|todo|backlog|progress).*)\.md$/i.test(base)) {
    return 'plan';
  }
  if (
    /(?:^|\/)(?:docs\/)?superpowers\/specs?\//i.test(norm) ||
    /(?:^|\/)(?:adr|adrs|decisions|decide)\//i.test(norm) ||
    /^(?:adr|decision)[-_].*\.md$/i.test(base)
  ) {
    return 'decision';
  }
  if (/^(?:changelog|journal).*\.md$/i.test(base) || /(?:^|\/)(?:journal|daily|memory|logs)\//i.test(norm)) {
    return 'journal';
  }
  if (/(?:^|\/)(?:bugs|postmortems|incidents)\//i.test(norm)) {
    return 'bug';
  }
  if (
    /^(?:agents|claude|gemini|readme|architecture|glossary)\.md$/i.test(base) ||
    /(?:^|\/)(?:docs|research|spec|specs|notes|bench|architecture|memory)\//i.test(norm)
  ) {
    return 'doc';
  }
  return null;
}

function walkUniversalFiles(repoDir, cfg) {
  const found = [];
  const seenFiles = new Set();

  function addCandidate(absPath, forcedCat) {
    if (found.length >= MAX_SCAN_FILES) return;
    const rel = path.relative(repoDir, absPath).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..')) return;
    const normKey = rel.toLowerCase();
    if (seenFiles.has(normKey)) return;
    const cat = forcedCat || classifyUniversalRel(rel);
    if (!cat) return;
    seenFiles.add(normKey);
    found.push({ absPath, rel, category: cat });
  }

  function walk(dir, depth, forcedCat) {
    if (depth > MAX_SCAN_DEPTH || found.length >= MAX_SCAN_FILES) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (found.length >= MAX_SCAN_FILES) break;
      if (e.isSymbolicLink()) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (
          fs.existsSync(path.join(full, '.git')) ||
          hasBrainDocs(full) ||
          hasSuperpowersDocs(full) ||
          fs.existsSync(path.join(full, '.brain.json'))
        ) {
          continue;
        }
        walk(full, depth + 1, forcedCat);
      } else if (e.isFile() && /\.md$/i.test(e.name)) {
        addCandidate(full, forcedCat);
      }
    }
  }

  if (cfg) {
    const mapFields = [
      ['journals', 'journal'],
      ['decisions', 'decision'],
      ['bugs', 'bug'],
      ['plan', 'plan'],
      ['docs', 'doc'],
    ];
    for (const [field, cat] of mapFields) {
      const val = cfg[field];
      const list = Array.isArray(val) ? val : typeof val === 'string' ? [val] : [];
      for (const item of list) {
        const target = path.resolve(repoDir, String(item));
        if (!target.toLowerCase().startsWith(path.resolve(repoDir).toLowerCase())) continue;
        if (!fs.existsSync(target)) continue;
        try {
          const st = fs.statSync(target);
          if (st.isFile()) addCandidate(target, cat);
          else if (st.isDirectory()) walk(target, 0, cat);
        } catch {
          // Ignore inaccessible custom path
        }
      }
    }
  }

  walk(repoDir, 0, null);
  return found;
}

function hasAnyMemoryDocs(repoDir) {
  if (!repoDir || !fs.existsSync(repoDir)) return false;
  if (hasBrainDocs(repoDir) || hasSuperpowersDocs(repoDir)) return true;
  const cfg = readBrainConfig(repoDir);
  if (cfg) return true;
  const candidates = walkUniversalFiles(repoDir, null);
  return candidates.some((c) => {
    const base = path.posix.basename(c.rel).toLowerCase();
    if (c.category === 'doc' && base === 'readme.md' && !c.rel.includes('/')) return false;
    return true;
  });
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
  return { docs, openTotal, doneTotal, extra: [] };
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
  const cfg = readBrainConfig(repoDir);
  const mode = hasBrainDocs(repoDir) || Boolean(cfg) ? 'brain' : hasSuperpowersDocs(repoDir) ? 'superpowers' : 'docs';
  const journals = parseJournals(repoDir);
  const decisions = parseDecisions(repoDir);
  const bugs = parseBugs(repoDir);
  const status = parseStatus(repoDir);
  const plan = parsePlanDocs(repoDir);
  const glossary = parseGlossary(repoDir);
  const git = readGitMeta(repoDir);

  const already = new Set();
  journals.forEach((x) => already.add(x.file.toLowerCase()));
  decisions.forEach((x) => already.add(x.file.toLowerCase()));
  bugs.forEach((x) => already.add(x.file.toLowerCase()));
  if (status.exists) already.add('docs/plan/status.md');
  Object.values(plan.docs).forEach((d) => {
    if (d.exists) already.add(d.file.toLowerCase());
  });
  if (glossary.exists) already.add('glossary.md');

  const docs = [];
  const docSeen = new Set();
  function pushDoc(id, file, title, category, raw) {
    const key = file.toLowerCase();
    if (docSeen.has(key) || !raw) return;
    docSeen.add(key);
    docs.push({ id, file, title, category, raw });
  }

  journals.forEach((j) => pushDoc(j.file, j.file, `${j.date} — ${j.title}`, 'journal', j.raw));
  decisions.forEach((d) => pushDoc(d.file, d.file, `${d.number}: ${d.title}`, 'decision', d.raw));
  bugs.forEach((b) => pushDoc(b.file, b.file, `${b.number}: ${b.title}`, 'bug', b.raw));
  if (status.exists) pushDoc('docs/plan/STATUS.md', 'docs/plan/STATUS.md', 'STATUS.md', 'plan', status.raw);
  Object.keys(plan.docs).forEach((k) => {
    const d = plan.docs[k];
    if (d.exists) pushDoc(d.file, d.file, k, 'plan', d.raw);
  });
  if (glossary.exists) pushDoc('GLOSSARY.md', 'GLOSSARY.md', 'GLOSSARY.md', 'doc', glossary.raw);

  const universal = walkUniversalFiles(repoDir, cfg);
  for (const u of universal) {
    const raw = readSafe(u.absPath);
    if (!raw) continue;
    const base = path.posix.basename(u.rel);
    const title = extractHeading(raw, base);
    pushDoc(u.rel, u.rel, title, u.category, raw);

    if (already.has(u.rel.toLowerCase())) continue;
    already.add(u.rel.toLowerCase());

    if (u.category === 'plan') {
      const counts = parseTableOrListCounts(raw);
      plan.openTotal += counts.open;
      plan.doneTotal += counts.done;
      plan.extra.push({ id: u.rel, file: u.rel, title, counts, raw });
      if (!status.phase) {
        const firstLine = raw.split(/\r?\n/).find((l) => l.trim() && !/^#/.test(l.trim())) || title;
        status.phase = `${base}: ${firstLine.replace(/[*_`]/g, '').trim().slice(0, 90)}`;
      }
    } else if (u.category === 'decision') {
      const numM = base.match(/^(\d{2,4})/);
      decisions.push({
        id: u.rel,
        number: numM ? numM[1].padStart(4, '0') : 'DOC',
        file: u.rel,
        title,
        status: 'Note',
        superseded: /superseded/i.test(raw),
        date: '',
        raw,
      });
    } else if (u.category === 'journal') {
      const dm = base.match(/(\d{4}-\d{2}-\d{2})/);
      journals.push({
        id: u.rel,
        date: dm ? dm[1] : base.replace(/\.md$/i, ''),
        file: u.rel,
        title,
        sections: raw.split(/\r?\n##\s+/).slice(1).map((s) => s.split(/\r?\n/)[0].trim()),
        evidence: countEvidence(raw),
        raw,
      });
    } else if (u.category === 'bug') {
      const numM = base.match(/^(\d{2,4})/);
      bugs.push({
        id: u.rel,
        number: numM ? numM[1].padStart(4, '0') : 'DOC',
        file: u.rel,
        title,
        guardedBy: '',
        fixed: '',
        raw,
      });
    }
  }

  return { name, mode, journals, decisions, bugs, status, plan, glossary, docs, git };
}

function scanRepos(repoDirs) {
  return (repoDirs || []).map(scanRepo);
}

function discoverNestedChildRepos(parentDir) {
  if (!parentDir || !fs.existsSync(parentDir)) return [];
  const abs = path.resolve(parentDir);
  const low = abs.toLowerCase();
  const rootLow = path.parse(abs).root.toLowerCase();
  const homeLow = path.resolve(os.homedir()).toLowerCase();
  const desktopLow = path.resolve(os.homedir(), 'Desktop').toLowerCase();
  if (low === rootLow || low === homeLow || low === desktopLow) return [];

  let entries = [];
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return [];
  }

  const found = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.isSymbolicLink() || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    const childDir = path.join(abs, e.name);
    const hasGit = fs.existsSync(path.join(childDir, '.git'));
    if (
      (hasGit && hasAnyMemoryDocs(childDir)) ||
      hasBrainDocs(childDir) ||
      hasSuperpowersDocs(childDir) ||
      Boolean(readBrainConfig(childDir))
    ) {
      found.push(childDir);
    }
  }
  return found.sort();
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
      } else if (hasAnyMemoryDocs(abs)) {
        const rec = { dir: abs, usageKey };
        byPath.set(norm, rec);
        entries.push(rec);
      }
    }
  }

  const rootSeeds = entries.slice();
  for (const seed of rootSeeds) {
    for (const childDir of discoverNestedChildRepos(seed.dir)) {
      const abs = path.resolve(childDir);
      const norm = abs.toLowerCase();
      if (!byPath.has(norm)) {
        const rec = { dir: abs, usageKey: '' };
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
    path.join(__dirname, '..', '..', 'usage-report', 'scripts', 'usage-report.mjs'),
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
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Workspace Brain Snapshot</title><style>body{background:#060606;color:#f3f2ee;font:14px/1.5 Inter,sans-serif;padding:28px;max-width:960px;margin:0 auto}.card{background:#0e0e0e;border:1px solid #1f1f1d;border-radius:14px;padding:16px;margin-bottom:12px}</style></head><body><h1>Workspace Brain Snapshot</h1><p>Install scripts/usage-report.mjs next to project-brain-board.js for the full unified dashboard.</p><div id="out"></div><script id="d" type="application/json">${safeJson}</script><script>(function(){var d=JSON.parse(document.getElementById('d').textContent),box=document.getElementById('out');d.repos.forEach(function(r){var el=document.createElement('div');el.className='card';el.innerHTML='<strong>'+r.name+'</strong> ['+r.mode.toUpperCase()+']<div>Docs: '+(r.docs?r.docs.length:0)+' · Journals: '+r.journals.length+' · ADRs: '+r.decisions.length+'</div>';box.appendChild(el);});})();</script></body></html>`;
}

async function main(argv = process.argv.slice(2)) {
  {
    const { repos, out, noUsage } = parseArgs(argv);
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
          { generatedAt: new Date().toISOString(), today, since7, unpriced: [], rows: [], hourlyToday: [], whoRows: [] },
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
  }
}

if (require.main === module) main();

module.exports = {
  main,
  scanRepo,
  scanRepos,
  hasBrainDocs,
  hasSuperpowersDocs,
  hasAnyMemoryDocs,
  resolveBrainTargets,
  discoverBrainRepos,
  parseArgs,
};
