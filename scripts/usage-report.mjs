// Unified AI Coding Usage Collector & Living Orbital Brain Renderer (zero dependencies, local-only).
// Streams token usage from:
//   1. Claude Code : %USERPROFILE%\.claude\projects\**\*.jsonl (~/.claude/projects)
//   2. Antigravity : %USERPROFILE%\.gemini\antigravity\brain\*\.system_generated\logs\transcript.jsonl (~/.gemini/antigravity/brain)
//   3. OpenAI Codex: %USERPROFILE%\.codex\sessions\**\*.jsonl (~/.codex/sessions)
// Exports `collectUsage()`, `parseCodexRecords()`, and `renderDashboardHtml(payload, { live, brain, initialView })`.
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import { basename, dirname, join, parse as parsePath, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CLAUDE_ROOT = join(homedir(), '.claude', 'projects');
export const AGY_ROOT = join(homedir(), '.gemini', 'antigravity', 'brain');
export const CODEX_ROOT = join(homedir(), '.codex', 'sessions');

// USD per million tokens (public API list prices).
// Anthropic cached 2026-11-03; Gemini checked 2026-12-05; OpenAI Codex/GPT-5/o3 public rates.
export const PRICES = {
  'claude-fable-5-2': { in: 8, out: 40, read: 0.2 },
  'claude-fable-5-1': { in: 10, out: 50, read: 0.25 },
  'claude-fable-5': { in: 10, out: 50, read: 1.0 },
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2 },
  'claude-opus-5': { in: 5, out: 25, read: 0.5 },
  'claude-opus-4-8': { in: 5, out: 25, read: 0.5 },
  'claude-opus-4-7': { in: 5, out: 25, read: 0.5 },
  'claude-opus-4-6': { in: 5, out: 25, read: 0.5 },
  'claude-opus-4-5': { in: 5, out: 25, read: 0.5 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.1 },
  'claude-sonnet-5': { in: 2, out: 10, read: 0.2 },
  'claude-sonnet-4-6': { in: 3, out: 15, read: 0.3 },
  'claude-sonnet-4-5': { in: 3, out: 15, read: 0.3 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01 },
  'claude-haiku-4-5': { in: 1, out: 5, read: 0.1 },
  'gemini-4-neon': { in: 3, out: 15, read: 0.15 },
  'gemini-4-hydrogen': { in: 1.5, out: 7.5, read: 0.075 },
  'gemini-2.5-pro': { in: 1.25, out: 10, read: 0.125 },
  'gemini-2.5-flash': { in: 0.3, out: 2.5, read: 0.03 },
  'gpt-5.3-codex': { in: 1.25, out: 10, read: 0.125 },
  'gpt-5.2-codex': { in: 1.25, out: 10, read: 0.125 },
  'gpt-5-codex': { in: 1.25, out: 10, read: 0.125 },
  'gpt-5-mini': { in: 0.25, out: 2, read: 0.025 },
  'gpt-5': { in: 1.25, out: 10, read: 0.125 },
  'codex-mini-latest': { in: 1.5, out: 6, read: 0.375 },
  'o3': { in: 2, out: 8, read: 0.5 },
  'o4-mini': { in: 1.1, out: 4.4, read: 0.275 },
};

const priceOf = (model) => {
  if (!model) return null;
  if (PRICES[model]) return PRICES[model];
  const key = Object.keys(PRICES).sort((a, b) => b.length - a.length).find((k) => model.startsWith(k));
  return key ? PRICES[key] : null;
};

function* walkJsonl(dir) {
  if (!existsSync(dir)) return;
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const p = join(dir, name);
    let s;
    try {
      s = statSync(p);
    } catch {
      continue;
    }
    if (s.isDirectory()) yield* walkJsonl(p);
    else if (name.endsWith('.jsonl')) yield p;
  }
}

const claudeProjectName = (file) => {
  const folder = file.slice(CLAUDE_ROOT.length + 1).split(/[\\/]/)[0] || 'unknown';
  const m =
    folder.match(/-Desktop-(.+)$/) ||
    folder.match(/^[A-Za-z]--Users-[^-]+-(.+)$/) ||
    folder.match(/^-Users-[^-]+-(.+)$/) ||
    folder.match(/^-home-[^-]+-(.+)$/);
  let p = m ? m[1] : folder;
  p = p.replace(/--claude-worktrees-.*$/, ' (worktree)');
  return p || 'unknown';
};

function inferAgyProject(convId, text) {
  if (text) {
    const m =
      text.match(/(?:[A-Za-z]:[\\/]|\/)Users[\\/][^\\/\r\n]+[\\/](?:Desktop|Projects|repos|src|workspace|dev)[\\/]([^\\/\r\n"'`\s<>]+)/i) ||
      text.match(/\/home\/[^/\r\n]+\/(?:Desktop|Projects|repos|src|workspace|dev)\/([^/\r\n"'`\s<>]+)/i);
    if (m && m[1]) {
      const candidateDir = m[0];
      return {
        project: m[1],
        dir: existsSync(candidateDir) ? candidateDir : null,
      };
    }
  }
  return { project: `antigravity-${convId.slice(0, 8)}`, dir: null };
}

const SUBPROJECT_IGNORE_SEGMENTS = new Set([
  '.agents',
  '.agent',
  '.claude',
  '.codex',
  '.gemini',
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
  'target',
  '.turbo',
  '.cache',
]);

export function listChildSubprojects(rootDir, { existsFn = existsSync, readdirFn = readdirSync } = {}) {
  const map = new Map();
  if (!rootDir || !existsFn(rootDir)) return map;
  const abs = resolve(rootDir);
  const low = abs.toLowerCase();
  const rootLow = parsePath(abs).root.toLowerCase();
  const homeLow = resolve(homedir()).toLowerCase();
  const desktopLow = resolve(homedir(), 'Desktop').toLowerCase();
  if (low === rootLow || low === homeLow || low === desktopLow) return map;

  let entries = [];
  try {
    entries = readdirFn(abs, { withFileTypes: true });
  } catch {
    return map;
  }

  for (const e of entries) {
    if (!e || !e.isDirectory || !e.isDirectory()) continue;
    if (typeof e.isSymbolicLink === 'function' && e.isSymbolicLink()) continue;
    if (e.name.startsWith('.') || SUBPROJECT_IGNORE_SEGMENTS.has(e.name.toLowerCase())) continue;
    const childDir = join(abs, e.name);
    if (
      existsFn(join(childDir, '.git')) ||
      existsFn(join(childDir, 'docs', 'plan', 'STATUS.md')) ||
      existsFn(join(childDir, 'docs', 'journal')) ||
      existsFn(join(childDir, 'docs', 'superpowers')) ||
      existsFn(join(childDir, '.brain.json'))
    ) {
      map.set(e.name.toLowerCase(), { name: e.name, dir: childDir });
    }
  }
  return map;
}

export function createSubprojectTracker(rootDir, childMap) {
  if (!rootDir || !childMap || childMap.size === 0) return null;
  const rootName = basename(rootDir);
  if (!rootName) return null;
  const rootLow = rootName.toLowerCase();
  const escapedRoot = rootName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${escapedRoot}[\\\\/]+([A-Za-z0-9._-]+)`, 'gi');
  const subCounts = new Map();
  let rootWorkHits = 0;

  return {
    scan(text) {
      if (typeof text !== 'string') return;
      if (!text.includes('/') && !text.includes('\\')) return;
      if (!text.includes(rootName) && !text.toLowerCase().includes(rootLow)) return;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        const seg = m[1];
        const low = seg.toLowerCase();
        if (low.startsWith('.') || SUBPROJECT_IGNORE_SEGMENTS.has(low)) continue;
        if (childMap.has(low)) {
          subCounts.set(low, (subCounts.get(low) || 0) + 1);
        } else {
          rootWorkHits++;
        }
      }
    },
    resolve() {
      let totalSub = 0;
      let topLow = '';
      let topCount = 0;
      for (const [k, cnt] of subCounts.entries()) {
        totalSub += cnt;
        if (cnt > topCount) {
          topCount = cnt;
          topLow = k;
        }
      }
      if (totalSub < 3 || topCount < 3) return null;
      if (topCount / totalSub < 0.75) return null;
      if (topCount / (totalSub + rootWorkHits) < 0.60) return null;
      return childMap.get(topLow) || null;
    },
  };
}

export function parseCodexRecords(records, { fileKey = 'codex', existsFn = existsSync, readdirFn = readdirSync } = {}) {
  let project = 'codex';
  let projectDir = null;
  let tracker = null;
  let activeModel = 'gpt-5-codex';
  let prevCumulative = null;
  let lastSig = '';
  const calls = [];

  for (let i = 0; i < records.length; i++) {
    const o = records[i];
    if (!o || typeof o !== 'object') continue;
    const p = o.payload && typeof o.payload === 'object' ? o.payload : o;

    const cwd = p.cwd || o.cwd;
    if (typeof cwd === 'string' && cwd.trim()) {
      const name = basename(cwd.replace(/[\\/]+$/, ''));
      if (name) project = name;
      if (!projectDir && existsFn(cwd)) {
        projectDir = cwd;
        tracker = createSubprojectTracker(projectDir, listChildSubprojects(projectDir, { existsFn, readdirFn }));
      }
    }
    if (tracker) tracker.scan(JSON.stringify(o));

    if (typeof p.model === 'string' && p.model.trim()) activeModel = p.model.trim();
    else if (typeof o.model === 'string' && o.model.trim()) activeModel = o.model.trim();

    const isTokenEvent = o.type === 'token_count' || (o.type === 'event_msg' && p.type === 'token_count');
    if (!isTokenEvent) continue;

    const ms = o.timestamp ? Date.parse(o.timestamp) : NaN;
    if (!Number.isFinite(ms)) continue;

    const lastUsage = p.info?.last_token_usage || p.token_usage || o.token_usage;
    const totalUsage = p.info?.total_token_usage;
    let rawIn = 0;
    let cached = 0;
    let outTok = 0;

    if (lastUsage && typeof lastUsage === 'object') {
      rawIn = lastUsage.input_tokens ?? 0;
      cached = lastUsage.cached_input_tokens ?? lastUsage.cache_read_input_tokens ?? 0;
      outTok = lastUsage.output_tokens ?? lastUsage.reasoning_output_tokens ?? 0;
      const totSig = totalUsage ? `${totalUsage.input_tokens}:${totalUsage.output_tokens}:${totalUsage.cached_input_tokens}` : `${rawIn}:${cached}:${outTok}:${i}`;
      if (totalUsage && totSig === lastSig) continue;
      lastSig = totSig;
    } else if (totalUsage && typeof totalUsage === 'object') {
      const tIn = totalUsage.input_tokens ?? 0;
      const tCr = totalUsage.cached_input_tokens ?? totalUsage.cache_read_input_tokens ?? 0;
      const tOut = totalUsage.output_tokens ?? totalUsage.reasoning_output_tokens ?? 0;
      if (prevCumulative) {
        rawIn = Math.max(0, tIn - prevCumulative.in);
        cached = Math.max(0, tCr - prevCumulative.cr);
        outTok = Math.max(0, tOut - prevCumulative.out);
      } else {
        rawIn = tIn;
        cached = tCr;
        outTok = tOut;
      }
      prevCumulative = { in: tIn, cr: tCr, out: tOut };
      if (rawIn === 0 && cached === 0 && outTok === 0) continue;
    } else {
      continue;
    }

    const input = Math.max(0, rawIn - cached);
    const pr = priceOf(activeModel);
    const cost = pr ? (input * pr.in + outTok * pr.out + cached * pr.read) / 1e6 : 0;
    const dt = new Date(ms);

    calls.push({
      key: `codex|${fileKey}|${i}|${o.timestamp}`,
      row: {
        agent: 'Codex',
        day: dt.toLocaleDateString('sv-SE'),
        hour: String(dt.getHours()).padStart(2, '0'),
        project,
        model: activeModel,
        input,
        output: outTok,
        cacheRead: cached,
        cacheWrite: 0,
        cost,
        priced: !!pr,
        sidechain: Boolean(p.is_subagent || o.isSidechain),
      },
    });
  }

  if (tracker) {
    const dominant = tracker.resolve();
    if (dominant) {
      project = dominant.name;
      projectDir = dominant.dir;
      for (const c of calls) c.row.project = dominant.name;
    }
  }

  return { calls, project, projectDir };
}

const groupBy = (list, keyFn) => {
  const g = new Map();
  for (const r of list) {
    const k = keyFn(r);
    const a = g.get(k) || { key: k, calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    a.calls++;
    a.input += r.input;
    a.output += r.output;
    a.cacheRead += r.cacheRead;
    a.cacheWrite += r.cacheWrite;
    a.cost += r.cost;
    g.set(k, a);
  }
  return [...g.values()];
};

const csvField = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function collectUsage() {
  const byCall = new Map();
  const projectDirs = new Map();
  const childSubCache = new Map();
  const getChildMap = (dir) => {
    const k = resolve(dir).toLowerCase();
    if (!childSubCache.has(k)) childSubCache.set(k, listChildSubprojects(dir));
    return childSubCache.get(k);
  };
  let anonymousSeq = 0;

  for (const f of walkJsonl(CLAUDE_ROOT)) {
    const project = claudeProjectName(f);
    let rootDir = null;
    let tracker = null;
    const fileCalls = [];
    const initRoot = (cwd) => {
      if (!rootDir && typeof cwd === 'string' && existsSync(cwd)) {
        rootDir = cwd;
        if (!projectDirs.has(project)) projectDirs.set(project, rootDir);
        tracker = createSubprojectTracker(rootDir, getChildMap(rootDir));
      }
    };

    for await (const line of createInterface({ input: createReadStream(f, 'utf8'), crlfDelay: Infinity })) {
      if (!rootDir && line.includes('"cwd"')) {
        try {
          const pre = JSON.parse(line);
          initRoot(pre.cwd);
        } catch {
          // Ignore malformed line
        }
      }
      if (tracker) tracker.scan(line);
      if (!line.includes('"usage"')) continue;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      if (!rootDir) {
        initRoot(o.cwd);
        if (tracker) tracker.scan(line);
      }
      const m = o.message;
      if (!m || !m.usage || !m.model || m.model === '<synthetic>') continue;
      const ms = o.timestamp ? Date.parse(o.timestamp) : NaN;
      if (!Number.isFinite(ms)) continue;

      const u = m.usage;
      const outTok = u.output_tokens ?? 0;
      const rawId = m.id && o.requestId ? `${m.id}:${o.requestId}` : (m.id || o.requestId || '');

      const c5 = u.cache_creation?.ephemeral_5m_input_tokens ?? 0;
      const c1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
      const cw = u.cache_creation_input_tokens ?? 0;
      const cache5m = c5 + c1 === 0 ? cw : c5;
      const cache1h = c1;
      const p = priceOf(m.model);
      const input = u.input_tokens ?? 0;
      const cacheRead = u.cache_read_input_tokens ?? 0;
      const cost = p
        ? (input * p.in + outTok * p.out + cacheRead * p.read + cache5m * p.in * 1.25 + cache1h * p.in * 2) / 1e6
        : 0;
      const dt = new Date(ms);

      fileCalls.push({
        rawId,
        row: {
          agent: 'Claude Code',
          day: dt.toLocaleDateString('sv-SE'),
          hour: String(dt.getHours()).padStart(2, '0'),
          project,
          model: m.model,
          input,
          output: outTok,
          cacheRead,
          cacheWrite: cache5m + cache1h,
          cost,
          priced: !!p,
          sidechain: !!o.isSidechain,
        },
      });
    }

    const dominant = tracker ? tracker.resolve() : null;
    const finalProject = dominant ? dominant.name : project;
    if (dominant && !projectDirs.has(finalProject)) {
      projectDirs.set(finalProject, dominant.dir);
    }
    for (const c of fileCalls) {
      const key = c.rawId ? `cc|${finalProject}|${c.rawId}` : `cc|anon:${anonymousSeq++}`;
      const prev = byCall.get(key);
      if (prev && prev.output >= c.row.output) continue;
      c.row.project = finalProject;
      byCall.set(key, c.row);
    }
  }

  if (existsSync(AGY_ROOT)) {
    let convDirs = [];
    try {
      convDirs = readdirSync(AGY_ROOT, { withFileTypes: true }).filter((d) => d.isDirectory());
    } catch {
      convDirs = [];
    }
    for (const d of convDirs) {
      const convId = d.name;
      const logPath = join(AGY_ROOT, convId, '.system_generated', 'logs', 'transcript.jsonl');
      if (!existsSync(logPath)) continue;

      let project = `antigravity-${convId.slice(0, 8)}`;
      let rootDir = null;
      let tracker = null;
      let inferred = false;
      const convCalls = [];

      for await (const line of createInterface({ input: createReadStream(logPath, 'utf8'), crlfDelay: Infinity })) {
        if (!line.trim()) continue;
        let o;
        try {
          o = JSON.parse(line);
        } catch {
          continue;
        }
        if (!inferred && typeof o.content === 'string') {
          const guess = inferAgyProject(convId, o.content);
          if (!guess.project.startsWith('antigravity-')) {
            project = guess.project;
            rootDir = guess.dir;
            inferred = true;
            if (rootDir) {
              if (!projectDirs.has(project)) projectDirs.set(project, rootDir);
              tracker = createSubprojectTracker(rootDir, getChildMap(rootDir));
            }
          }
        }
        if (tracker) tracker.scan(line);
        if (o.input_tokens == null && o.output_tokens == null) continue;
        const ms = o.created_at ? Date.parse(o.created_at) : NaN;
        if (!Number.isFinite(ms)) continue;

        const model = o.model || 'antigravity-unknown';
        const input = o.input_tokens ?? 0;
        const output = o.output_tokens ?? 0;
        const cacheRead = o.cache_read_tokens ?? 0;
        const key = o.step_index != null ? `agy|${convId}|${o.step_index}` : `agy|anon:${anonymousSeq++}`;

        const p = priceOf(model);
        const cost = p ? (input * p.in + output * p.out + cacheRead * p.read) / 1e6 : 0;
        const isSub = typeof o.source === 'string' && /subagent/i.test(o.source);
        const dt = new Date(ms);

        convCalls.push({
          key,
          row: {
            agent: 'Antigravity',
            day: dt.toLocaleDateString('sv-SE'),
            hour: String(dt.getHours()).padStart(2, '0'),
            project,
            model,
            input,
            output,
            cacheRead,
            cacheWrite: 0,
            cost,
            priced: !!p,
            sidechain: isSub,
          },
        });
      }

      const dominant = tracker ? tracker.resolve() : null;
      if (dominant) {
        project = dominant.name;
        if (!projectDirs.has(project)) projectDirs.set(project, dominant.dir);
      }
      for (const c of convCalls) {
        const prev = byCall.get(c.key);
        if (prev && prev.output >= c.row.output) continue;
        c.row.project = project;
        byCall.set(c.key, c.row);
      }
    }
  }

  for (const f of walkJsonl(CODEX_ROOT)) {
    const recs = [];
    for await (const line of createInterface({ input: createReadStream(f, 'utf8'), crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      try {
        recs.push(JSON.parse(line));
      } catch {
        // Ignore malformed line
      }
    }
    const parsed = parseCodexRecords(recs, { fileKey: basename(f) });
    if (parsed.projectDir && !projectDirs.has(parsed.project)) {
      projectDirs.set(parsed.project, parsed.projectDir);
    }
    for (const c of parsed.calls) {
      byCall.set(c.key, c.row);
    }
  }

  const rows = [...byCall.values()];
  const csv = ['agent,day,project,model,calls,input,output,cache_read,cache_write,cost_usd'];
  const dailyBreakdown = groupBy(rows, (r) => `${r.agent}\u0000${r.day}\u0000${r.project}\u0000${r.model}`).sort((x, y) =>
    x.key.localeCompare(y.key)
  );
  const compactSeries = [];
  for (const a of dailyBreakdown) {
    const [ag, d, p, m] = a.key.split('\u0000');
    csv.push([ag, d, p, m, a.calls, a.input, a.output, a.cacheRead, a.cacheWrite, a.cost.toFixed(4)].map(csvField).join(','));
    compactSeries.push({
      ag,
      d,
      p,
      m,
      c: a.calls,
      in: a.input,
      out: a.output,
      cr: a.cacheRead,
      cw: a.cacheWrite,
      usd: Number(a.cost.toFixed(6)),
    });
  }

  const today = new Date().toLocaleDateString('sv-SE');
  const since7 = new Date(Date.now() - 6 * 864e5).toLocaleDateString('sv-SE');

  const todayRows = rows.filter((r) => r.day === today);
  const hourlyToday = groupBy(todayRows, (r) => `${r.agent}\u0000${r.hour}\u0000${r.project}\u0000${r.model}`).map((a) => {
    const [ag, h, p, m] = a.key.split('\u0000');
    return { ag, h, p, m, c: a.calls, in: a.input, out: a.output, cr: a.cacheRead, cw: a.cacheWrite, usd: Number(a.cost.toFixed(6)) };
  });

  const sumCost = (list) => list.reduce((s, r) => s + r.cost, 0);
  const ccRows = rows.filter((r) => r.agent === 'Claude Code');
  const agyRows = rows.filter((r) => r.agent === 'Antigravity');
  const codexRows = rows.filter((r) => r.agent === 'Codex');

  const summary = {
    generatedAt: new Date().toISOString(),
    total: sumCost(ccRows),
    last7: sumCost(ccRows.filter((r) => r.day >= since7)),
    today: sumCost(ccRows.filter((r) => r.day === today)),
    last7Agents: sumCost(ccRows.filter((r) => r.day >= since7 && r.sidechain)),
    antigravity: {
      total: sumCost(agyRows),
      last7: sumCost(agyRows.filter((r) => r.day >= since7)),
      today: sumCost(agyRows.filter((r) => r.day === today)),
      calls: agyRows.length,
    },
    codex: {
      total: sumCost(codexRows),
      last7: sumCost(codexRows.filter((r) => r.day >= since7)),
      today: sumCost(codexRows.filter((r) => r.day === today)),
      calls: codexRows.length,
    },
    combined: {
      total: sumCost(rows),
      last7: sumCost(rows.filter((r) => r.day >= since7)),
      today: sumCost(rows.filter((r) => r.day === today)),
      calls: rows.length,
    },
  };

  const unpriced = [...new Set(rows.filter((r) => !r.priced).map((r) => r.model))];
  const agentSplit = groupBy(rows, (r) => `${r.agent}\u0000${r.day}\u0000${r.project}\u0000${r.sidechain ? 'Sub-agents' : 'Main chat'}`).map((a) => {
    const [ag, d, p, who] = a.key.split('\u0000');
    return { ag, d, p, who, c: a.calls, in: a.input, out: a.output, cr: a.cacheRead, cw: a.cacheWrite, usd: Number(a.cost.toFixed(6)) };
  });

  const payload = {
    generatedAt: summary.generatedAt,
    today,
    since7,
    unpriced,
    rows: compactSeries,
    hourlyToday,
    whoRows: agentSplit,
  };

  return {
    payload,
    summary,
    csvText: csv.join('\n') + '\n',
    projectDirs: Object.fromEntries(projectDirs),
    stats: {
      daysCount: new Set(rows.map((r) => r.day)).size,
      ccCalls: ccRows.length,
      ccUsd: sumCost(ccRows),
      agyCalls: agyRows.length,
      agyUsd: sumCost(agyRows),
      codexCalls: codexRows.length,
      codexUsd: sumCost(codexRows),
      totalCalls: rows.length,
      totalUsd: sumCost(rows),
    },
  };
}

export function renderDashboardHtml(payload, { live = false, brain = null, initialView = 'overview' } = {}) {
  const PALETTE = ['#5fe08a', '#7c8cff', '#2fd4c0', '#ff8a3d', '#ff6fb5', '#ffd166', '#4cc3ff', '#b26bff'];
  const LIGHT_VARS = 'color-scheme:light;--bg:#f5f5f3;--panel:#fff;--card:#fff;--line:#ebeae6;--line2:#dedcd6;--text:#1d1c1a;--muted:#77756f;--faint:#a9a7a0;--track:#f2f1ed;--segOn:#fff;--tip:#1d1c1a;--tipText:#fff;--ok:#2f7d3b;--okbg:#e8f5e9;--bad:#b4401b;--badbg:#fcebe4;--blue:#3658d9;--bluebg:#e8eeff;--amber:#9a5b08;--amberbg:#fcf1dd;--empty:#eeede9;--tint:.12;--glow:.45;--shadow:0 1px 2px rgba(25,25,15,.05)';
  const MONO = '"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace';
  const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44" fill="none"><defs><linearGradient id="np_bg" x1="2" y1="2" x2="42" y2="42" gradientUnits="userSpaceOnUse"><stop stop-color="#141821"/><stop offset="1" stop-color="#090b10"/></linearGradient><linearGradient id="np_l" x1="8" y1="10" x2="22" y2="35" gradientUnits="userSpaceOnUse"><stop stop-color="#5fe08a"/><stop offset="1" stop-color="#2fd4c0"/></linearGradient><linearGradient id="np_r" x1="22" y1="10" x2="36" y2="35" gradientUnits="userSpaceOnUse"><stop stop-color="#7c8cff"/><stop offset="1" stop-color="#b26bff"/></linearGradient></defs><rect x="2" y="2" width="40" height="40" rx="11" fill="url(#np_bg)" stroke="rgba(255,255,255,0.14)"/><path d="M22 22.2L9.5 15V29L22 36.2V22.2Z" fill="url(#np_l)" fill-opacity="0.22"/><path d="M22 22.2L34.5 15V29L22 36.2V22.2Z" fill="url(#np_r)" fill-opacity="0.26"/><path d="M22 7.5L34.5 15V29L22 36.5L9.5 29V15L22 7.5Z" stroke="rgba(255,255,255,0.22)" stroke-width="1.25"/><path d="M22 7.5V36.5M9.5 15L22 22.2L34.5 15" stroke="url(#np_l)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M18.2 15.8C15.5 15.6 14.3 17.8 15.9 19.6C14 20.6 14.4 23.4 16.7 24.2C16.1 26 17.8 27.6 19.8 27.1" stroke="#5fe08a" stroke-width="1.55" stroke-linecap="round"/><path d="M25.8 15.8C28.5 15.6 29.7 17.8 28.1 19.6C30 20.6 29.6 23.4 27.3 24.2C27.9 26 26.2 27.6 24.2 27.1" stroke="#7c8cff" stroke-width="1.55" stroke-linecap="round"/><circle cx="22" cy="22.2" r="2.9" fill="#ffd166"/></svg>';
  const FAVICON_URI = 'data:image/svg+xml,' + encodeURIComponent(LOGO_SVG);
  const CSS = `:root{color-scheme:dark;--bg:#060606;--panel:#0c0c0c;--card:linear-gradient(180deg,#0f0f0f,#090909);--line:#1c1c1b;--line2:#262624;--text:#f3f2ee;--muted:#8d8b84;--faint:#5e5c55;--track:#141413;--segOn:#1f1f1d;--tip:#050505;--tipText:#f3f2ee;--ok:#5fe08a;--okbg:#122016;--bad:#ff6b5b;--badbg:#2a1210;--blue:#7c8cff;--bluebg:rgba(124,140,255,.14);--amber:#ffd166;--amberbg:rgba(255,209,102,.13);--empty:#151514;--tint:.2;--glow:1;--shadow:inset 0 1px 0 rgba(255,255,255,.035),0 20px 50px rgba(0,0,0,.35)}
:root[data-theme=light]{${LIGHT_VARS}}
@media (prefers-color-scheme:light){:root[data-theme=system]{${LIGHT_VARS}}}
*{box-sizing:border-box}html,body{margin:0}body{background:var(--bg);color:var(--text);font:14px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.num{font-family:${MONO};font-variant-numeric:tabular-nums;letter-spacing:-.03em}
.app{display:grid;grid-template-columns:256px minmax(0,1fr);min-height:100vh}
.side{border-right:1px solid var(--line);padding:24px 16px;display:flex;flex-direction:column;gap:2px;position:sticky;top:0;height:100vh}
.brand{display:flex;align-items:center;gap:10px;font:600 15px/1 ${MONO};padding:0 8px 14px}
.brand svg{width:26px;height:26px;flex:none;display:block}
.side-filter{display:flex;align-items:center;gap:6px;background:var(--track);border:1px solid var(--line);border-radius:9px;padding:5px 9px;margin:0 4px 8px}
.side-filter input{border:0;outline:0;background:transparent;color:var(--text);font:inherit;font-size:12px;width:100%}
.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
.act-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.kbd{font:11px ${MONO};padding:1px 5px;border-radius:5px;border:1px solid var(--line2);color:var(--faint);margin-left:4px}
.brain-tag{font:600 9.5px ${MONO};letter-spacing:.05em;padding:1px 5px;border-radius:5px;background:var(--bluebg);color:var(--blue);flex:none;display:inline-block}
.super-tag{font:600 9.5px ${MONO};letter-spacing:.05em;padding:1px 5px;border-radius:5px;background:var(--amberbg);color:var(--amber);flex:none;display:inline-block}
.docs-tag{font:600 9.5px ${MONO};letter-spacing:.05em;padding:1px 5px;border-radius:5px;background:var(--okbg);color:var(--ok);flex:none;display:inline-block}
.split-sep{width:1px;height:14px;background:var(--line2);margin:0 2px}
#cmdk{width:min(620px,94vw);padding:0;overflow:hidden}
.cmdk-top{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line)}
.cmdk-top input{border:0;outline:0;background:transparent;color:var(--text);font:14px Inter,sans-serif;width:100%}
.cmdk-list{max-height:56vh;overflow-y:auto;padding:8px}
.cmdk-item{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;border:0;background:transparent;color:var(--text);font:inherit;font-size:13px;padding:9px 12px;border-radius:10px;cursor:pointer;text-align:left}
.cmdk-item:hover,.cmdk-item.on{background:var(--track)}
.cmdk-sub{font-size:11.5px;color:var(--faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side-label{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--faint);padding:6px 10px}
#projects{overflow-y:auto;flex:1}
.nav-item{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;color:var(--muted);font:inherit;padding:8px 10px;border-radius:10px;cursor:pointer;text-align:left}
.nav-item .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nav-item:hover,.nav-item.on{background:var(--track);color:var(--text)}
.nav-item .n{font:12px ${MONO};color:var(--faint)}
.dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--c);box-shadow:0 0 10px var(--c)}
.side-foot{margin-top:auto;display:flex;align-items:center;gap:10px;font-size:12px;color:var(--faint);padding:12px 4px 0 10px;border-top:1px solid var(--line)}.foot-text{flex:1;min-width:0}.foot-sep{width:1px;align-self:stretch;margin:4px 0;background:var(--line)}
.theme{display:grid;place-items:center;width:34px;height:34px;flex:none;border:0;border-radius:9px;background:transparent;color:var(--muted);cursor:pointer}.theme:hover{background:var(--track);color:var(--text)}.theme svg{display:none}.theme[data-choice=system] .i-system,.theme[data-choice=light] .i-light,.theme[data-choice=dark] .i-dark{display:block}
main{padding:26px 32px 56px;min-width:0;max-width:1400px;width:100%;margin:0 auto}
.top{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:20px;flex-wrap:wrap}
.crumb{color:var(--faint);font-size:13px;display:flex;align-items:center;gap:10px}.crumb b{color:var(--muted);font-weight:500}
.live-pill{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;background:var(--okbg);color:var(--ok);font:600 11px ${MONO}}
.live-dot{width:7px;height:7px;border-radius:50%;background:currentColor;animation:pulse 1.8s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}
h1{margin:2px 0 0;font-size:26px;font-weight:650;letter-spacing:-.02em}.top p{margin:4px 0 0;color:var(--muted);font-size:13px;max-width:760px}
.seg{display:inline-flex;background:var(--track);border:1px solid var(--line);border-radius:12px;padding:3px;flex:none}
.seg button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:13px;padding:6px 12px;border-radius:9px;cursor:pointer}
.seg button.on{background:var(--segOn);color:var(--text);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 0 0 1px var(--line2)}
.btn{border:1px solid var(--line2);background:var(--track);color:var(--text);font:inherit;font-size:13px;padding:8px 14px;border-radius:11px;cursor:pointer}.btn:hover{border-color:var(--faint)}
.card{background:var(--card);border:1px solid var(--line);border-radius:22px;box-shadow:var(--shadow)}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:14px}
.kpi{padding:18px 20px 0;position:relative;overflow:hidden}
.kpi::after{content:"";position:absolute;left:0;right:0;bottom:0;height:75%;background:radial-gradient(120% 100% at 50% 135%,var(--k),transparent 70%);opacity:var(--tint);pointer-events:none}
.kpi-label{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:13px}
.kpi-label::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--k);box-shadow:0 0 10px var(--k)}
.kpi-value{font-size:30px;margin-top:4px;white-space:nowrap}
.delta{font:12px ${MONO};margin-left:8px;vertical-align:6px}.up{color:var(--ok)}.down{color:var(--bad)}
.kpi-note{color:var(--faint);font-size:12px}
.spark{display:block;width:calc(100% + 40px);height:58px;margin:10px -20px 0;position:relative;z-index:1}
.glow-line{opacity:calc(var(--glow) * .8)}
.chart-card{padding:22px 24px 18px;margin-bottom:14px}
.chart-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.label{color:var(--muted);font-size:13px}.big{font-size:38px;line-height:1.15;margin-top:2px}
.chart-wrap{position:relative;margin-top:6px}
#stream{display:block;width:100%;height:320px;overflow:visible}
.axis{fill:var(--faint);font:11px ${MONO}}.base{stroke:var(--line2)}.empty-chart{fill:var(--faint);font-size:13px}
.glow{opacity:calc(var(--glow) * .14)}.top-line{stroke:var(--text);stroke-opacity:.35;fill:none}
.hover-line{stroke:var(--text);stroke-opacity:.5}
.tip{position:absolute;pointer-events:none;background:var(--tip);color:var(--tipText);border:1px solid var(--line2);border-radius:12px;padding:7px 11px;font-size:12px;transform:translate(-50%,calc(-100% - 12px));white-space:nowrap;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.tip-date{opacity:.65}.tip-value{font:600 13px ${MONO}}
.legend{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.chip{display:inline-flex;align-items:center;gap:8px;padding:6px 10px;border-radius:10px;background:var(--track);border:1px solid var(--line);color:var(--text);font:inherit;font-size:13px;cursor:pointer}
.chip .x{color:var(--faint)}.chip[aria-pressed=false]{opacity:.45}
.grid2{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:14px;align-items:start}
.list{padding:20px 0 10px}
.list-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:0 22px 14px;flex-wrap:wrap}
.tabs{display:flex;gap:6px;flex-wrap:wrap}
.tab{border:1px solid var(--line);background:transparent;color:var(--muted);font:inherit;font-size:12px;padding:5px 10px;border-radius:8px;cursor:pointer}
.tab.on{background:var(--track);color:var(--text);border-color:var(--line2)}
.search{display:flex;align-items:center;gap:8px;background:var(--track);border:1px solid var(--line);border-radius:10px;padding:6px 10px;width:210px;color:var(--faint)}
.search input{border:0;outline:0;background:transparent;color:var(--text);font:inherit;font-size:13px;width:100%}
.table-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;font-weight:400;color:var(--faint);font-size:12px;padding:0 10px 10px;white-space:nowrap}
th:first-child,td:first-child{padding-left:22px}th:last-child,td:last-child{padding-right:22px}
td{padding:10px 10px;border-top:1px solid var(--line);white-space:nowrap;vertical-align:middle}
th.r,td.r{text-align:right}
td.name{white-space:normal;min-width:140px;width:100%;max-width:0}.task{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar{height:3px;border-radius:2px;margin-top:5px;background:linear-gradient(90deg,var(--c),transparent)}
td.empty{text-align:center;color:var(--faint);padding:32px}
.heat{padding:20px 22px}.sub{font-size:12px;color:var(--faint)}
#heat{display:block;width:100%;height:auto}.cell-empty{fill:var(--empty)}.glow-cell{opacity:calc(var(--glow) * .45)}.day{fill:var(--faint);font:12px ${MONO}}
.heroes{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:18px}.hero-label{color:var(--muted);font-size:12px}.hero-value{font-size:28px;margin-top:4px;white-space:nowrap}.hero-sub{font-size:12px;color:var(--faint);margin-top:2px}.hero-sub b{color:var(--ok);font-weight:500;margin-right:6px}
#facts{margin-top:14px}.fact{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line);color:var(--muted);font-size:13px}.fact .num{color:var(--text)}
.mini-bar{display:none;align-items:center;justify-content:space-between;gap:12px;padding:10px 16px;background:var(--panel);border-bottom:1px solid var(--line);font:13px ${MONO};flex-wrap:wrap}
.mini-stats{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
body.mini-mode .app{display:none}
body.mini-mode .mini-bar{display:flex}
dialog{border:1px solid var(--line);border-radius:18px;padding:0;background:var(--panel);color:var(--text);box-shadow:0 24px 70px rgba(0,0,0,.4);width:min(840px,92vw)}
dialog::backdrop{background:rgba(0,0,0,.55)}
.dlg-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--line)}
.dlg-actions{display:flex;gap:8px}.dlg-body{padding:18px}.dlg-body svg{width:100%;height:auto;display:block;border-radius:12px}
.split-strip{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:9px 15px;margin-bottom:14px;font-size:12.5px}
.split-labels{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.split-item{display:inline-flex;align-items:center;gap:7px}.split-sw{width:8px;height:8px;border-radius:50%;flex:none}
.split-bar-wrap{display:flex;align-items:center;gap:10px;flex:1;min-width:180px;max-width:340px}
.split-track{flex:1;height:8px;border-radius:999px;background:var(--track);overflow:hidden;display:flex}
.split-seg-cc{background:#5fe08a}.split-seg-agy{background:#7c8cff}.split-seg-cdx{background:#ffd166}
.brain-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-bottom:14px}
.bcard{padding:15px 18px;display:flex;flex-direction:column;gap:8px}
.bcard-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.bcard-meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.pill{display:inline-flex;align-items:center;font-size:11px;padding:2px 8px;border-radius:999px;background:var(--track);color:var(--muted);white-space:nowrap}
.pill.ok{background:var(--okbg);color:var(--ok)}.pill.blue{background:var(--bluebg);color:var(--blue)}.pill.warn{background:var(--amberbg);color:var(--amber)}.pill.bad{background:var(--badbg);color:var(--bad)}
.brain-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:14px;align-items:start}
.brain-panel{padding:18px 20px}
.brain-list{display:flex;flex-direction:column;gap:8px;max-height:66vh;overflow-y:auto;padding-right:4px}
.brain-row{border:1px solid var(--line);background:var(--panel);border-radius:12px;padding:10px 13px;cursor:pointer;text-align:left;width:100%;color:inherit;font:inherit}
.brain-row:hover,.brain-row.on{border-color:var(--blue);background:var(--track)}
.reader{padding:22px 24px;overflow-x:auto;max-height:74vh;overflow-y:auto}
.reader h1,.reader h2,.reader h3{margin:14px 0 6px}.reader h1{font-size:20px}.reader h2{font-size:16px}.reader h3{font-size:14px}
.reader p,.reader li{font-size:13.5px;color:var(--text)}.reader code{font-family:${MONO};font-size:12px;background:var(--track);padding:1px 5px;border-radius:5px}
.reader pre{background:var(--track);padding:12px;border-radius:10px;overflow-x:auto;font-size:12px}
.reader table{width:100%;border-collapse:collapse;font-size:13px;margin:10px 0}.reader th,.reader td{border:1px solid var(--line);padding:6px 9px;text-align:left}
.view-hidden{display:none!important}
@media (max-width:1360px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:1100px){.grid2,.brain-layout{grid-template-columns:minmax(0,1fr)}}
@media (max-width:860px){.app{grid-template-columns:minmax(0,1fr)}.side{position:static;height:auto;flex-direction:row;flex-wrap:wrap;align-items:center;border-right:0;border-bottom:1px solid var(--line)}
.side-label,.foot-text,.foot-sep{display:none}.side-foot{margin:0 0 0 auto;padding:0;border:0}.brand{padding:2px 10px}#projects{display:flex;gap:4px;flex-wrap:wrap}.nav-item{width:auto}
main{padding:16px}.search{width:160px}.big{font-size:30px}}
@media (max-width:520px){.kpis{grid-template-columns:minmax(0,1fr)}.list-head{flex-wrap:wrap}.search{width:100%}}`;

  const CLIENT_JS = `(function(){
var D=JSON.parse(document.getElementById('usage-data').textContent);
var IS_LIVE=${live ? 'true' : 'false'};
var allRows=D.rows||[],hourlyRows=D.hourlyToday||[],allWho=D.whoRows||[],brainData=D.brain||null,now=Date.parse(D.generatedAt)||Date.now(),DAY=86400000,NS='http://www.w3.org/2000/svg';
var PALETTE=${JSON.stringify(PALETTE)};
var defaultView='${initialView}';
if(brainData&&brainData.repos&&brainData.repos.length&&!allRows.length)defaultView='brain';
var state={view:defaultView,agent:'',project:'',metric:'cost',period:30,tab:'projects',brainTab:'journals',q:'',bq:'',pq:'',selectedId:'',hidden:{}};
var KPI=[['cost','#ffd166','#ff8a3d'],['tokens','#ff6fb5','#b26bff'],['calls','#4cc3ff','#7c8cff'],['cache','#2fd4c0','#5fe08a']];
var MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function byId(id){return document.getElementById(id);}
function h(t,c,txt){var e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e;}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function svg(t,a,p){var e=document.createElementNS(NS,t);for(var k in a)e.setAttribute(k,a[k]);if(p)p.append(e);return e;}
function two(n){return (n<10?'0':'')+n;}
function dayKey(ms){var d=new Date(ms);return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate());}
function shortDate(k){return MONTHS[+k.slice(5,7)-1]+' '+ +k.slice(8,10);}
function tok(n){return n<1000?String(Math.round(n)):n<1e6?(n/1e3).toFixed(1)+'k':n<1e9?(n/1e6).toFixed(1)+'M':(n/1e9).toFixed(2)+'B';}
function money(n){return '$'+(n>=100?n.toLocaleString('en-US',{maximumFractionDigits:0}):n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}));}
function fmtShare(part,tot){if(part<=0||tot<=0)return '0%';var p=(part/tot)*100;return p<0.1?'<0.1%':p.toFixed(1)+'%';}
function add(a,b){return a+b;}
function rowTokens(r){return r.in+r.out+r.cr+r.cw;}
var METRICS={
  cost:{label:'API-equivalent cost',pick:function(r){return r.usd;},fmt:money},
  tokens:{label:'Total tokens',pick:rowTokens,fmt:tok},
  calls:{label:'Model calls',pick:function(r){return r.c;},fmt:function(n){return Math.round(n).toLocaleString('en-US');}}
};
function brainRepos(){return (brainData&&brainData.repos)||[];}
function findBrainRepo(name){
  if(!name)return null;
  var low=String(name).toLowerCase();
  return brainRepos().find(function(r){return r.name.toLowerCase()===low||(r.usageKey&&r.usageKey.toLowerCase()===low);})||null;
}
function matchProjectRow(r,sel){
  if(!sel)return true;
  if(r.p===sel)return true;
  var b=findBrainRepo(sel);
  if(b){return r.p.toLowerCase()===b.name.toLowerCase()||(b.usageKey&&r.p===b.usageKey);}
  return false;
}
function agentRows(){return state.agent?allRows.filter(function(r){return r.ag===state.agent;}):allRows;}
function agentHourly(){return state.agent?hourlyRows.filter(function(r){return r.ag===state.agent;}):hourlyRows;}
function agentWho(){return state.agent?allWho.filter(function(r){return r.ag===state.agent;}):allWho;}
function projectNames(){
  var tot={};agentRows().forEach(function(r){tot[r.p]=(tot[r.p]||0)+r.usd;});
  return Object.keys(tot).sort(function(a,b){return tot[b]-tot[a];});
}
function colorOf(name){
  var ns=projectNames().concat(brainRepos().map(function(r){return r.name;})),idx=ns.indexOf(name);
  return PALETTE[(idx<0?0:idx)%PALETTE.length];
}
function scope(){var r=agentRows();return state.project?r.filter(function(x){return matchProjectRow(x,state.project);}):r;}
function scopeHourly(){var r=agentHourly();return state.project?r.filter(function(x){return matchProjectRow(x,state.project);}):r;}
function firstDay(list){return list.reduce(function(m,r){return !m||r.d<m?r.d:m;},'');}
function span(){
  if(state.period)return state.period;
  var f=firstDay(scope());
  return f?Math.max(7,Math.round((now-new Date(f+'T00:00').getTime())/DAY)+1):30;
}
function days(n){var out=[];for(var i=n-1;i>=0;i--)out.push(dayKey(now-i*DAY));return out;}
function inDays(list,keys){var set={};keys.forEach(function(k){set[k]=1;});return list.filter(function(r){return !!set[r.d];});}
function perDay(list,keys,pick){
  var m={};list.forEach(function(r){m[r.d]=(m[r.d]||0)+pick(r);});
  return keys.map(function(k){return m[k]||0;});
}
function perHour(list,pick){
  var m={};list.forEach(function(r){m[r.h]=(m[r.h]||0)+pick(r);});
  var out=[];for(var hr=0;hr<24;hr++){var k=two(hr);out.push(m[k]||0);}
  return out;
}
function total(list,pick){return list.reduce(function(s,r){return s+pick(r);},0);}
function avg(values,r){return values.map(function(_,i){var a=values.slice(Math.max(0,i-r),i+r+1);return a.reduce(add,0)/a.length;});}
function smooth(p){
  var n=p.length,m=[],d='M'+p[0][0].toFixed(1)+','+p[0][1].toFixed(1);
  function slope(i){return (p[i+1][1]-p[i][1])/(p[i+1][0]-p[i][0]);}
  if(n<3)return n<2?d:d+'L'+p[1][0].toFixed(1)+','+p[1][1].toFixed(1);
  for(var i=1;i<n-1;i++){var s0=slope(i-1),s1=slope(i);m[i]=(Math.sign(s0)+Math.sign(s1))*Math.min(Math.abs(s0),Math.abs(s1),Math.abs(s0+s1)/4)||0;}
  m[0]=(3*slope(0)-m[1])/2;m[n-1]=(3*slope(n-2)-m[n-2])/2;
  for(i=0;i<n-1;i++){var dx=(p[i+1][0]-p[i][0])/3;d+='C'+(p[i][0]+dx).toFixed(1)+','+(p[i][1]+m[i]*dx).toFixed(1)+' '+(p[i+1][0]-dx).toFixed(1)+','+(p[i+1][1]-m[i+1]*dx).toFixed(1)+' '+p[i+1][0].toFixed(1)+','+p[i+1][1].toFixed(1);}
  return d;
}
function gradient(parent,id,x2,y2,stops){var g=svg('linearGradient',{id:id,gradientUnits:'userSpaceOnUse',x1:0,y1:0,x2:x2,y2:y2},parent);stops.forEach(function(s){svg('stop',{offset:s[0],'stop-color':s[1],'stop-opacity':s[2]},g);});}
function blur(parent,id,sd){svg('feGaussianBlur',{stdDeviation:sd},svg('filter',{id:id,x:'-20%',y:'-50%',width:'140%',height:'200%'},parent));}

function mdToHtml(md){
  if(!md)return '<p class="sub">No content recorded yet.</p>';
  var lines=String(md).split(/\\r?\\n/),out=[],inCode=false,inList=false,inTable=false;
  function close(){if(inList){out.push('</ul>');inList=false;}if(inTable){out.push('</tbody></table>');inTable=false;}}
  function inline(s){
    var htm=esc(s);
    htm=htm.replace(/\\x60([^\\x60]+)\\x60/g,'<code>$1</code>');
    htm=htm.replace(/\\*\\*([^*]+)\\*\\*/g,'<strong>$1</strong>');
    htm=htm.replace(/~~([^~]+)~~/g,'<del>$1</del>');
    return htm;
  }
  for(var i=0;i<lines.length;i++){
    var l=lines[i];
    if(l.trim().indexOf('\\x60\\x60\\x60')===0){close();if(!inCode){out.push('<pre><code>');inCode=true;}else{out.push('</code></pre>');inCode=false;}continue;}
    if(inCode){out.push(esc(l)+'\\n');continue;}
    if(/^\\|/.test(l.trim())){
      if(inList){out.push('</ul>');inList=false;}
      if(/^\\|\\s*[-:]+/.test(l.trim()))continue;
      var cells=l.trim().slice(1,-1).split('|').map(function(c){return inline(c.trim());});
      if(!inTable){out.push('<table><thead><tr>'+cells.map(function(c){return '<th>'+c+'</th>';}).join('')+'</tr></thead><tbody>');inTable=true;}
      else{out.push('<tr>'+cells.map(function(c){return '<td>'+c+'</td>';}).join('')+'</tr>');}
      continue;
    }
    close();
    var m;
    if((m=l.match(/^(#{1,3})\\s+(.+)$/))){out.push('<h'+m[1].length+'>'+inline(m[2])+'</h'+m[1].length+'>');}
    else if((m=l.match(/^\\s*[-*]\\s+(.+)$/))){if(!inList){out.push('<ul>');inList=true;}out.push('<li>'+inline(m[1])+'</li>');}
    else if(l.trim()===''){/* gap */}
    else{out.push('<p>'+inline(l)+'</p>');}
  }
  if(inCode)out.push('</code></pre>');
  close();
  return out.join('');
}

function pickDefaultBrainTab(br){
  if(!br)return;
  if(br.mode==='superpowers'){state.brainTab='plan';return;}
  if(state.brainTab==='journals'&&(!br.journals||!br.journals.length)){
    if(br.docs&&br.docs.length)state.brainTab='docs';
    else state.brainTab='plan';
  }
}

function sidebar(){
  var nav=byId('projects');nav.textContent='';
  var base=agentRows(),ns=projectNames(),bRepos=brainRepos(),pq=state.pq.trim().toLowerCase();
  var usdByProj={},callsByProj={};
  base.forEach(function(r){usdByProj[r.p]=(usdByProj[r.p]||0)+r.usd;callsByProj[r.p]=(callsByProj[r.p]||0)+r.c;});
  var totalUsd=total(base,function(r){return r.usd;});

  var allBtn=h('button','nav-item'+(state.project===''?' on':''));allBtn.type='button';
  allBtn.append(h('span','name','All projects'),h('span','n',allRows.length?money(totalUsd):String(bRepos.length)+' repos'));
  allBtn.onclick=function(){state.project='';state.hidden={};state.selectedId='';render();};
  nav.append(allBtn);

  var covered={};
  bRepos.forEach(function(br){
    covered[br.name.toLowerCase()]=1;
    if(br.usageKey)covered[br.usageKey.toLowerCase()]=1;
  });

  function renderBrainGroup(label,list,tagText,tagClass){
    var shown=list.filter(function(br){return !pq||br.name.toLowerCase().indexOf(pq)>=0||(br.usageKey&&br.usageKey.toLowerCase().indexOf(pq)>=0);});
    if(!shown.length)return;
    nav.append(h('div','side-label',label+' ('+shown.length+')'));
    shown.forEach(function(br){
      var uRows=base.filter(function(r){return r.p.toLowerCase()===br.name.toLowerCase()||(br.usageKey&&r.p===br.usageKey);});
      var uUsd=total(uRows,function(r){return r.usd;});
      var uCalls=total(uRows,function(r){return r.c;});
      var b=h('button','nav-item'+(state.project===br.name?' on':''));b.type='button';b.title=br.name+(br.usageKey&&br.usageKey!==br.name?' ('+br.usageKey+')':'');
      var d=h('span','dot');d.style.setProperty('--c',colorOf(br.name));
      b.append(d,h('span','name',br.name),h('span',tagClass,tagText),h('span','n',uUsd>0?money(uUsd):uCalls>0?tok(uCalls)+'c':'—'));
      b.onclick=function(){state.project=br.name;state.hidden={};state.selectedId='';pickDefaultBrainTab(br);render();};
      nav.append(b);
    });
  }

  renderBrainGroup('Project Brain',bRepos.filter(function(r){return r.mode!=='docs'&&r.mode!=='superpowers';}),'BRAIN','brain-tag');
  renderBrainGroup('Superpowers',bRepos.filter(function(r){return r.mode==='superpowers';}),'SUPER','super-tag');
  renderBrainGroup('Repo Docs',bRepos.filter(function(r){return r.mode==='docs';}),'DOCS','docs-tag');

  var otherUsage=ns.filter(function(n){return !covered[n.toLowerCase()]&&(!pq||n.toLowerCase().indexOf(pq)>=0);});
  if(otherUsage.length){
    nav.append(h('div','side-label','Usage Only ('+otherUsage.length+')'));
    otherUsage.forEach(function(p){
      var b=h('button','nav-item'+(state.project===p?' on':''));b.type='button';b.title=p;
      var d=h('span','dot');d.style.setProperty('--c',colorOf(p));
      var u=usdByProj[p]||0,c=callsByProj[p]||0;
      b.append(d,h('span','name',p),h('span','n',u>0?money(u):tok(c)+'c'));
      b.onclick=function(){state.project=p;state.hidden={};state.selectedId='';render();};
      nav.append(b);
    });
  }
}

function header(){
  var is1d=state.period===1;
  var list=is1d?scopeHourly():scope(),ag=state.agent||'All Agents',name=state.project||'All projects',f=firstDay(scope()),calls=total(list,function(r){return r.c;});
  var bCount=brainRepos().reduce(function(a,r){return a+(r.docs?r.docs.length:(r.journals.length+r.decisions.length+r.bugs.length));},0);
  var badge=byId('brain-nav-count');if(badge)badge.textContent=bCount?String(bCount):'0';
  document.querySelectorAll('[data-view]').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-view')===state.view);});
  byId('crumb-text').textContent=ag+' / '+name;byId('title').textContent=name;
  var todayUsd=total(allRows.filter(function(r){return r.d===D.today;}),function(r){return r.usd;});
  document.title=(allRows.length?money(todayUsd)+' today · ':'')+'Workspace Brain'+(IS_LIVE?' (LIVE)':'');
  var msg=calls.toLocaleString('en-US')+' model calls'+(is1d?' today (24h)':f?' since '+shortDate(f)+', '+f.slice(0,4):'')+'. API-equivalent list prices (on a flat plan you pay your subscription).';
  if(D.unpriced&&D.unpriced.length)msg+=' Unpriced models ($0): '+D.unpriced.join(', ')+'.';
  byId('subtitle').textContent=msg;
}

function renderSplitStrip(){
  var el=byId('split-strip');
  var is1d=state.period===1;
  var baseAll=state.project?allRows.filter(function(r){return matchProjectRow(r,state.project);}):allRows;
  var list=is1d?(state.project?hourlyRows.filter(function(r){return matchProjectRow(r,state.project);}):hourlyRows):inDays(baseAll,days(span()));
  var ccUsd=total(list.filter(function(r){return r.ag==='Claude Code';}),function(r){return r.usd;});
  var agyUsd=total(list.filter(function(r){return r.ag==='Antigravity';}),function(r){return r.usd;});
  var cdxUsd=total(list.filter(function(r){return r.ag==='Codex';}),function(r){return r.usd;});
  var ccCalls=total(list.filter(function(r){return r.ag==='Claude Code';}),function(r){return r.c;});
  var agyCalls=total(list.filter(function(r){return r.ag==='Antigravity';}),function(r){return r.c;});
  var cdxCalls=total(list.filter(function(r){return r.ag==='Codex';}),function(r){return r.c;});
  var todayScope=total(baseAll.filter(function(r){return r.d===D.today;}),function(r){return r.usd;});
  var w7Scope=total(inDays(baseAll,days(7)),function(r){return r.usd;});
  var tot=ccUsd+agyUsd+cdxUsd;
  var totCalls=ccCalls+agyCalls+cdxCalls;
  if(tot<=0&&totCalls<=0){el.style.display='none';return;}
  el.style.display='flex';
  var ccPct=tot>0?(ccUsd/tot)*100:(totCalls>0?ccCalls/totCalls*100:0);
  var agyPct=tot>0?(agyUsd/tot)*100:(totCalls>0?agyCalls/totCalls*100:0);
  var cdxPct=tot>0?(cdxUsd/tot)*100:(totCalls>0?cdxCalls/totCalls*100:0);
  var ccShare=tot>0?fmtShare(ccUsd,tot):fmtShare(ccCalls,totCalls);
  var agyShare=tot>0?fmtShare(agyUsd,tot):fmtShare(agyCalls,totCalls);
  var cdxShare=tot>0?fmtShare(cdxUsd,tot):fmtShare(cdxCalls,totCalls);
  el.textContent='';
  var lbls=h('div','split-labels');
  var sumEl=h('span','split-item');
  sumEl.append(document.createTextNode('Today '),h('strong','num',money(todayScope)),document.createTextNode(' · 7d '),h('strong','num',money(w7Scope)));
  lbls.append(sumEl,h('span','split-sep'));
  var s1=h('span','split-item');var sw1=h('span','split-sw');sw1.style.background='#5fe08a';
  s1.append(sw1,document.createTextNode('Claude Code '),h('strong','num',money(ccUsd)),h('span','sub',' ('+ccShare+' · '+ccCalls.toLocaleString('en-US')+')'));
  var s2=h('span','split-item');var sw2=h('span','split-sw');sw2.style.background='#7c8cff';
  s2.append(sw2,document.createTextNode('Antigravity '),h('strong','num',money(agyUsd)),h('span','sub',' ('+agyShare+' · '+agyCalls.toLocaleString('en-US')+')'));
  lbls.append(s1,s2);
  if(cdxUsd>0||cdxCalls>0){
    var s3=h('span','split-item');var sw3=h('span','split-sw');sw3.style.background='#ffd166';
    s3.append(sw3,document.createTextNode('Codex '),h('strong','num',money(cdxUsd)),h('span','sub',' ('+cdxShare+' · '+cdxCalls.toLocaleString('en-US')+')'));
    lbls.append(s3);
  }
  var bw=h('div','split-bar-wrap'),tr=h('div','split-track');
  if(ccPct>0||ccCalls>0){var seg1=h('div','split-seg-cc');seg1.style.width=(ccPct>0?ccPct:2)+'%';seg1.style.minWidth='6px';tr.append(seg1);}
  if(agyPct>0||agyCalls>0){var seg2=h('div','split-seg-agy');seg2.style.width=(agyPct>0?agyPct:2)+'%';seg2.style.minWidth='6px';tr.append(seg2);}
  if(cdxPct>0||cdxCalls>0){var seg3=h('div','split-seg-cdx');seg3.style.width=(cdxPct>0?cdxPct:2)+'%';seg3.style.minWidth='6px';tr.append(seg3);}
  bw.append(tr);
  el.append(lbls,bw);
}

function renderMini(){
  var todayRows=allRows.filter(function(r){return r.d===D.today;});
  var todayUsd=total(todayRows,function(r){return r.usd;});
  var agyToday=total(todayRows.filter(function(r){return r.ag==='Antigravity';}),function(r){return r.usd;});
  var ccToday=total(todayRows.filter(function(r){return r.ag==='Claude Code';}),function(r){return r.usd;});
  var cdxToday=total(todayRows.filter(function(r){return r.ag==='Codex';}),function(r){return r.usd;});
  var last7Usd=total(inDays(allRows,days(7)),function(r){return r.usd;});
  var box=byId('mini-stats');box.textContent='';
  box.append(
    h('span','','Today '+money(todayUsd)),
    h('span','','Claude '+money(ccToday)),
    h('span','','AGY '+money(agyToday)),
    cdxToday>0?h('span','','Codex '+money(cdxToday)):document.createTextNode(''),
    h('span','','7d '+money(last7Usd)),
    h('span','sub','Updated '+String(D.generatedAt||'').slice(11,19)+'Z')
  );
}

function sparkline(values,i,k){
  var W=300,H=58,s=svg('svg',{viewBox:'0 0 300 58',preserveAspectRatio:'none','class':'spark','aria-hidden':'true'});
  var vals=values.length>14?avg(values,2):values,max=Math.max.apply(null,vals.concat([0]));
  if(max<=0)return s;
  var defs=svg('defs',{},s);gradient(defs,'kl'+i,W,0,[[0,k[1],1],[1,k[2],1]]);gradient(defs,'kf'+i,0,H,[[0,k[2],.38],[1,k[1],0]]);blur(defs,'kg'+i,5);
  var line=smooth(vals.map(function(v,j){return [j*W/Math.max(1,vals.length-1),H-6-v/max*(H-16)];}));
  svg('path',{d:line+'L'+W+','+H+'L0,'+H+'Z',fill:'url(#kf'+i+')'},s);
  svg('path',{d:line,fill:'none',stroke:'url(#kl'+i+')','stroke-width':2,filter:'url(#kg'+i+')','class':'glow-line','vector-effect':'non-scaling-stroke'},s);
  svg('path',{d:line,fill:'none',stroke:'url(#kl'+i+')','stroke-width':1.8,'vector-effect':'non-scaling-stroke'},s);
  return s;
}

function kpis(){
  var is1d=state.period===1;
  var list=is1d?scopeHourly():scope(),n=span(),keys=days(n),wrap=byId('kpis');wrap.textContent='';
  var cur=is1d?list:inDays(list,keys);
  var prev=is1d?inDays(scope(),[days(2)[0]]):(state.period?inDays(scope(),days(2*n).slice(0,n)):[]);
  var cacheShare=function(l){var t=total(l,rowTokens);return t>0?total(l,function(r){return r.cr;})/t*100:0;};
  var seriesFn=is1d?function(pick){return perHour(cur,pick);}:function(pick){return perDay(scope(),keys,pick);};
  var defs=[
    {k:KPI[0],label:'API-equivalent cost',val:money(total(cur,METRICS.cost.pick)),cur:total(cur,METRICS.cost.pick),prev:total(prev,METRICS.cost.pick),series:seriesFn(METRICS.cost.pick)},
    {k:KPI[1],label:'Total tokens',val:tok(total(cur,rowTokens)),cur:total(cur,rowTokens),prev:total(prev,rowTokens),series:seriesFn(rowTokens)},
    {k:KPI[2],label:'Model calls',val:total(cur,function(r){return r.c;}).toLocaleString('en-US'),cur:total(cur,function(r){return r.c;}),prev:total(prev,function(r){return r.c;}),series:seriesFn(function(r){return r.c;})},
    {k:KPI[3],label:'Cache read share',val:cacheShare(cur).toFixed(1)+'%',cur:cacheShare(cur),prev:cacheShare(prev),series:is1d?Array.from({length:24},function(_,hi){var hk=two(hi);return cacheShare(cur.filter(function(r){return r.h===hk;}));}):keys.map(function(dk){return cacheShare(cur.filter(function(r){return r.d===dk;}));})}
  ];
  defs.forEach(function(item,i){
    var card=h('div','card kpi'),val=h('div','kpi-value num',item.val);card.style.setProperty('--k',item.k[2]);
    if((is1d||state.period)&&item.prev>0){var pct=Math.round((item.cur-item.prev)/item.prev*100);val.append(h('span','delta '+(pct>=0?'up':'down'),(pct>=0?'↑':'↓')+Math.abs(pct)+'%'));}
    var note=is1d?(item.prev>0?'vs yesterday':'today 24h'):!state.period?'all time':item.prev>0?'vs previous '+n+' days':'last '+n+' days';
    card.append(h('div','kpi-label',item.label),val,h('div','kpi-note',note),sparkline(item.series,i,item.k));
    wrap.append(card);
  });
}

function chart(){
  var is1d=state.period===1;
  var list=is1d?scopeHourly():scope(),n=is1d?24:span(),keys=is1d?Array.from({length:24},function(_,i){return two(i);}):days(n);
  var M=METRICS[state.metric],box=byId('stream'),tip=byId('tip');tip.hidden=true;
  var W=Math.max(320,Math.round(box.getBoundingClientRect().width)||900),H=320,top=58,base=268;
  box.setAttribute('viewBox','0 0 '+W+' '+H);box.textContent='';
  var defs=svg('defs',{},box);blur(defs,'sglow',10);
  var ns=projectNames(),shown=ns.filter(function(p){return (!state.project||matchProjectRow({p:p},state.project))&&list.some(function(r){return r.p===p;});});
  var projects=shown.filter(function(p){return !state.hidden[p];});
  var cur=(is1d?list:inDays(list,keys)).filter(function(r){return !state.hidden[r.p];});
  byId('chart-sub').textContent=M.label+(is1d?', today (hourly 00:00–23:00)':state.period?', last '+n+' days':', all time');
  byId('chart-total').textContent=M.fmt(total(cur,M.pick));
  legend(shown);
  var x=function(i){return n>1?i*W/(n-1):W/2;};
  svg('line',{x1:0,x2:W,y1:base+20,y2:base+20,'class':'base'},box);
  for(var w=0,step=is1d?4:Math.max(1,Math.ceil(n/6));w<n;w+=step){
    svg('text',{x:x(w),y:H-6,'class':'axis','text-anchor':w?'middle':'start'},box).textContent=is1d?(keys[w]+':00'):shortDate(keys[w]);
  }
  var layers=projects.map(function(p){
    var sub=cur.filter(function(r){return r.p===p;});
    return is1d?perHour(sub,M.pick):perDay(sub,keys,M.pick);
  });
  var totals=keys.map(function(_,i){return layers.reduce(function(a,r){return a+r[i];},0);});
  var max=Math.max.apply(null,totals.concat([0]));
  if(max<=0){svg('text',{x:W/2,y:(top+base)/2,'text-anchor':'middle','class':'empty-chart'},box).textContent=is1d?'No usage recorded today yet':'No usage in this period';return;}
  var y=function(v){return base-v/max*(base-top);},acc=keys.map(function(){return 0;}),shapes=[];
  layers.forEach(function(r,li){
    var lower=acc,upper=acc.map(function(a,i){return a+r[i];}),c=colorOf(projects[li]);acc=upper;
    gradient(defs,'sf'+li,0,base,[[0,c,.95],[1,c,.55]]);
    var up=smooth(upper.map(function(v,i){return [x(i),y(v)];})),low=smooth(lower.map(function(v,i){return [x(i),y(v)];}).reverse());
    shapes.push({d:up+'L'+low.slice(1)+'Z',fill:'url(#sf'+li+')',top:up});
  });
  var last=shapes[shapes.length-1];
  svg('path',{d:last.top+'L'+W+','+base+'L0,'+base+'Z',fill:'#5fe08a',filter:'url(#sglow)','class':'glow'},box);
  shapes.forEach(function(s){svg('path',{d:s.d,fill:s.fill},box);});
  svg('path',{d:last.top,'class':'top-line','stroke-width':1.2},box);

  if(!is1d){
    var jDays={};
    var bList=state.project?(findBrainRepo(state.project)?[findBrainRepo(state.project)]:[]):brainRepos();
    bList.forEach(function(r){(r.journals||[]).forEach(function(j){if(j.date)jDays[j.date]=(jDays[j.date]||0)+1;});});
    keys.forEach(function(k,idx){
      if(jDays[k]){
        var px=x(idx),py=y(totals[idx]);
        svg('line',{x1:px,x2:px,y1:Math.max(12,py-16),y2:py,stroke:'#ffd166','stroke-opacity':.55,'stroke-dasharray':'2 2'},box);
        svg('circle',{cx:px,cy:Math.max(10,py-16),r:2.8,fill:'#ffd166'},box);
      }
    });
  }

  var hover=svg('line',{y1:top-12,y2:base,'class':'hover-line',visibility:'hidden'},box);
  box.onmousemove=function(e){
    var r=box.getBoundingClientRect(),i=Math.max(0,Math.min(n-1,Math.round((e.clientX-r.left)/r.width*(n-1))));
    hover.setAttribute('x1',x(i));hover.setAttribute('x2',x(i));hover.setAttribute('visibility','visible');
    tip.textContent='';tip.append(h('div','tip-date',is1d?(D.today+' '+keys[i]+':00'):shortDate(keys[i])),h('div','tip-value',M.fmt(totals[i])));
    tip.style.left=x(i)/W*r.width+'px';tip.style.top=y(totals[i])/H*r.height+'px';tip.hidden=false;
  };
  box.onmouseleave=function(){hover.setAttribute('visibility','hidden');tip.hidden=true;};
}

function legend(shown){
  var box=byId('legend');box.textContent='';if(shown.length<2)return;
  shown.forEach(function(p){
    var b=h('button','chip'),d=h('span','dot');b.type='button';b.setAttribute('aria-pressed',String(!state.hidden[p]));d.style.setProperty('--c',colorOf(p));
    b.append(d,document.createTextNode(p),h('span','x',state.hidden[p]?'+':'×'));
    b.onclick=function(){state.hidden[p]=!state.hidden[p];chart();card();};
    box.append(b);
  });
}

function renderBrainStrip(){
  var wrap=byId('brain-strip');wrap.textContent='';
  if(state.view!=='overview'){wrap.classList.add('view-hidden');return;}
  var repos=state.project?(findBrainRepo(state.project)?[findBrainRepo(state.project)]:[]):brainRepos();
  if(!repos.length){wrap.classList.add('view-hidden');return;}
  wrap.classList.remove('view-hidden');
  repos.forEach(function(r){
    var c=h('div','card bcard');
    var top=h('div','bcard-top');
    var title=h('div','split-item');
    var d=h('span','dot');d.style.setProperty('--c',colorOf(r.name));
    var docCnt=(r.docs?r.docs.length:(r.journals.length+r.decisions.length+r.bugs.length));
    var tagCls=r.mode==='docs'?'docs-tag':r.mode==='superpowers'?'super-tag':'brain-tag';
    var tagTxt=r.mode==='docs'?'DOCS':r.mode==='superpowers'?'SUPER':'BRAIN';
    title.append(d,h('strong','',r.name),h('span',tagCls,tagTxt));
    var btnTxt=r.mode==='docs'?'Inspect Docs ('+docCnt+') →':r.mode==='superpowers'?'Inspect Plan ('+docCnt+') →':'Inspect Brain →';
    var btn=h('button','btn',btnTxt);btn.type='button';
    btn.onclick=function(){state.project=r.name;state.view='brain';state.selectedId='';pickDefaultBrainTab(r);render();};
    top.append(title,btn);
    var meta=h('div','bcard-meta');
    meta.append(
      h('span','pill blue','Docs: '+docCnt),
      h('span','pill','Journals: '+r.journals.length),
      h('span','pill','ADRs/Specs: '+r.decisions.length),
      (r.plan&&(r.plan.openTotal||r.plan.doneTotal))?h('span','pill warn','Tasks: '+r.plan.doneTotal+'/'+(r.plan.openTotal+r.plan.doneTotal)):h('span','pill '+(r.status.assumptions.length?'bad':'ok'),'Assumptions: '+r.status.assumptions.length),
      h('span','pill',r.git.isGit?r.git.commits+' commits':'local')
    );
    c.append(top,meta);
    if(r.status.phase){var sub=h('div','sub',r.status.phase.slice(0,130)+(r.status.phase.length>130?'…':''));c.append(sub);}
    wrap.append(c);
  });
}

function groupRows(list,keyFn){
  var m={};
  list.forEach(function(r){
    var k=keyFn(r);if(!m[k])m[k]={key:k,c:0,in:0,out:0,cr:0,cw:0,usd:0};
    m[k].c+=r.c;m[k].in+=r.in;m[k].out+=r.out;m[k].cr+=r.cr;m[k].cw+=r.cw;m[k].usd+=r.usd;
  });
  return Object.keys(m).map(function(k){return m[k];});
}

function table(){
  var body=byId('rows'),q=state.q.trim().toLowerCase(),is1d=state.period===1;body.textContent='';
  var keys=days(span()),whoSource=agentWho();
  var dayTabBtn=document.querySelector('[data-tab="days"]');
  if(dayTabBtn)dayTabBtn.textContent=is1d?'By hour':'By day';
  var baseList=state.tab==='who'?inDays(state.project?whoSource.filter(function(r){return matchProjectRow(r,state.project);}):whoSource,is1d?[D.today]:keys):(is1d?scopeHourly():inDays(scope(),keys));
  var grouped=state.tab==='agents'?groupRows(baseList,function(r){return r.ag;}).sort(function(a,b){return b.usd-a.usd;})
    :state.tab==='projects'?groupRows(baseList,function(r){return r.p;}).sort(function(a,b){return b.usd-a.usd;})
    :state.tab==='models'?groupRows(baseList,function(r){return r.m;}).sort(function(a,b){return b.usd-a.usd;})
    :state.tab==='who'?groupRows(baseList,function(r){return r.who;}).sort(function(a,b){return b.usd-a.usd;})
    :groupRows(baseList,function(r){return is1d?(r.h+':00'):r.d;}).sort(function(a,b){return b.key.localeCompare(a.key);});
  var list=grouped.filter(function(x){return !q||x.key.toLowerCase().indexOf(q)>=0;});
  byId('count').textContent=String(list.length);
  byId('col-name').textContent=state.tab==='agents'?'Agent':state.tab==='projects'?'Project':state.tab==='models'?'Model':state.tab==='who'?'Who':is1d?'Hour':'Day';
  if(!list.length){var tr=h('tr'),td=h('td','empty','No matching records in this period.');td.colSpan=7;tr.append(td);body.append(tr);return;}
  var maxUsd=Math.max.apply(null,list.map(function(x){return x.usd;}))||1;
  list.forEach(function(x,idx){
    var tr=h('tr'),name=h('td','name'),bar=h('div','bar');
    var c=state.tab==='projects'?colorOf(x.key):PALETTE[idx%PALETTE.length];
    bar.style.setProperty('--c',c);bar.style.width=Math.max(4,x.usd/maxUsd*100)+'%';
    name.append(h('div','task',x.key),bar);
    tr.append(name,h('td','r num',x.c.toLocaleString('en-US')),h('td','r num',tok(x.in)),h('td','r num',tok(x.out)),h('td','r num',tok(x.cr)),h('td','r num',tok(x.cw)),h('td','r num',money(x.usd)));
    body.append(tr);
  });
}

var HEAT=[[0,[58,48,120]],[.4,[150,45,112]],[.65,[235,72,58]],[.85,[255,140,60]],[1,[255,214,102]]];
function heatColor(a){
  for(var i=1;i<HEAT.length;i++)if(a<=HEAT[i][0]){var lo=HEAT[i-1],hi=HEAT[i],t=(a-lo[0])/(hi[0]-lo[0]);return 'rgb('+lo[1].map(function(c,j){return Math.round(c+(hi[1][j]-c)*t);}).join(',')+')';}
  return 'rgb(255,214,102)';
}
function hex(cx,cy,r){var d='';for(var k=0;k<6;k++){var a=Math.PI/3*k-Math.PI/2;d+=(k?'L':'M')+(cx+r*Math.cos(a)).toFixed(1)+','+(cy+r*Math.sin(a)).toFixed(1);}return d+'Z';}

function heat(){
  var s=byId('heat'),list=scope(),keys=days(84),vals=perDay(list,keys,function(r){return r.usd;}),max=Math.max.apply(null,vals.concat([0]));
  var r=17,w=Math.sqrt(3)*r,left=44,top=r+2,firstDow=new Date(now-83*DAY).getDay(),cols=Math.ceil((84+firstDow)/7);s.textContent='';
  var jDays={};
  var bList=state.project?(findBrainRepo(state.project)?[findBrainRepo(state.project)]:[]):brainRepos();
  bList.forEach(function(rb){(rb.journals||[]).forEach(function(j){if(j.date)jDays[j.date]=(jDays[j.date]||0)+1;});});
  blur(svg('defs',{},s),'hglow',6);
  var cells=keys.map(function(k,i){var pos=i+firstDow,row=pos%7;return {k:k,v:vals[i],a:max?vals[i]/max:0,cx:left+Math.floor(pos/7)*w+(row%2?w/2:0),cy:top+row*r*1.5};});
  cells.forEach(function(c){if(c.a>.6)svg('path',{d:hex(c.cx,c.cy,r),fill:heatColor(c.a),filter:'url(#hglow)','class':'glow-cell'},s);});
  cells.forEach(function(c){
    var p=svg('path',c.v?{d:hex(c.cx,c.cy,r-2),fill:heatColor(c.a)}:{d:hex(c.cx,c.cy,r-2),'class':'cell-empty'},s);
    if(jDays[c.k]){p.setAttribute('stroke','#ffd166');p.setAttribute('stroke-width','1.25');}
    svg('title',{},p).textContent=shortDate(c.k)+': '+money(c.v)+(jDays[c.k]?' · '+jDays[c.k]+' journal':'');
  });
  ['Mon','Wed','Fri'].forEach(function(d,i){svg('text',{x:0,y:top+(1+2*i)*r*1.5+4,'class':'day'},s).textContent=d;});
  var right=left+cols*w+w/2,ly=top+6*r*1.5+r+20,end=right-40;
  svg('text',{x:end-4*15-14,y:ly+4,'text-anchor':'end','class':'day'},s).textContent='Less';
  [.1,.3,.55,.8,1].forEach(function(a,i){svg('path',{d:hex(end-(4-i)*15,ly,6.5),fill:heatColor(a)},s);});
  svg('text',{x:right,y:ly+4,'text-anchor':'end','class':'day'},s).textContent='More';
  s.setAttribute('viewBox','0 0 '+Math.ceil(right+2)+' '+Math.ceil(ly+10));
  var active=vals.filter(function(v){return v>0;}).length,run=0,longest=0,streak=0;
  vals.forEach(function(v){run=v>0?run+1:0;longest=Math.max(longest,run);});
  for(var j=vals[83]>0?83:82;j>=0&&vals[j]>0;j--)streak++;
  byId('h-active').textContent=String(active);
  var share=byId('h-active-sub');share.textContent='';share.append(h('b','',Math.round(active/84*100)+'%'),document.createTextNode('of the last 84 days'));
  byId('h-streak').textContent=streak+(streak===1?' day':' days');
  byId('h-streak-sub').textContent='longest '+longest+(longest===1?' day':' days');
  var cur=state.period===1?scopeHourly():inDays(list,days(span())),byDay={};cur.forEach(function(r){var dk=r.d||D.today;byDay[dk]=(byDay[dk]||0)+r.usd;});
  var busiest=Object.keys(byDay).sort(function(a,b){return byDay[b]-byDay[a];})[0];
  var ccUsd=total(cur.filter(function(r){return r.ag==='Claude Code';}),function(r){return r.usd;});
  var agyUsd=total(cur.filter(function(r){return r.ag==='Antigravity';}),function(r){return r.usd;});
  var cdxUsd=total(cur.filter(function(r){return r.ag==='Codex';}),function(r){return r.usd;});
  var facts=byId('facts');facts.textContent='';
  [['Busiest day',busiest?shortDate(busiest)+' · '+money(byDay[busiest]):'–'],
   ['Today',money(total(list.filter(function(r){return r.d===D.today;}),function(r){return r.usd;}))],
   ['Claude / AGY / Codex',money(ccUsd)+' / '+money(agyUsd)+' / '+money(cdxUsd)],
   ['Top model',groupRows(cur,function(r){return r.m;}).sort(function(a,b){return b.usd-a.usd;})[0]?.key||'–']].forEach(function(f){
    var r=h('div','fact');r.append(h('span','',f[0]),h('span','num',f[1]));facts.append(r);
  });
}

function renderBrainExplorer(){
  var wrap=byId('brain-view');
  if(state.view!=='brain'){wrap.classList.add('view-hidden');return;}
  wrap.classList.remove('view-hidden');
  var repos=state.project?(findBrainRepo(state.project)?[findBrainRepo(state.project)]:[]):brainRepos();
  var listEl=byId('brain-list'),readerEl=byId('brain-reader'),cntEl=byId('brain-count');
  var prevScroll=readerEl.scrollTop;
  listEl.textContent='';
  document.querySelectorAll('[data-btab]').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-btab')===state.brainTab);});

  if(!repos.length){
    cntEl.textContent='0';
    var emptyCard=h('div','sub');
    emptyCard.textContent=(state.project?'"'+state.project+'" does not have Project Brain docs initialized on disk yet. ':'No Project Brain repositories loaded. ');
    if(state.project&&brainRepos().length){
      var resetBtn=h('button','btn','Show all Brain repos');resetBtn.type='button';resetBtn.style.marginTop='10px';
      resetBtn.onclick=function(){state.project='';state.selectedId='';render();};
      listEl.append(emptyCard,resetBtn);
    }else{
      listEl.append(emptyCard);
    }
    readerEl.innerHTML='<p class="sub">Initialize Project Brain in any repo with <code>install.ps1 -Templates .</code> or select a repository in the sidebar.</p>';
    return;
  }

  function brainItems(key){
    var out=[];
    repos.forEach(function(r){(r[key]||[]).forEach(function(it){out.push(Object.assign({_repo:r.name},it));});});
    return out;
  }
  var items=[],titleOf,metaOf,badgeOf;
  if(state.brainTab==='docs'){
    items=brainItems('docs');
    titleOf=function(x){return x.title||x.file;};
    metaOf=function(x){return x.file;};
    badgeOf=function(x){return [x.category||'doc',x.category==='plan'?'warn':x.category==='journal'?'ok':'blue'];};
  }else if(state.brainTab==='journals'){
    items=brainItems('journals');
    titleOf=function(x){return x.date+' — '+x.title;};
    metaOf=function(x){return 'seen:'+x.evidence.seen+' · tested:'+x.evidence.tested+' · read:'+x.evidence.read;};
    badgeOf=function(x){return [x.sections.length+' sec','ok'];};
  }else if(state.brainTab==='decisions'){
    items=brainItems('decisions');
    titleOf=function(x){return x.number+': '+x.title;};
    metaOf=function(x){return x.date||'ADR / Spec';};
    badgeOf=function(x){return [x.superseded?'Superseded':'Accepted',x.superseded?'warn':'ok'];};
  }else if(state.brainTab==='bugs'){
    items=brainItems('bugs');
    titleOf=function(x){return x.number+': '+x.title;};
    metaOf=function(x){return x.fixed||'Recorded';};
    badgeOf=function(x){return [x.guardedBy?'Guarded':'Needs test',x.guardedBy?'ok':'bad'];};
  }else if(state.brainTab==='plan'){
    repos.forEach(function(r){
      if(r.status.exists)items.push({_repo:r.name,id:'STATUS.md',raw:r.status.raw,meta:'Assumptions: '+r.status.assumptions.length,badge:r.status.assumptions.length?['Verify','warn']:['Clean','ok']});
      Object.keys(r.plan.docs||{}).forEach(function(k){
        var d=r.plan.docs[k];
        if(d.exists)items.push({_repo:r.name,id:k,raw:d.raw,meta:'open:'+d.counts.open+' · done:'+d.counts.done,badge:[d.counts.open+' open',d.counts.open?'warn':'ok']});
      });
      (r.plan.extra||[]).forEach(function(ex){
        items.push({_repo:r.name,id:ex.file,raw:ex.raw,meta:'open:'+ex.counts.open+' · done:'+ex.counts.done,badge:[ex.counts.open?ex.counts.open+' open':'plan',ex.counts.open?'warn':'ok']});
      });
    });
    titleOf=function(x){return x.id;};metaOf=function(x){return x.meta;};badgeOf=function(x){return x.badge;};
  }else{
    repos.forEach(function(r){if(r.glossary.exists)items.push({_repo:r.name,id:'GLOSSARY.md',raw:r.glossary.raw,meta:r.glossary.terms+' terms',badge:[r.glossary.terms+' terms','blue']});});
    titleOf=function(x){return x.id;};metaOf=function(x){return x.meta;};badgeOf=function(x){return x.badge;};
  }

  var q=state.bq.trim().toLowerCase();
  var filtered=items.filter(function(it){return !q||(titleOf(it)+' '+(it.raw||'')+' '+it._repo).toLowerCase().indexOf(q)>=0;});
  cntEl.textContent=String(filtered.length);
  if(!filtered.length){listEl.append(h('div','sub','No matching records.'));readerEl.innerHTML='<p class="sub">No records match the current filter.</p>';return;}
  var active=filtered.find(function(x){return (x._repo+':'+x.id)===state.selectedId;})||filtered[0];
  filtered.forEach(function(it){
    var key=it._repo+':'+it.id;
    var row=h('button','brain-row'+(active&&key===(active._repo+':'+active.id)?' on':''));row.type='button';
    var top=h('div','bcard-top');
    var bg=badgeOf(it);
    top.append(h('strong','',titleOf(it)),h('span','pill '+bg[1],bg[0]));
    row.append(top,h('div','sub',it._repo+' · '+metaOf(it)));
    row.onclick=function(){state.selectedId=key;renderBrainExplorer();readerEl.scrollTop=0;};
    listEl.append(row);
  });
  readerEl.innerHTML=active?mdToHtml(active.raw):'';
  if(active&&(active._repo+':'+active.id)===state.selectedId)readerEl.scrollTop=prevScroll;
}

function card(){
  var is1d=state.period===1;
  var n=is1d?24:span(),keys=is1d?Array.from({length:24},function(_,i){return two(i);}):days(n);
  var cur=(is1d?scopeHourly():inDays(scope(),keys)).filter(function(r){return !state.hidden[r.p];});
  var projects=projectNames().filter(function(p){return cur.some(function(r){return r.p===p;});});
  byId('c-scope').textContent=(state.agent||'All Agents')+' · '+(state.project||projects.length+' projects')+' · '+(is1d?'today (24h)':state.period?'last '+n+' days':'all time');
  byId('c-cost').textContent=money(total(cur,function(r){return r.usd;}));
  byId('c-tokens').textContent=tok(total(cur,rowTokens));
  byId('c-calls').textContent=total(cur,function(r){return r.c;}).toLocaleString('en-US');
  var crPct=total(cur,rowTokens)>0?(total(cur,function(r){return r.cr;})/total(cur,rowTokens)*100).toFixed(1)+'%':'0%';
  byId('c-cache').textContent=crPct;
  var g=byId('c-stream'),W=1200,base=600,topY=380;g.textContent='';
  var layers=projects.map(function(p){var sub=cur.filter(function(r){return r.p===p;});return is1d?perHour(sub,function(r){return r.usd;}):perDay(sub,keys,function(r){return r.usd;});});
  var totals=keys.map(function(_,i){return layers.reduce(function(a,r){return a+r[i];},0);}),max=Math.max.apply(null,totals.concat([0]));
  if(max<=0)return;
  var x=function(i){return n>1?i*W/(n-1):W/2;},y=function(v){return base-v/max*(base-topY);},acc=keys.map(function(){return 0;}),shapes=[];
  layers.forEach(function(r,li){var lower=acc,upper=acc.map(function(a,i){return a+r[i];});acc=upper;shapes.push({d:smooth(upper.map(function(v,i){return [x(i),y(v)];}))+'L'+smooth(lower.map(function(v,i){return [x(i),y(v)];}).reverse()).slice(1)+'Z',c:colorOf(projects[li])});});
  shapes.forEach(function(s){svg('path',{d:s.d,fill:s.c,'fill-opacity':.72},g);});
}

function render(){
  sidebar();header();renderMini();
  var teleWrap=byId('telemetry-view');
  if(state.view==='brain'){
    teleWrap.classList.add('view-hidden');
  }else{
    teleWrap.classList.remove('view-hidden');
    renderSplitStrip();kpis();chart();renderBrainStrip();table();heat();card();
  }
  renderBrainExplorer();
}
function download(blob,name){var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();}
function cardText(){return new XMLSerializer().serializeToString(byId('card'));}
function saveSvg(){download(new Blob([cardText()],{type:'image/svg+xml'}),'ai-usage-card.svg');}
function savePng(){
  var img=new Image();
  img.onload=function(){try{var c=document.createElement('canvas');c.width=1200;c.height=630;c.getContext('2d').drawImage(img,0,0);c.toBlob(function(b){b?download(b,'ai-usage-card.png'):saveSvg();});}catch{saveSvg();}};
  img.onerror=saveSvg;img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(cardText());
}
function setMini(on){document.body.classList.toggle('mini-mode',on);}
if(new URLSearchParams(location.search).get('mini')==='1')setMini(true);
byId('mini-btn').onclick=function(){setMini(true);};
byId('expand-btn').onclick=function(){if(location.search)try{history.replaceState(null,'','/');}catch{}setMini(false);render();};
byId('q').addEventListener('input',function(e){state.q=e.target.value;table();});
byId('bq').addEventListener('input',function(e){state.bq=e.target.value;renderBrainExplorer();});
byId('proj-filter').addEventListener('input',function(e){state.pq=e.target.value;sidebar();});
var cmdkIdx=0,cmdkMatches=[];
function cmdkPool(){
  var pool=[];
  pool.push({kind:'ACTION',title:'Switch to Overview',sub:'Telemetry + Brain summary',run:function(){state.view='overview';render();}});
  pool.push({kind:'ACTION',title:'Switch to Telemetry',sub:'Focused streamgraph & cost tables',run:function(){state.view='telemetry';render();}});
  pool.push({kind:'ACTION',title:'Switch to Brain & Docs',sub:'Inspect markdown memory & plans',run:function(){state.view='brain';render();}});
  pool.push({kind:'ACTION',title:'All projects',sub:'Reset project filter',run:function(){state.project='';state.selectedId='';render();}});
  pool.push({kind:'ACTION',title:'Toggle Theme',sub:'Cycle dark / light / system',run:function(){byId('theme').click();}});
  brainRepos().forEach(function(r){
    pool.push({kind:r.mode==='docs'?'DOCS':r.mode==='superpowers'?'SUPER':'BRAIN',title:r.name,sub:(r.docs?r.docs.length:0)+' doc(s) · Open memory',run:function(){state.project=r.name;state.view='brain';state.selectedId='';pickDefaultBrainTab(r);render();}});
    (r.docs||[]).forEach(function(d){
      pool.push({kind:(d.category||'DOC').toUpperCase(),title:d.title||d.file,sub:r.name+' · '+d.file,run:function(){state.project=r.name;state.view='brain';state.brainTab='docs';state.selectedId=r.name+':'+d.id;render();}});
    });
  });
  var bMap={};brainRepos().forEach(function(r){bMap[r.name.toLowerCase()]=1;if(r.usageKey)bMap[r.usageKey.toLowerCase()]=1;});
  projectNames().forEach(function(p){
    if(!bMap[p.toLowerCase()])pool.push({kind:'USAGE',title:p,sub:'Filter telemetry to '+p,run:function(){state.project=p;state.view='telemetry';render();}});
  });
  return pool;
}
function renderCmdk(){
  var q=byId('cmdk-q').value.trim().toLowerCase(),list=byId('cmdk-list');list.textContent='';
  cmdkMatches=cmdkPool().filter(function(it){return !q||(it.title+' '+it.sub+' '+it.kind).toLowerCase().indexOf(q)>=0;}).slice(0,24);
  if(cmdkIdx>=cmdkMatches.length)cmdkIdx=Math.max(0,cmdkMatches.length-1);
  if(!cmdkMatches.length){list.append(h('div','sub','No matches found.'));return;}
  cmdkMatches.forEach(function(it,i){
    var b=h('button','cmdk-item'+(i===cmdkIdx?' on':''));b.type='button';
    var left=h('div','');left.style.minWidth='0';
    left.append(h('div','',it.title),h('div','cmdk-sub',it.sub));
    b.append(left,h('span','pill blue',it.kind));
    b.onclick=function(){byId('cmdk').close();it.run();};
    list.append(b);
  });
}
function openCmdk(){cmdkIdx=0;byId('cmdk-q').value='';renderCmdk();byId('cmdk').showModal();byId('cmdk-q').focus();}
byId('cmdk-btn').onclick=openCmdk;
byId('cmdk-close').onclick=function(){byId('cmdk').close();};
byId('cmdk-q').addEventListener('input',function(){cmdkIdx=0;renderCmdk();});
byId('cmdk-q').addEventListener('keydown',function(e){
  if(e.key==='ArrowDown'){e.preventDefault();if(cmdkMatches.length){cmdkIdx=(cmdkIdx+1)%cmdkMatches.length;renderCmdk();}}
  else if(e.key==='ArrowUp'){e.preventDefault();if(cmdkMatches.length){cmdkIdx=(cmdkIdx-1+cmdkMatches.length)%cmdkMatches.length;renderCmdk();}}
  else if(e.key==='Enter'&&cmdkMatches[cmdkIdx]){e.preventDefault();var fn=cmdkMatches[cmdkIdx].run;byId('cmdk').close();fn();}
  else if(e.key==='Escape'){e.preventDefault();byId('cmdk').close();}
});
document.addEventListener('keydown',function(e){
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(byId('cmdk').open)byId('cmdk').close();else openCmdk();}
  else if(e.key==='Escape'&&byId('cmdk').open){byId('cmdk').close();}
});
document.querySelectorAll('[data-view]').forEach(function(b){b.onclick=function(){state.view=b.getAttribute('data-view');if(state.view==='brain'&&state.project)pickDefaultBrainTab(findBrainRepo(state.project));render();};});
document.querySelectorAll('[data-btab]').forEach(function(b){b.onclick=function(){state.brainTab=b.getAttribute('data-btab');state.selectedId='';renderBrainExplorer();};});
document.querySelectorAll('[data-agent]').forEach(function(b){b.onclick=function(){state.agent=b.getAttribute('data-agent');state.hidden={};document.querySelectorAll('[data-agent]').forEach(function(x){x.classList.toggle('on',x===b);});render();};});
document.querySelectorAll('[data-metric]').forEach(function(b){b.onclick=function(){state.metric=b.getAttribute('data-metric');document.querySelectorAll('[data-metric]').forEach(function(x){x.classList.toggle('on',x===b);});chart();};});
document.querySelectorAll('[data-period]').forEach(function(b){b.onclick=function(){state.period=+b.getAttribute('data-period');document.querySelectorAll('[data-period]').forEach(function(x){x.classList.toggle('on',x===b);});render();};});
document.querySelectorAll('[data-tab]').forEach(function(b){b.onclick=function(){state.tab=b.getAttribute('data-tab');document.querySelectorAll('[data-tab]').forEach(function(x){x.classList.toggle('on',x===b);});table();};});
var rz;window.addEventListener('resize',function(){clearTimeout(rz);rz=setTimeout(function(){if(state.view!=='brain')chart();},120);});
byId('share').onclick=function(){byId('share-dialog').showModal();};
byId('share-close').onclick=function(){byId('share-dialog').close();};
byId('save-png').onclick=savePng;byId('save-svg').onclick=saveSvg;
var THEMES=['dark','light','system'];
function applyTheme(c){document.documentElement.setAttribute('data-theme',c);var b=byId('theme'),nx=THEMES[(THEMES.indexOf(c)+1)%3];b.setAttribute('data-choice',c);b.title='Theme: '+c+' (next: '+nx+')';}
var saved='dark';try{saved=localStorage.getItem('ai-usage-theme')||'dark';}catch{}
applyTheme(THEMES.indexOf(saved)>=0?saved:'dark');
byId('theme').onclick=function(){var nx=THEMES[(THEMES.indexOf(byId('theme').getAttribute('data-choice'))+1)%3];applyTheme(nx);try{localStorage.setItem('ai-usage-theme',nx);}catch{}};
if(IS_LIVE&&typeof EventSource!=='undefined'){
  var es=new EventSource('/events');
  es.onmessage=function(ev){
    try{var next=JSON.parse(ev.data);if(next&&next.rows){D=Object.assign({},D,next);allRows=D.rows||[];hourlyRows=D.hourlyToday||[];allWho=D.whoRows||[];now=Date.parse(D.generatedAt)||now;render();}}catch{}
  };
  es.addEventListener('brain',function(ev){
    try{
      var pkt=JSON.parse(ev.data);
      if(pkt&&pkt.usage){D=Object.assign({},D,pkt.usage);allRows=D.rows||[];hourlyRows=D.hourlyToday||[];allWho=D.whoRows||[];now=Date.parse(D.generatedAt)||now;}
      if(pkt&&pkt.brain){brainData=pkt.brain;}
      render();
    }catch{}
  });
}
render();
})();`;

  const embedded = Object.assign({}, payload, brain ? { brain } : {});
  const safeJson = JSON.stringify(embedded).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const THEME_BTN = '<button type="button" class="theme" id="theme" data-choice="dark" aria-label="Switch theme"><svg class="i-system" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg><svg class="i-light" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="i-dark" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>';
  const CARD_SVG = `<svg id="card" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" font-family="Inter,-apple-system,sans-serif"><rect width="1200" height="630" fill="#070707"/><g id="c-stream"></g><rect y="600" width="1200" height="30" fill="#070707"/><text x="72" y="96" font-family="${MONO}" font-size="28" font-weight="600" fill="#f3f2ee">ai usage board</text><text id="c-scope" x="1128" y="96" text-anchor="end" font-size="20" fill="#8d8b84"></text><text x="72" y="196" font-size="22" fill="#8d8b84">API-equivalent</text><text id="c-cost" x="66" y="292" font-family="${MONO}" font-size="104" font-weight="600" letter-spacing="-4" fill="#f3f2ee"></text><text x="760" y="172" font-size="20" fill="#8d8b84">Tokens</text><text id="c-tokens" x="1128" y="172" text-anchor="end" font-family="${MONO}" font-size="30" fill="#f3f2ee"></text><text x="760" y="228" font-size="20" fill="#8d8b84">Model Calls</text><text id="c-calls" x="1128" y="228" text-anchor="end" font-family="${MONO}" font-size="30" fill="#f3f2ee"></text><text x="760" y="284" font-size="20" fill="#8d8b84">Cache Read Share</text><text id="c-cache" x="1128" y="284" text-anchor="end" font-family="${MONO}" font-size="30" fill="#5fe08a"></text></svg>`;
  const LIVE_BADGE = live ? '<span class="live-pill"><span class="live-dot"></span>LIVE</span>' : '';

  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" type="image/svg+xml" href="${FAVICON_URI}"><title>Workspace Brain + AI Usage${live ? ' (LIVE)' : ''} — Claude · AGY · Codex</title><style>${CSS}</style></head><body>
<div class="mini-bar" id="mini-bar">
  <div class="mini-stats">${LIVE_BADGE}<span id="mini-stats"></span></div>
  <button type="button" class="btn" id="expand-btn">Expand</button>
</div>
<div class="app">
<aside class="side">
  <div class="brand">${LOGO_SVG}<span>workspace brain</span></div>
  <label class="side-filter"><input id="proj-filter" type="search" placeholder="Filter projects..."></label>
  <nav id="projects"></nav>
  <div class="side-foot"><div class="foot-text">Claude · AGY · Codex<br>${payload.today}</div><span class="foot-sep"></span>${THEME_BTN}</div>
</aside>
<main>
  <div class="top">
    <div><div class="crumb">${LIVE_BADGE}<span>Workspace / <b id="crumb-text"></b></span></div><h1 id="title"></h1><p id="subtitle"></p></div>
    <div class="actions">
      <div class="act-row">
        <div class="seg" role="group" aria-label="View">
          <button type="button" data-view="overview" class="on">Overview</button>
          <button type="button" data-view="telemetry">Telemetry</button>
          <button type="button" data-view="brain">Brain &amp; Docs <span class="num" id="brain-nav-count" style="opacity:.7">0</span></button>
        </div>
        <button type="button" class="btn" id="cmdk-btn">Jump<span class="kbd">Ctrl+K</span></button>
      </div>
      <div class="act-row">
        <div class="seg" role="group" aria-label="Agent">
          <button type="button" data-agent="" class="on">All</button>
          <button type="button" data-agent="Claude Code">Claude Code</button>
          <button type="button" data-agent="Antigravity">Antigravity</button>
          <button type="button" data-agent="Codex">Codex</button>
        </div>
        <div class="seg" role="group" aria-label="Period">
          <button type="button" data-period="1">1d</button>
          <button type="button" data-period="7">7d</button>
          <button type="button" data-period="30" class="on">30d</button>
          <button type="button" data-period="90">90d</button>
          <button type="button" data-period="0">All</button>
        </div>
        <button type="button" class="btn" id="mini-btn">Mini</button>
        <button type="button" class="btn" id="share">Share</button>
      </div>
    </div>
  </div>
  <div id="telemetry-view">
    <div class="split-strip" id="split-strip"></div>
    <section class="kpis" id="kpis"></section>
    <section class="card chart-card">
      <div class="chart-head">
        <div><div class="label" id="chart-sub"></div><div class="big num" id="chart-total"></div></div>
        <div class="seg" role="group" aria-label="Metric">
          <button type="button" data-metric="cost" class="on">Cost</button>
          <button type="button" data-metric="tokens">Tokens</button>
          <button type="button" data-metric="calls">Calls</button>
        </div>
      </div>
      <div class="chart-wrap"><svg id="stream"></svg><div class="tip" id="tip" hidden></div></div>
      <div class="legend" id="legend"></div>
    </section>
    <section class="brain-strip view-hidden" id="brain-strip"></section>
    <section class="grid2">
      <div class="card list">
        <div class="list-head">
          <div class="tabs">
            <button type="button" class="tab on" data-tab="projects">By project</button>
            <button type="button" class="tab" data-tab="agents">By agent</button>
            <button type="button" class="tab" data-tab="models">By model</button>
            <button type="button" class="tab" data-tab="who">Main vs Sub-agents</button>
            <button type="button" class="tab" data-tab="days">By day</button>
            <span class="sub num" id="count" style="align-self:center;margin-left:4px"></span>
          </div>
          <label class="search"><input id="q" type="search" placeholder="Filter..."></label>
        </div>
        <div class="table-wrap"><table><thead><tr><th id="col-name">Project</th><th class="r">Calls</th><th class="r">Input</th><th class="r">Output</th><th class="r">Cache read</th><th class="r">Cache write</th><th class="r">Cost</th></tr></thead><tbody id="rows"></tbody></table></div>
      </div>
      <div class="card heat">
        <h2 style="margin:0;font-size:15px">12-week activity</h2>
        <div class="sub">Daily API-equivalent spend</div>
        <svg id="heat"></svg>
        <div class="heroes">
          <div><div class="hero-label">Active days</div><div class="hero-value num" id="h-active"></div><div class="hero-sub" id="h-active-sub"></div></div>
          <div><div class="hero-label">Current streak</div><div class="hero-value num" id="h-streak"></div><div class="hero-sub" id="h-streak-sub"></div></div>
        </div>
        <div id="facts"></div>
      </div>
    </section>
  </div>
  <div id="brain-view" class="view-hidden">
    <div class="card brain-panel" style="margin-bottom:14px">
      <div class="list-head" style="padding:0">
        <div class="tabs">
          <button type="button" class="tab on" data-btab="journals">Journals</button>
          <button type="button" class="tab" data-btab="decisions">Decisions (ADR)</button>
          <button type="button" class="tab" data-btab="bugs">Bugs</button>
          <button type="button" class="tab" data-btab="plan">Plan &amp; Status</button>
          <button type="button" class="tab" data-btab="docs">All Docs</button>
          <button type="button" class="tab" data-btab="glossary">Glossary</button>
          <span class="sub num" id="brain-count" style="align-self:center;margin-left:4px">0</span>
        </div>
        <label class="search"><input id="bq" type="search" placeholder="Search memory..."></label>
      </div>
    </div>
    <section class="brain-layout">
      <div class="card brain-panel"><div class="brain-list" id="brain-list"></div></div>
      <div class="card reader" id="brain-reader"></div>
    </section>
  </div>
</main>
</div>
<dialog id="cmdk"><div class="cmdk-top"><input id="cmdk-q" type="search" placeholder="Jump to project, doc, ADR, journal, or view..."><button type="button" class="btn" id="cmdk-close">Esc</button></div><div class="cmdk-list" id="cmdk-list"></div></dialog>
<dialog id="share-dialog"><div class="dlg-head"><strong>Share summary card</strong><div class="dlg-actions"><button type="button" class="btn" id="save-png">Save PNG</button><button type="button" class="btn" id="save-svg">Save SVG</button><button type="button" class="btn" id="share-close">Close</button></div></div><div class="dlg-body">${CARD_SVG}</div></dialog>
<script id="usage-data" type="application/json">${safeJson}</script>
<script>${CLIENT_JS}</script>
</body></html>`;
}

function parseOutDir(argv) {
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--out-dir' || argv[i] === '-o') && i + 1 < argv.length) {
      return resolve(argv[i + 1]);
    }
  }
  return HERE;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outDir = parseOutDir(process.argv.slice(2));
  const { payload, summary, csvText, stats } = await collectUsage();
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'usage-report.csv'), csvText, 'utf8');
  writeFileSync(join(outDir, 'usage-summary.json'), JSON.stringify(summary), 'utf8');
  writeFileSync(join(outDir, 'usage-report.html'), renderDashboardHtml(payload, { live: false }), 'utf8');
  console.log(
    `days ${stats.daysCount} | Claude Code: ${stats.ccCalls} ($${stats.ccUsd.toFixed(2)}) | Antigravity: ${stats.agyCalls} ($${stats.agyUsd.toFixed(2)}) | Codex: ${stats.codexCalls} ($${stats.codexUsd.toFixed(2)}) | Combined: ${stats.totalCalls} ($${stats.totalUsd.toFixed(2)})`
  );
}
