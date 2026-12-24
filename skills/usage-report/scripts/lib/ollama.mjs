// Local model usage from Ollama's own server logs (no proxy, no network beyond 127.0.0.1:11434).
// Each finished generation prints its token counts and timings; the [GIN] line after it has the
// clock time. Ollama rotates its logs, so parsed calls are kept in ollama-history.jsonl.
import { appendFileSync, closeSync, createReadStream, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const GEN = /^\/(?:api\/(?:chat|generate)|v1\/(?:chat\/completions|completions|responses|messages))$/;
const EMB = /^\/(?:api\/embed(?:dings)?|v1\/embeddings)$/;
const EMB_NAME = /embed|bge|harrier|minilm|e5-/i;

export function ollamaDirs(home = homedir()) {
  const logs =
    process.platform === 'win32' ? join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Ollama') : join(home, '.ollama', 'logs');
  return { logs, models: process.env.OLLAMA_MODELS || join(home, '.ollama', 'models') };
}

/** blob sha256 -> model name, for models that are still installed */
export function readManifests(modelsDir) {
  const names = new Map();
  const visit = (dir, parts) => {
    let list;
    try {
      list = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const p = join(dir, e.name);
      if (e.isDirectory()) visit(p, [...parts, e.name]);
      else {
        try {
          const m = JSON.parse(readFileSync(p, 'utf8'));
          const blob = (m.layers || []).find((l) => l.mediaType === 'application/vnd.ollama.image.model');
          const path = parts.filter((x, i) => !(i === 0 && x === 'registry.ollama.ai') && x !== 'library');
          const name = `${path.join('/')}${e.name === 'latest' ? '' : ':' + e.name}`.replace(/^hf\.co\/[^/]+\//, '');
          if (blob) names.set(blob.digest.slice(-64), name);
        } catch {
          /* not a manifest */
        }
      }
    }
  };
  visit(join(modelsDir, 'manifests'), []);
  return names;
}

export function createOllamaParser(names, onCall) {
  let loading = null;
  let gen = null;
  let emb = null;
  let pending = [];
  const prompts = new Map();
  // some files carry a useless internal name ("assistant", "hf"); describe those by family and size
  const label = (m) => {
    if (!m) return 'unknown';
    if (names.has(m.sha)) return names.get(m.sha);
    if (m.general && !/^(assistant|source|hf|model|.*safetensors)$/.test(m.general)) return m.general;
    return `${m.arch || 'model'}${m.size ? '-' + m.size : ''}-${m.sha.slice(0, 4)}`;
  };
  let open = {};
  return (line) => {
    let m;
    if (line.includes('msg="starting llama-server"') || line.includes('msg="starting runner"')) {
      m = /sha256-([0-9a-f]{64})/.exec(line);
      if (m) {
        loading = { sha: m[1], general: '' };
        if (EMB_NAME.test(names.get(m[1]) || '') || / --embeddings?\b/.test(line)) emb = loading;
        else gen = loading;
      }
      return;
    }
    if (loading && (m = /^print_info: (arch|model params)\s+= (.+)/.exec(line))) {
      if (m[1] === 'arch') loading.arch = m[2].trim();
      else loading.size = m[2].replace(/(\d+)(?:\.\d+)?\s*([BM]).*/, '$1$2').trim().toLowerCase();
      return;
    }
    if (loading && line.startsWith('print_info: general.name')) {
      const v = line.split('=').slice(1).join('=').trim();
      if (v && v !== 'n/a') loading.general = v.replace(/\s+/g, '-').toLowerCase();
      if (EMB_NAME.test(loading.general) && gen === loading) {
        emb = loading;
        gen = null;
      }
      return;
    }
    if (line.startsWith('slot')) {
      if ((m = /task (\d+) \| new prompt.*task\.n_tokens = (\d+)/.exec(line))) {
        if (prompts.size > 500) prompts.clear();
        prompts.set(m[1], Number(m[2]));
      } else if ((m = /task (\d+) \|\s+(prompt eval|eval|total) time =\s*([\d.]+) ms \/\s*(\d+) tokens/.exec(line))) {
        const [, task, kind, ms, n] = m;
        if (kind === 'prompt eval') open = { task, input: Number(n), pms: Number(ms) };
        else if (kind === 'eval') Object.assign(open, { output: Number(n), ems: Number(ms) });
        else if (open.input !== undefined) {
          const all = prompts.get(task) || open.input;
          pending.push({ ...open, cached: Math.max(0, all - open.input), ms: Number(ms), model: gen });
          prompts.delete(task);
          open = {};
        }
      }
      return;
    }
    if (!line.startsWith('[GIN]')) return;
    m = /^\[GIN\] (\d{4})\/(\d\d)\/(\d\d) - (\d\d):(\d\d):(\d\d) \| (\d+) \|\s*([^|]+?)\s*\|[^|]*\| POST\s+"([^"?]+)/.exec(line);
    if (!m) return;
    const [, y, mo, d, h, mi, s, status, dur, route] = m;
    const at = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
    if (GEN.test(route)) {
      const bad = Number(status) >= 400;
      const done = pending;
      pending = [];
      if (!done.length) onCall({ at, model: label(gen), kind: 'gen', in: 0, out: 0, cr: 0, ms: 0, ems: 0, bad: bad ? 1 : 0, dur });
      for (const p of done)
        onCall({ at, model: label(p.model), kind: 'gen', in: p.input, out: p.output || 0, cr: p.cached, ms: Math.round(p.ms), ems: Math.round(p.ems || 0), bad: 0, dur });
    } else if (EMB.test(route)) onCall({ at, model: label(emb), kind: 'emb', in: 0, out: 0, cr: 0, ms: 0, ems: 0, bad: Number(status) >= 400 ? 1 : 0, dur });
    else if (route === '/v1/systemone') onCall({ at, model: label(loading), kind: 'other', in: 0, out: 0, cr: 0, ms: 0, ems: 0, bad: Number(status) >= 400 ? 1 : 0, dur });
  };
}

/** Is this file the console output of an `ollama serve`? Only the first bytes are looked at. */
function isServeOutput(path) {
  let fd;
  try {
    fd = openSync(path, 'r');
    const b = Buffer.alloc(8192);
    return /OLLAMA_HOST|source=routes\.go/.test(b.toString('utf8', 0, readSync(fd, b, 0, b.length, 0)));
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** `ollama serve` started by a coding agent writes no log file; its output is in the agent's task files. */
export function findServeOutputs(known, root = join(tmpdir(), 'claude')) {
  const ls = (d) => {
    try {
      return readdirSync(d, { withFileTypes: true });
    } catch {
      return [];
    }
  };
  const out = [];
  for (const a of ls(root)) {
    if (!a.isDirectory()) continue;
    for (const s of ls(join(root, a.name))) {
      if (!s.isDirectory()) continue;
      const dir = join(root, a.name, s.name, 'tasks');
      for (const e of ls(dir)) {
        if (!e.isFile() || !e.name.endsWith('.output')) continue;
        const p = join(dir, e.name);
        // an empty file may still become a server log, so only a real answer is remembered
        if (!known.has(p)) {
          const size = statSync(p, { throwIfNoEntry: false })?.size || 0;
          if (!size) continue;
          const yes = isServeOutput(p);
          if (yes || size > 8192) known.set(p, yes);
          if (!yes) continue;
        }
        if (known.get(p)) out.push(p);
      }
    }
  }
  return out;
}

export class OllamaCollector {
  constructor({ dirs = ollamaDirs(), historyFile = null, url = 'http://127.0.0.1:11434' } = {}) {
    Object.assign(this, { dirs, historyFile, url, calls: new Map(), files: new Map(), version: 0, live: { up: false, models: [] }, serve: new Map() });
    if (historyFile && existsSync(historyFile)) {
      for (const l of readFileSync(historyFile, 'utf8').split('\n')) {
        try {
          const c = JSON.parse(l);
          this.calls.set(this.key(c), c);
        } catch {
          /* blank or torn line */
        }
      }
    }
  }

  key(c) {
    return [c.at, c.kind, c.in, c.out, c.ms, c.dur].join('|');
  }

  async refresh() {
    let list = [];
    try {
      list = readdirSync(this.dirs.logs).filter((f) => /^server(-\d+)?\.log$/.test(f)).map((f) => join(this.dirs.logs, f));
    } catch {
      /* the app has never run here */
    }
    list.push(...findServeOutputs(this.serve));
    const fresh = [];
    const names = readManifests(this.dirs.models);
    for (const p of list) {
      const f = p;
      let s;
      try {
        s = statSync(p);
      } catch {
        continue;
      }
      let st = this.files.get(f);
      if (st && st.size === s.size && st.mtime === s.mtimeMs) continue;
      if (!st || s.size < st.size || /server-\d+\.log$/.test(f)) {
        st = { size: 0, seen: new Map() };
        const seen = st.seen;
        st.parse = createOllamaParser(names, (c) => {
          // identical calls within one second are numbered, so re-reading a rotated log adds nothing
          const base = this.key(c);
          const n = (seen.get(base) || 0) + 1;
          seen.set(base, n);
          if (n > 1) c.dur += `#${n}`;
          const k = this.key(c);
          if (this.calls.has(k)) return;
          this.calls.set(k, c);
          fresh.push(c);
        });
        this.files.set(f, st);
      }
      const from = st.size;
      st.size = s.size;
      st.mtime = s.mtimeMs;
      if (s.size > from) {
        const rl = createInterface({ input: createReadStream(p, { start: from, end: s.size - 1 }), crlfDelay: Infinity });
        for await (const line of rl) st.parse(line);
      }
    }
    if (fresh.length) {
      this.version++;
      if (this.historyFile) {
        try {
          appendFileSync(this.historyFile, fresh.map((c) => JSON.stringify(c)).join('\n') + '\n');
        } catch {
          /* history is optional */
        }
      }
    }
    return fresh.length > 0;
  }

  async pollLive() {
    try {
      const r = await fetch(`${this.url}/api/ps`, { signal: AbortSignal.timeout(1500) });
      const j = await r.json();
      this.live = { up: true, models: (j.models || []).map((m) => ({ name: m.name, size: m.size, vram: m.size_vram, until: m.expires_at })) };
    } catch {
      this.live = { up: false, models: [] };
    }
  }

  /** Rows for the shared dashboard aggregation (only calls that produced tokens). */
  rows() {
    const out = [];
    for (const c of this.calls.values()) {
      if (!c.in && !c.out && !c.cr) continue;
      out.push({
        agent: 'Ollama', day: c.at.slice(0, 10), hour: c.at.slice(11, 13), project: 'Ollama', model: c.model,
        input: c.in, output: c.out, cacheRead: c.cr, cache5m: 0, cache1h: 0, cacheWrite: 0, sidechain: false, priced: true, cost: 0,
      });
    }
    return out;
  }

  summary() {
    const models = new Map();
    const days = {};
    for (const c of this.calls.values()) {
      let m = models.get(c.model);
      if (!m) models.set(c.model, (m = { model: c.model, calls: 0, failed: 0, emb: 0, other: 0, in: 0, out: 0, cr: 0, ms: 0, ems: 0, eout: 0, first: c.at, last: c.at, days: {} }));
      const d = c.at.slice(0, 10);
      m.calls++;
      m.failed += c.bad;
      if (c.kind === 'emb') m.emb++;
      if (c.kind === 'other') m.other++;
      m.in += c.in;
      m.out += c.out;
      m.cr += c.cr;
      m.ms += c.ms;
      if (c.ems > 0) {
        m.ems += c.ems;
        m.eout += c.out;
      }
      if (c.at < m.first) m.first = c.at;
      if (c.at > m.last) m.last = c.at;
      m.days[d] = (m.days[d] || 0) + c.in + c.out;
      days[d] = (days[d] || 0) + c.in + c.out;
    }
    const list = [...models.values()].map(({ eout, ...m }) => ({ ...m, tps: m.ems ? eout / (m.ems / 1000) : 0 }));
    list.sort((a, b) => b.in + b.out - (a.in + a.out) || b.calls - a.calls);
    return { live: this.live, models: list, days, calls: this.calls.size };
  }
}
