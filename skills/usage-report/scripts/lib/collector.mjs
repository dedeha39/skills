// Incremental token-usage collector for Claude Code, Antigravity and Codex CLI logs.
// Each log file is tracked as { offset, size, mtimeMs, head }; a refresh only reads the bytes
// appended since the last pass (a partial last line is left for the next pass). Truncated or
// replaced files are detected (size shrink or changed first bytes) and re-read from scratch.
// Only token counts, model ids, timestamps and folder names are kept: never prompt or reply text.
import { existsSync, promises as fsp, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, parse as parsePath, resolve } from 'node:path';
import { readAgyModels } from './agy-models.mjs';

export function defaultRoots(home = homedir()) {
  return {
    claude: join(home, '.claude', 'projects'),
    antigravity: join(home, '.gemini', 'antigravity', 'brain'),
    codex: join(home, '.codex', 'sessions'),
    opencode: join(home, '.local', 'share', 'opencode', 'opencode.db'),
  };
}

const localDay = (dt) =>
  `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const localHour = (dt) => String(dt.getHours()).padStart(2, '0');

// ---------------------------------------------------------------------------------------------
// Project naming and nested sub-project attribution
// ---------------------------------------------------------------------------------------------

export function claudeProjectName(file, root) {
  const folder = file.slice(root.length + 1).split(/[\\/]/)[0] || 'unknown';
  const m =
    folder.match(/-Desktop-(.+)$/) ||
    folder.match(/^[A-Za-z]--Users-[^-]+-(.+)$/) ||
    folder.match(/^-Users-[^-]+-(.+)$/) ||
    folder.match(/^-home-[^-]+-(.+)$/);
  let p = m ? m[1] : folder;
  // a worktree is the same project in another folder
  p = p.replace(/--claude-worktrees-.*$/, '');
  return p || 'unknown';
}

/** The checkout a Claude Code worktree belongs to; any other folder is returned as it is. */
export const mainCheckout = (dir) => dir.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '');

export function inferAgyProject(convId, text, existsFn = existsSync) {
  if (text) {
    const m =
      text.match(/(?:[A-Za-z]:[\\/]|\/)Users[\\/][^\\/\r\n]+[\\/](?:Desktop|Projects|repos|src|workspace|dev)[\\/]([^\\/\r\n"'`\s<>]+)/i) ||
      text.match(/\/home\/[^/\r\n]+\/(?:Desktop|Projects|repos|src|workspace|dev)\/([^/\r\n"'`\s<>]+)/i);
    if (m && m[1]) {
      return { project: m[1], dir: existsFn(m[0]) ? m[0] : null };
    }
  }
  return { project: `antigravity-${convId.slice(0, 8)}`, dir: null };
}

const SUBPROJECT_IGNORE_SEGMENTS = new Set([
  '.agents', '.agent', '.claude', '.codex', '.gemini', '.git', 'node_modules', 'dist', 'build', '.next',
  '.nuxt', '.venv', 'venv', '__pycache__', 'coverage', 'target', '.turbo', '.cache',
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
        const low = m[1].toLowerCase();
        if (low.startsWith('.') || SUBPROJECT_IGNORE_SEGMENTS.has(low)) continue;
        if (childMap.has(low)) subCounts.set(low, (subCounts.get(low) || 0) + 1);
        else rootWorkHits++;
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
      if (topCount / (totalSub + rootWorkHits) < 0.6) return null;
      return childMap.get(topLow) || null;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Per-record parsers (pure; unit-tested)
// ---------------------------------------------------------------------------------------------

/**
 * Parses one Claude Code transcript record. Returns null for anything that is not a priced
 * assistant turn. Cache writes are split into 5-minute and 1-hour buckets; when the log only
 * has the legacy `cache_creation_input_tokens` total, it is treated as 5-minute writes.
 */
export function parseClaudeRecord(o) {
  if (!o || typeof o !== 'object') return null;
  const m = o.message;
  if (!m || typeof m !== 'object' || !m.usage || typeof m.usage !== 'object') return null;
  if (typeof m.model !== 'string' || !m.model || m.model === '<synthetic>') return null;
  const ms = o.timestamp ? Date.parse(o.timestamp) : NaN;
  if (!Number.isFinite(ms)) return null;
  const u = m.usage;
  const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  const c5 = num(u.cache_creation?.ephemeral_5m_input_tokens);
  const c1 = num(u.cache_creation?.ephemeral_1h_input_tokens);
  const cw = num(u.cache_creation_input_tokens);
  const rawId = m.id && o.requestId ? `${m.id}:${o.requestId}` : m.id || o.requestId || '';
  return {
    rawId,
    ms,
    model: m.model,
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    cache5m: c5 + c1 === 0 ? cw : c5,
    cache1h: c1,
    sidechain: !!o.isSidechain,
  };
}

/** Parses one Antigravity transcript record (token-bearing steps only). */
export function parseAntigravityRecord(o) {
  if (!o || typeof o !== 'object') return null;
  if (o.input_tokens == null && o.output_tokens == null) return null;
  const ms = o.created_at ? Date.parse(o.created_at) : NaN;
  if (!Number.isFinite(ms)) return null;
  const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  return {
    step: o.step_index,
    ms,
    model: typeof o.model === 'string' && o.model ? o.model : 'antigravity-unknown',
    input: num(o.input_tokens),
    output: num(o.output_tokens),
    cacheRead: num(o.cache_read_tokens),
    sidechain: typeof o.source === 'string' && /subagent/i.test(o.source),
  };
}

/**
 * Streaming Codex CLI parser. Call push(record) for each JSON record in file order; calls are
 * emitted through onCall({ key, row }) where row lacks cost (priced later by the collector).
 */
export function createCodexStream({ fileKey = 'codex', existsFn = existsSync, readdirFn = readdirSync, onCall } = {}) {
  const st = {
    project: 'codex',
    projectDir: null,
    tracker: null,
    activeModel: 'gpt-5-codex',
    prevCumulative: null,
    lastSig: '',
    index: 0,
  };
  return {
    state: st,
    push(o) {
      const i = st.index++;
      if (!o || typeof o !== 'object') return;
      const p = o.payload && typeof o.payload === 'object' ? o.payload : o;
      const cwd = p.cwd || o.cwd;
      if (typeof cwd === 'string' && cwd.trim()) {
        const name = basename(mainCheckout(cwd).replace(/[\\/]+$/, ''));
        if (name) st.project = name;
        if (!st.projectDir && existsFn(cwd)) {
          st.projectDir = mainCheckout(cwd);
          st.tracker = createSubprojectTracker(cwd, listChildSubprojects(cwd, { existsFn, readdirFn }));
        }
      }
      if (st.tracker) st.tracker.scan(JSON.stringify(o));
      if (typeof p.model === 'string' && p.model.trim()) st.activeModel = p.model.trim();
      else if (typeof o.model === 'string' && o.model.trim()) st.activeModel = o.model.trim();

      const isTokenEvent = o.type === 'token_count' || (o.type === 'event_msg' && p.type === 'token_count');
      if (!isTokenEvent) return;
      const ms = o.timestamp ? Date.parse(o.timestamp) : NaN;
      if (!Number.isFinite(ms)) return;

      const lastUsage = p.info?.last_token_usage || p.token_usage || o.token_usage;
      const totalUsage = p.info?.total_token_usage;
      let rawIn = 0;
      let cached = 0;
      let outTok = 0;
      if (lastUsage && typeof lastUsage === 'object') {
        rawIn = lastUsage.input_tokens ?? 0;
        cached = lastUsage.cached_input_tokens ?? lastUsage.cache_read_input_tokens ?? 0;
        outTok = lastUsage.output_tokens ?? lastUsage.reasoning_output_tokens ?? 0;
        const totSig = totalUsage
          ? `${totalUsage.input_tokens}:${totalUsage.output_tokens}:${totalUsage.cached_input_tokens}`
          : `${rawIn}:${cached}:${outTok}:${i}`;
        if (totalUsage && totSig === st.lastSig) return;
        st.lastSig = totSig;
      } else if (totalUsage && typeof totalUsage === 'object') {
        const tIn = totalUsage.input_tokens ?? 0;
        const tCr = totalUsage.cached_input_tokens ?? totalUsage.cache_read_input_tokens ?? 0;
        const tOut = totalUsage.output_tokens ?? totalUsage.reasoning_output_tokens ?? 0;
        if (st.prevCumulative) {
          rawIn = Math.max(0, tIn - st.prevCumulative.in);
          cached = Math.max(0, tCr - st.prevCumulative.cr);
          outTok = Math.max(0, tOut - st.prevCumulative.out);
        } else {
          rawIn = tIn;
          cached = tCr;
          outTok = tOut;
        }
        st.prevCumulative = { in: tIn, cr: tCr, out: tOut };
        if (rawIn === 0 && cached === 0 && outTok === 0) return;
      } else {
        return;
      }
      const dt = new Date(ms);
      onCall?.({
        key: `codex|${fileKey}|${i}|${o.timestamp}`,
        row: {
          agent: 'Codex',
          day: localDay(dt),
          hour: localHour(dt),
          project: st.project,
          model: st.activeModel,
          input: Math.max(0, rawIn - cached),
          output: outTok,
          cacheRead: cached,
          cache5m: 0,
          cache1h: 0,
          sidechain: Boolean(p.is_subagent || o.isSidechain),
        },
      });
    },
    resolveProject() {
      const dominant = st.tracker ? st.tracker.resolve() : null;
      return dominant ? { project: dominant.name, dir: dominant.dir } : { project: st.project, dir: st.projectDir };
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Incremental byte reader
// ---------------------------------------------------------------------------------------------

const CHUNK = 8 << 20;

/**
 * Reads complete lines from `file` between byte `start` and `end`, calling onLine(text) for each.
 * Returns the offset just after the last consumed line. A trailing line without "\n" is consumed
 * only when it parses as complete JSON (a half-written JSON record never does).
 */
export async function readLines(file, start, end, onLine) {
  if (end <= start) return start;
  const fh = await fsp.open(file, 'r');
  let pos = start;
  let consumed = start;
  let carry = null;
  try {
    while (pos < end) {
      const len = Math.min(CHUNK, end - pos);
      const buf = Buffer.allocUnsafe(len);
      const { bytesRead } = await fh.read(buf, 0, len, pos);
      if (!bytesRead) break;
      pos += bytesRead;
      const data = carry ? Buffer.concat([carry, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead);
      const lastNl = data.lastIndexOf(10);
      if (lastNl < 0) {
        carry = data;
        continue;
      }
      const text = data.toString('utf8', 0, lastNl);
      let from = 0;
      while (from <= text.length) {
        let nl = text.indexOf('\n', from);
        if (nl < 0) nl = text.length;
        let line = text.slice(from, nl);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (line) onLine(line);
        from = nl + 1;
      }
      carry = lastNl + 1 < data.length ? Buffer.from(data.subarray(lastNl + 1)) : null;
      consumed = pos - (carry ? carry.length : 0);
    }
  } finally {
    await fh.close();
  }
  if (carry && carry.length) {
    const tail = carry.toString('utf8').replace(/\r$/, '');
    let complete = false;
    try {
      JSON.parse(tail);
      complete = true;
    } catch {
      complete = false;
    }
    if (complete) {
      onLine(tail);
      consumed += carry.length;
    }
  }
  return consumed;
}

async function readHead(file, n = 64) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead).toString('hex');
  } finally {
    await fh.close();
  }
}

// ---------------------------------------------------------------------------------------------
// The collector
// ---------------------------------------------------------------------------------------------

function* walkJsonl(dir, depth = 0) {
  if (depth > 12) return;
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walkJsonl(p, depth + 1);
    else if (e.isFile() && e.name.endsWith('.jsonl')) yield p;
  }
}

function listAgyTranscripts(root) {
  const out = [];
  let dirs = [];
  try {
    dirs = readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const p = join(root, d.name, '.system_generated', 'logs', 'transcript.jsonl');
    if (existsSync(p)) out.push(p);
  }
  return out;
}

/** ~/.gemini/antigravity/brain also covers the CLI and IDE folders next to it. */
function agyRoots(root) {
  const app = resolve(root, '..');
  if (basename(root) !== 'brain' || basename(app) !== 'antigravity') return [root];
  return [root, join(app, '..', 'antigravity-cli', 'brain'), join(app, '..', 'antigravity-ide', 'brain')];
}

/** Assistant messages with token counts from opencode's SQLite store (needs node:sqlite). */
function readOpencode(file) {
  const sqlite = process.getBuiltinModule?.('node:sqlite');
  if (!sqlite) return [];
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  try {
    return db
      .prepare(
        `select m.id as id, m.time_created as ms, s.directory as dir, s.parent_id as parent,
                json_extract(m.data, '$.model.id') as model,
                json_extract(m.data, '$.tokens.input') as input,
                json_extract(m.data, '$.tokens.output') as output,
                json_extract(m.data, '$.tokens.reasoning') as reasoning,
                json_extract(m.data, '$.tokens.cache.read') as cacheRead,
                json_extract(m.data, '$.tokens.cache.write') as cacheWrite
           from session_message m left join session_v2 s on s.id = m.session_id
          where m.type = 'assistant'`
      )
      .all();
  } finally {
    db.close();
  }
}

export class UsageCollector {
  /**
   * @param {object} opts
   * @param {{claude?:string, antigravity?:string, codex?:string}} [opts.roots]
   * @param {ReturnType<import('./pricing.mjs').createPricing>} opts.pricing
   * @param {number} [opts.discoverEveryMs] how often directories are re-listed for new files
   */
  constructor({ roots = defaultRoots(), pricing, discoverEveryMs = 10000 } = {}) {
    if (!pricing) throw new Error('UsageCollector needs a pricing table');
    this.roots = roots;
    this.pricing = pricing;
    this.discoverEveryMs = discoverEveryMs;
    this.files = new Map(); // path -> state
    this.calls = new Map(); // key -> row
    this.projectDirs = new Map();
    this.childSubCache = new Map();
    this.lastDiscover = 0;
    this.version = 0;
    this.stats = { bytesRead: 0, linesParsed: 0, badLines: 0, resets: 0 };
  }

  getChildMap(dir) {
    const k = resolve(dir).toLowerCase();
    if (!this.childSubCache.has(k)) this.childSubCache.set(k, listChildSubprojects(dir));
    return this.childSubCache.get(k);
  }

  discover() {
    const found = new Map();
    const { claude, antigravity, codex, opencode } = this.roots;
    if (opencode && existsSync(opencode)) found.set(opencode, 'opencode');
    if (claude && existsSync(claude)) for (const f of walkJsonl(claude)) found.set(f, 'claude');
    if (antigravity) for (const r of agyRoots(antigravity)) for (const f of listAgyTranscripts(r)) found.set(f, 'antigravity');
    if (codex && existsSync(codex)) for (const f of walkJsonl(codex)) found.set(f, 'codex');
    return found;
  }

  newContext(kind, file) {
    if (kind === 'claude') {
      return { project: claudeProjectName(file, this.roots.claude), rootDir: null, tracker: null, finalProject: null, anon: 0 };
    }
    if (kind === 'antigravity') {
      const convId = basename(resolve(file, '..', '..', '..'));
      return { convId, project: `antigravity-${convId.slice(0, 8)}`, rootDir: null, tracker: null, inferred: false, anon: 0 };
    }
    const ctx = { stream: null };
    ctx.stream = createCodexStream({
      fileKey: basename(file),
      onCall: ({ key, row }) => this.putCall(file, key, row),
    });
    return ctx;
  }

  priceRow(row) {
    const c = this.pricing.cost(row.model, row);
    row.priced = c !== null;
    row.cost = c === null ? 0 : c;
    row.cacheWrite = (row.cache5m || 0) + (row.cache1h || 0);
    return row;
  }

  putCall(file, key, row, { keepMaxOutput = false } = {}) {
    const st = this.files.get(file);
    const prev = this.calls.get(key);
    if (keepMaxOutput && prev && prev.output >= row.output) {
      st?.keys.add(key);
      return;
    }
    row.file = file;
    this.calls.set(key, this.priceRow(row));
    st?.keys.add(key);
  }

  dropFile(file) {
    const st = this.files.get(file);
    if (!st) return;
    for (const k of st.keys) {
      const row = this.calls.get(k);
      if (row && row.file === file) this.calls.delete(k);
    }
    this.files.delete(file);
  }

  handleLine(st, line) {
    this.stats.linesParsed++;
    const ctx = st.ctx;
    if (st.kind === 'claude') {
      if (!ctx.rootDir && line.includes('"cwd"')) {
        try {
          const pre = JSON.parse(line);
          if (typeof pre.cwd === 'string' && existsSync(pre.cwd)) {
            ctx.rootDir = pre.cwd;
            if (!this.projectDirs.has(ctx.project)) this.projectDirs.set(ctx.project, mainCheckout(ctx.rootDir));
            ctx.tracker = createSubprojectTracker(ctx.rootDir, this.getChildMap(ctx.rootDir));
          }
        } catch {
          this.stats.badLines++;
        }
      }
      if (ctx.tracker) ctx.tracker.scan(line);
      if (!line.includes('"usage"')) return;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        this.stats.badLines++;
        return;
      }
      const rec = parseClaudeRecord(o);
      if (!rec) return;
      const dt = new Date(rec.ms);
      const key = rec.rawId ? `cc|${rec.rawId}` : `cc|anon|${st.path}|${ctx.anon++}`;
      this.putCall(
        st.path,
        key,
        {
          agent: 'Claude Code',
          day: localDay(dt),
          hour: localHour(dt),
          project: ctx.finalProject || ctx.project,
          model: rec.model,
          input: rec.input,
          output: rec.output,
          cacheRead: rec.cacheRead,
          cache5m: rec.cache5m,
          cache1h: rec.cache1h,
          sidechain: rec.sidechain,
        },
        { keepMaxOutput: true }
      );
      return;
    }
    if (st.kind === 'antigravity') {
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        this.stats.badLines++;
        return;
      }
      if (!ctx.inferred && typeof o.content === 'string') {
        const guess = inferAgyProject(ctx.convId, o.content);
        if (!guess.project.startsWith('antigravity-')) {
          ctx.project = guess.project;
          ctx.rootDir = guess.dir;
          ctx.inferred = true;
          if (ctx.rootDir) {
            if (!this.projectDirs.has(ctx.project)) this.projectDirs.set(ctx.project, ctx.rootDir);
            ctx.tracker = createSubprojectTracker(ctx.rootDir, this.getChildMap(ctx.rootDir));
          }
        }
      }
      if (ctx.tracker) ctx.tracker.scan(line);
      const rec = parseAntigravityRecord(o);
      if (!rec) return;
      if (rec.model === 'antigravity-unknown') {
        ctx.models ??= readAgyModels(join(resolve(st.path, '..', '..', '..', '..', '..'), 'conversations', `${ctx.convId}.db`));
        rec.model = ctx.models.get(`${rec.input}|${rec.output}`) || rec.model;
      }
      const dt = new Date(rec.ms);
      const key = rec.step != null ? `agy|${ctx.convId}|${rec.step}` : `agy|anon|${st.path}|${ctx.anon++}`;
      this.putCall(
        st.path,
        key,
        {
          agent: 'Antigravity',
          day: localDay(dt),
          hour: localHour(dt),
          project: ctx.project,
          model: rec.model,
          input: rec.input,
          output: rec.output,
          cacheRead: rec.cacheRead,
          cache5m: 0,
          cache1h: 0,
          sidechain: rec.sidechain,
        },
        { keepMaxOutput: true }
      );
      return;
    }
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      this.stats.badLines++;
      return;
    }
    ctx.stream.push(o);
  }

  /** Re-labels every row of a file after its dominant (sub-)project is known. */
  relabel(st) {
    const ctx = st.ctx;
    let project = null;
    if (st.kind === 'codex') {
      const r = ctx.stream.resolveProject();
      project = r.project;
      if (r.dir && !this.projectDirs.has(project)) this.projectDirs.set(project, r.dir);
    } else {
      const dominant = ctx.tracker ? ctx.tracker.resolve() : null;
      project = dominant ? dominant.name : ctx.project;
      if (dominant && !this.projectDirs.has(project)) this.projectDirs.set(project, dominant.dir);
      ctx.finalProject = project;
    }
    for (const k of st.keys) {
      const row = this.calls.get(k);
      if (row && row.file === st.path && row.project !== project) row.project = project;
    }
  }

  processOpencode(file, s) {
    let wal = null;
    try {
      wal = statSync(`${file}-wal`);
    } catch {
      /* no write-ahead log */
    }
    const sig = `${s.size}:${s.mtimeMs}:${wal?.size}:${wal?.mtimeMs}`;
    if (this.files.get(file)?.sig === sig) return false;
    let records;
    try {
      records = readOpencode(file);
    } catch {
      return false; // busy or unknown schema; retried on the next refresh
    }
    this.dropFile(file);
    this.files.set(file, { path: file, kind: 'opencode', sig, keys: new Set() });
    const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
    for (const r of records) {
      const input = num(r.input);
      const output = num(r.output) + num(r.reasoning);
      const cacheRead = num(r.cacheRead);
      const cache5m = num(r.cacheWrite);
      if (!input && !output && !cacheRead && !cache5m) continue;
      const dt = new Date(r.ms);
      const project = r.dir ? basename(mainCheckout(r.dir)) : 'opencode';
      if (r.dir && !this.projectDirs.has(project) && existsSync(r.dir)) this.projectDirs.set(project, mainCheckout(r.dir));
      this.putCall(file, `oc|${r.id}`, {
        agent: 'opencode',
        day: localDay(dt),
        hour: localHour(dt),
        project,
        model: r.model || 'opencode-unknown',
        input,
        output,
        cacheRead,
        cache5m,
        cache1h: 0,
        sidechain: !!r.parent,
      });
    }
    return true;
  }

  async processFile(file, kind, s) {
    if (kind === 'opencode') return this.processOpencode(file, s);
    let st = this.files.get(file);
    if (st && s.size === st.size && s.mtimeMs === st.mtimeMs) return false; // unchanged
    let head = '';
    try {
      head = await readHead(file);
    } catch {
      return false; // vanished between stat and read
    }
    if (st) {
      const n = Math.min(head.length, st.head.length);
      const shrunk = s.size < st.offset;
      const replaced = n > 0 && head.slice(0, n) !== st.head.slice(0, n);
      if (shrunk || replaced) {
        this.stats.resets++;
        this.dropFile(file);
        st = null;
      }
    }
    if (!st) {
      st = { path: file, kind, offset: 0, size: 0, mtimeMs: 0, head: '', keys: new Set(), ctx: null };
      this.files.set(file, st);
      st.ctx = this.newContext(kind, file);
    }
    if (head.length > st.head.length) st.head = head;
    const before = st.offset;
    try {
      st.offset = await readLines(file, st.offset, s.size, (line) => {
        try {
          this.handleLine(st, line);
        } catch {
          this.stats.badLines++;
        }
      });
    } catch {
      return false;
    }
    this.stats.bytesRead += st.offset - before;
    st.size = s.size;
    st.mtimeMs = s.mtimeMs;
    this.relabel(st);
    return st.offset !== before;
  }

  /** Reads new bytes from all known/discovered logs. Resolves to true when any row changed. */
  async refresh({ forceDiscover = false } = {}) {
    let changed = false;
    const now = Date.now();
    if (forceDiscover || now - this.lastDiscover >= this.discoverEveryMs || this.files.size === 0) {
      this.lastDiscover = now;
      const found = this.discover();
      for (const f of [...this.files.keys()]) {
        if (!found.has(f)) {
          this.dropFile(f);
          changed = true;
        }
      }
      this.known = found;
    }
    for (const [file, kind] of this.known || []) {
      let s;
      try {
        s = statSync(file);
      } catch {
        if (this.files.has(file)) {
          this.dropFile(file);
          changed = true;
        }
        continue;
      }
      if (await this.processFile(file, kind, s)) changed = true;
    }
    if (changed) this.version++;
    return changed;
  }

  rows() {
    return [...this.calls.values()];
  }
}

// ---------------------------------------------------------------------------------------------
// Aggregation into the dashboard payload
// ---------------------------------------------------------------------------------------------

const groupBy = (list, keyFn) => {
  const g = new Map();
  for (const r of list) {
    const k = keyFn(r);
    let a = g.get(k);
    if (!a) {
      a = { key: k, calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 0 };
      g.set(k, a);
    }
    a.calls++;
    a.input += r.input;
    a.output += r.output;
    a.cacheRead += r.cacheRead;
    a.cacheWrite += r.cacheWrite;
    a.cost += r.cost;
    if (!r.priced) a.unpriced++;
  }
  return [...g.values()];
};

const csvField = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const compact = (a, extra) => {
  const o = { ...extra, c: a.calls, in: a.input, out: a.output, cr: a.cacheRead, cw: a.cacheWrite, usd: Number(a.cost.toFixed(6)) };
  if (a.unpriced) o.np = a.unpriced;
  return o;
};

/** Builds { payload, summary, csvText, projectDirs, stats } from collected rows. */
export function buildSnapshot(rows, { projectDirs = new Map(), pricing = null, now = new Date() } = {}) {
  const csv = ['agent,day,project,model,calls,input,output,cache_read,cache_write,cost_usd,priced'];
  const daily = groupBy(rows, (r) => `${r.agent}\u0000${r.day}\u0000${r.project}\u0000${r.model}`).sort((x, y) => x.key.localeCompare(y.key));
  const compactSeries = [];
  for (const a of daily) {
    const [ag, d, p, m] = a.key.split('\u0000');
    csv.push([ag, d, p, m, a.calls, a.input, a.output, a.cacheRead, a.cacheWrite, a.cost.toFixed(4), a.unpriced ? 'no' : 'yes'].map(csvField).join(','));
    compactSeries.push(compact(a, { ag, d, p, m }));
  }
  const today = localDay(now);
  const since7 = localDay(new Date(now.getTime() - 6 * 864e5));
  const todayRows = rows.filter((r) => r.day === today);
  const hourlyToday = groupBy(todayRows, (r) => `${r.agent}\u0000${r.hour}\u0000${r.project}\u0000${r.model}`).map((a) => {
    const [ag, h, p, m] = a.key.split('\u0000');
    return compact(a, { ag, h, p, m });
  });
  const whoRows = groupBy(rows, (r) => `${r.agent}\u0000${r.day}\u0000${r.project}\u0000${r.sidechain ? 'Sub-agents' : 'Main chat'}`).map((a) => {
    const [ag, d, p, who] = a.key.split('\u0000');
    return compact(a, { ag, d, p, who });
  });

  const sumCost = (list) => list.reduce((s, r) => s + r.cost, 0);
  const byAgent = (name) => rows.filter((r) => r.agent === name);
  const ccRows = byAgent('Claude Code');
  const agyRows = byAgent('Antigravity');
  const codexRows = byAgent('Codex');
  const opencodeRows = byAgent('opencode');
  const block = (list) => ({
    total: sumCost(list),
    last7: sumCost(list.filter((r) => r.day >= since7)),
    today: sumCost(list.filter((r) => r.day === today)),
    calls: list.length,
    unpricedCalls: list.filter((r) => !r.priced).length,
  });
  const unpricedMap = new Map();
  for (const r of rows) if (!r.priced) unpricedMap.set(r.model, (unpricedMap.get(r.model) || 0) + 1);
  const unpriced = [...unpricedMap.keys()].sort();

  const generatedAt = now.toISOString();
  const summary = {
    generatedAt,
    total: sumCost(ccRows),
    last7: sumCost(ccRows.filter((r) => r.day >= since7)),
    today: sumCost(ccRows.filter((r) => r.day === today)),
    last7Agents: sumCost(ccRows.filter((r) => r.day >= since7 && r.sidechain)),
    antigravity: block(agyRows),
    codex: block(codexRows),
    opencode: block(opencodeRows),
    combined: block(rows),
    unpriced: Object.fromEntries(unpricedMap),
    pricesLastVerified: pricing?.lastVerified || null,
  };
  const payload = {
    generatedAt,
    today,
    since7,
    unpriced,
    unpricedCalls: Object.fromEntries(unpricedMap),
    pricing: pricing ? { lastVerified: pricing.lastVerified, sources: pricing.sources } : null,
    rows: compactSeries,
    hourlyToday,
    whoRows,
  };
  return {
    payload,
    summary,
    csvText: csv.join('\n') + '\n',
    projectDirs: projectDirs instanceof Map ? Object.fromEntries(projectDirs) : projectDirs,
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
      unpricedCalls: rows.filter((r) => !r.priced).length,
    },
  };
}
