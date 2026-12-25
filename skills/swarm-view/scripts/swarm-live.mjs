// Swarm view — local live viewer for Claude Code multi-agent sessions (coordinator + subagents).
// Zero dependencies, Node 18+. Reads transcripts READ-ONLY from ~/.claude/projects and serves
// Overview / Board / Members / Graph with SSE live updates on http://127.0.0.1:3848.
//
// Usage: node swarm-live.mjs [--port 3848] [--host 127.0.0.1] [--projects-dir DIR] [--open] [--demo]
// Env:   SWARM_PORT, SWARM_HOST, SWARM_PROJECTS_DIR, CLAUDE_CONFIG_DIR (projects = $CLAUDE_CONFIG_DIR/projects)
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

// ---------------------------------------------------------------- config
const HELP = `Swarm view — live viewer for Claude Code multi-agent sessions

  node swarm-live.mjs [options]

  --port, -p N          port (default 3848, env SWARM_PORT)
  --host H              bind address (default 127.0.0.1, env SWARM_HOST). Loopback is strongly recommended:
                        transcripts contain your prompts and code.
  --projects-dir DIR    transcripts root (default ~/.claude/projects, env SWARM_PROJECTS_DIR,
                        or $CLAUDE_CONFIG_DIR/projects)
  --open                open the browser after start
  --demo                serve a built-in synthetic session (no real data is read)
  --help                this text
`;
const CFG = { port: Number(process.env.SWARM_PORT) || 3848, host: process.env.SWARM_HOST || '127.0.0.1', projects: process.env.SWARM_PROJECTS_DIR || '', open: false, demo: false };
{
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    const v = () => (i + 1 < a.length ? a[++i] : '');
    if (k === '--port' || k === '-p') CFG.port = Number(v());
    else if (k.startsWith('--port=')) CFG.port = Number(k.slice(7));
    else if (k === '--host') CFG.host = v();
    else if (k.startsWith('--host=')) CFG.host = k.slice(7);
    else if (k === '--projects-dir') CFG.projects = v();
    else if (k.startsWith('--projects-dir=')) CFG.projects = k.slice(15);
    else if (k === '--open') CFG.open = true;
    else if (k === '--demo') CFG.demo = true;
    else if (k === '--help' || k === '-h') {
      process.stdout.write(HELP);
      process.exit(0);
    } else {
      process.stderr.write('Unknown option: ' + k + '\n\n' + HELP);
      process.exit(2);
    }
  }
  if (!Number.isInteger(CFG.port) || CFG.port <= 0 || CFG.port > 65535) {
    process.stderr.write('Invalid --port\n');
    process.exit(2);
  }
}
const PORT = CFG.port;
const HOST = CFG.host || '127.0.0.1';
const DEMO = CFG.demo;
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const ROOT = path.resolve(CFG.projects || path.join(CLAUDE_DIR, 'projects'));
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/i.test(HOST);
const CHUNK = 4 * 1024 * 1024;
const MAX_TEXT = 40000; // cap per post text kept in memory
const LIVE_MS = 120000;
const RUNNING_MS = 180000;
const POLL_MS = 5000;
const MAX_CACHED = 4;

const RE_PROJECT = /^[A-Za-z0-9._-]{1,240}$/;
const RE_SESSION = /^[0-9a-fA-F-]{8,64}$/;
const RE_AGENT = /^a[0-9a-f]{6,40}$/;

// ---------------------------------------------------------------- helpers
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
const cap = (s, n = MAX_TEXT) => {
  s = typeof s === 'string' ? s : s == null ? '' : String(s);
  return s.length > n ? s.slice(0, n) + '\n\n… [truncated ' + (s.length - n) + ' chars]' : s;
};
const tsOf = (r) => {
  const t = r && r.timestamp ? Date.parse(r.timestamp) : NaN;
  return Number.isFinite(t) ? t : 0;
};
function blockText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  let imgs = 0;
  for (const b of content) {
    if (!b) continue;
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
    else if (b.type === 'image') imgs++;
  }
  if (imgs) parts.push(`[image ×${imgs}]`);
  return parts.join('\n');
}
function tag(s, name) {
  const m = new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>').exec(s);
  return m ? m[1].trim() : '';
}
function cleanHandback(raw) {
  let s = String(raw || '');
  const open = s.indexOf('<agent-message');
  if (open >= 0) s = s.slice(s.indexOf('>', open) + 1);
  const close = s.lastIndexOf('</agent-message>');
  if (close >= 0) s = s.slice(0, close);
  const i = s.indexOf('The report follows:');
  if (i >= 0) s = s.slice(s.indexOf('\n', i) + 1);
  const lines = s
    .split('\n')
    .filter((l) => !/^\s*\[harness:/.test(l))
    .map((l) => (l.startsWith('  ') ? l.slice(2) : l));
  return lines.join('\n').replace(/<\\/g, '<').trim();
}
function summarizeTool(b) {
  const i = b.input || {};
  const base = (p) => (typeof p === 'string' ? p.split(/[\\/]/).pop() : '');
  switch (b.name) {
    case 'Bash':
    case 'PowerShell':
      return `${b.name}: ${(i.description || String(i.command || '').split('\n')[0]).slice(0, 120)}`;
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
      return `${b.name} ${base(i.file_path)}`;
    case 'NotebookEdit':
      return `NotebookEdit ${base(i.notebook_path)}`;
    case 'WebSearch':
      return `WebSearch: ${String(i.query || '').slice(0, 100)}`;
    case 'WebFetch':
      return `WebFetch: ${String(i.url || '').slice(0, 100)}`;
    case 'Grep':
      return `Grep: ${String(i.pattern || '').slice(0, 80)}`;
    case 'Glob':
      return `Glob: ${String(i.pattern || '').slice(0, 80)}`;
    case 'Monitor':
      return `Monitor: ${String(i.description || i.command || '').slice(0, 100)}`;
    case 'SendMessage':
      return `SendMessage → ${i.to || '?'}: ${String(i.summary || '').slice(0, 80)}`;
    case 'SubagentHandback':
      return 'Handed back final report';
    default:
      return b.name;
  }
}
const SKIP_PATH = /(^|[\\/])(dev[\\/]null|nul|\$null)$|[\\/]Temp[\\/]|[\\/]tmp[\\/]|scratchpad|^&\d|^\d$/i;
function shellTargets(cmd) {
  const out = new Set();
  if (typeof cmd !== 'string') return out;
  const re = /(?:^|[^0-9&>=<-])>{1,2}\s*["']?([^\s"'|&;<>()`]+)/g;
  let m;
  while ((m = re.exec(cmd))) {
    const p = m[1];
    if (p && /[.\\/]/.test(p) && !SKIP_PATH.test(p) && !p.startsWith('&')) out.add(p);
  }
  const re2 = /(?:Set-Content|Out-File|Add-Content)\s+(?:-(?:Path|FilePath|LiteralPath)\s+)?["']?([^\s"'|;]+)/gi;
  while ((m = re2.exec(cmd))) if (!SKIP_PATH.test(m[1]) && !m[1].startsWith('-')) out.add(m[1]);
  const re3 = /\btee\s+(?:-a\s+)?["']?([^\s"'|;&]+)/g;
  while ((m = re3.exec(cmd))) if (!SKIP_PATH.test(m[1])) out.add(m[1]);
  return out;
}
const emptyTokens = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
function addUsage(t, u) {
  if (!u) return;
  t.input += u.input_tokens || 0;
  t.output += u.output_tokens || 0;
  t.cacheRead += u.cache_read_input_tokens || 0;
  t.cacheWrite += u.cache_creation_input_tokens || 0;
}
// update_plan calls without items move the existing plan: advance, or 1-based done / start.
function movePlan(items, i) {
  const out = items.map((x) => ({ ...x }));
  const on = (v) => v === true || v === 'true';
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.match(/\d+/g) || [] : []).map(Number);
  if (on(i.advance)) {
    for (const x of out) if (x.status === 'in_progress') x.status = 'completed';
    const next = out.find((x) => x.status === 'pending');
    if (next) next.status = 'in_progress';
  }
  for (const n of list(i.done)) if (out[n - 1]) out[n - 1].status = 'completed';
  const start = out[Number(i.start) - 1];
  if (start) start.status = 'in_progress';
  return out;
}
function planFrom(input) {
  const items = Array.isArray(input && input.items) ? input.items : Array.isArray(input && input.todos) ? input.todos : null;
  if (!items) return null;
  return items.slice(0, 60).map((x) => ({
    content: cap(String(x.content || x.title || x.activeForm || ''), 400),
    status: String(x.status || 'pending'),
  }));
}

// ---------------------------------------------------------------- session state
const sessions = new Map(); // key -> state

function newState(project, id) {
  const dir = path.join(ROOT, project, id);
  return {
    key: project + '/' + id,
    project,
    id,
    mainPath: path.join(ROOT, project, id + '.jsonl'),
    dir,
    subDir: path.join(dir, 'subagents'),
    files: new Map(), // path -> {offset, size, mtime}
    metaMtimes: new Map(),
    titleFileMtime: 0,
    customTitle: null,
    posts: [],
    postKeys: new Set(),
    agents: new Map(),
    tuToAgent: new Map(),
    launches: new Map(),
    sideLaunches: new Map(), // start_session tool id -> its input
    sideByLocal: new Map(), // the app's local_ session id -> that input
    seenMain: new Set(),
    plan: null,
    asks: [],
    lastHumanTs: 0,
    coord: { tools: 0, toolCounts: {}, tokens: emptyTokens(), msgIds: new Set(), model: null, effort: null, firstTs: 0, lastTs: 0, lastText: '', lastTool: '' },
    mainMtime: 0,
    lastTs: 0,
    loading: true,
    loadedBytes: 0,
    totalBytes: 0,
    version: 0,
    clients: new Set(),
    watchers: [],
    timer: null,
    pollTimer: null,
    busy: false,
    again: false,
    lastRefresh: 0,
    lastUse: Date.now(),
    ready: null,
  };
}

function ensureAgent(st, id) {
  let a = st.agents.get(id);
  if (!a) {
    a = {
      id,
      toolUseId: null,
      description: '',
      type: '',
      model: '',
      resolvedModel: '',
      modelUsed: '',
      effort: '',
      background: null,
      startTs: 0,
      firstTs: 0,
      lastTs: 0,
      mtime: 0,
      outcome: null, // {kind:'done'|'failed'|'waiting', ts, note}
      finishedMeta: false,
      tools: 0,
      toolCounts: {},
      tokens: emptyTokens(),
      msgIds: new Set(),
      seen: new Set(),
      files: new Map(),
      lastText: '',
      lastTool: '',
      lastActTs: 0,
      plan: null,
      errors: 0,
      prompt: '',
      report: '',
      notifUsage: null,
      inbox: 0,
      hasFile: false,
    };
    st.agents.set(id, a);
  }
  return a;
}
function setOutcome(a, kind, ts, note) {
  if (!a.outcome || ts >= a.outcome.ts || (a.outcome.kind === 'waiting' && kind !== 'waiting')) a.outcome = { kind, ts, note: note || '' };
}
/** What was really written: the app puts its own notes in front of some messages. */
const withoutNotes = (text) => text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>\s*/g, '').trim();
/** Side sessions are messaged by the app's local_ id; show them as the agent they are here. */
function sideTarget(st, from, to, final) {
  if (typeof to !== 'string' || !to.startsWith('local_')) return to;
  const title = (st.sideByLocal.get(to) || {}).title;
  const a = title && [...st.agents.values()].find((x) => x.session && x.description === title);
  return a ? a.id : from !== 'coordinator' ? 'coordinator' : (final && title) || to;
}
function addPost(st, key, p) {
  if (key) {
    if (st.postKeys.has(key)) return null;
    st.postKeys.add(key);
  }
  p.to = sideTarget(st, p.from, p.to);
  p.seq = st.posts.length;
  p.text = cap(p.text);
  st.posts.push(p);
  return p;
}
function addReport(st, agentId, ts, text, status, source) {
  // one report per agent per ~2 minutes regardless of which record carried it
  for (let i = st.posts.length - 1; i >= 0 && i >= st.posts.length - 400; i--) {
    const q = st.posts[i];
    if (q.kind === 'report' && q.from === agentId && Math.abs(q.ts - ts) < 120000) return q;
  }
  const a = ensureAgent(st, agentId);
  if (text) a.report = cap(text);
  return addPost(st, null, { ts, from: agentId, to: 'coordinator', kind: 'report', status: status || 'done', text, source });
}
function launchInfo(st, a, tuid) {
  const L = st.launches.get(tuid);
  if (!L) return;
  const i = L.input || {};
  a.toolUseId = tuid;
  if (!a.description) a.description = String(i.description || '');
  if (!a.type) a.type = String(i.subagent_type || 'general-purpose');
  if (!a.model && i.model) a.model = String(i.model);
  if (!a.effort && i.effort) a.effort = String(i.effort);
  if (a.background == null && i.run_in_background != null) a.background = String(i.run_in_background) === 'true';
  if (!a.startTs) a.startTs = L.ts;
  if (!a.prompt && i.prompt) a.prompt = cap(String(i.prompt));
}

function handlePeer(st, text, ts, fromHint) {
  const m = /<agent-message from="([^"]+)"/.exec(text);
  const from = (m && m[1]) || fromHint;
  if (!from) return;
  const body = text.slice(text.indexOf('<agent-message'));
  const key = 'peer:' + from + ':' + fnv(body.slice(0, 4000));
  if (st.postKeys.has(key)) return;
  st.postKeys.add(key);
  if (/\[Subagent hand-back\]/.test(body)) {
    const a = ensureAgent(st, from);
    const clean = cleanHandback(body);
    setOutcome(a, 'done', ts);
    addReport(st, from, ts, clean, 'done', 'hand-back');
  } else {
    addPost(st, null, { ts, from, to: 'coordinator', kind: 'message', text: cleanHandback(body) });
  }
}

function handleNotification(st, text, ts) {
  const id = tag(text, 'task-id');
  if (!id || !(st.agents.has(id) || RE_AGENT.test(id))) return; // only agent tasks, not shell tasks
  const a = ensureAgent(st, id);
  const status = tag(text, 'status');
  const summary = tag(text, 'summary');
  const result = tag(text, 'result');
  const usage = tag(text, 'usage');
  if (usage) {
    const n = (k) => {
      const mm = new RegExp(k + '[>:\\s]+(\\d+)').exec(usage);
      return mm ? Number(mm[1]) : 0;
    };
    a.notifUsage = { tokens: n('subagent_tokens'), toolUses: n('tool_uses'), durationMs: n('duration_ms') };
  }
  const waiting = /waiting on its own background work|has not reported yet/i.test(summary + ' ' + result);
  let kind = 'done';
  if (status === 'failed') kind = 'failed';
  else if (status === 'killed' || status === 'stopped') kind = 'failed';
  else if (waiting) kind = 'waiting';
  setOutcome(a, kind, ts, kind === 'failed' ? status : waiting ? 'waiting on background work' : '');
  const key = 'notif:' + id + ':' + fnv(text);
  if (kind === 'done' && result && !/delivered to you as a message/i.test(result)) {
    addReport(st, id, ts, result, 'done', 'task-notification');
  } else {
    addPost(st, key, { ts, from: id, to: 'coordinator', kind: 'notify', status: kind, text: [summary, kind === 'done' ? '' : result].filter(Boolean).join('\n\n') });
  }
}

function handleMain(st, r) {
  const ts = tsOf(r);
  if (ts) {
    st.lastTs = Math.max(st.lastTs, ts);
  }
  switch (r.type) {
    case 'custom-title':
      if (typeof r.customTitle === 'string' && r.customTitle) st.customTitle = r.customTitle;
      return;
    case 'attachment': {
      const at = r.attachment;
      if (at && at.type === 'queued_command' && typeof at.prompt === 'string' && at.prompt.includes('<agent-message from=')) handlePeer(st, at.prompt, ts);
      return;
    }
    case 'assistant':
      return mainAssistant(st, r, ts);
    case 'user':
      return mainUser(st, r, ts);
    default:
  }
}

function mainAssistant(st, r, ts) {
  const msg = r.message || {};
  const c = st.coord;
  if (ts) {
    c.firstTs = c.firstTs || ts;
    c.lastTs = Math.max(c.lastTs, ts);
  }
  if (msg.model && msg.model !== '<synthetic>') c.model = msg.model;
  if (r.effort) c.effort = r.effort;
  if (msg.id && !c.msgIds.has(msg.id)) {
    c.msgIds.add(msg.id);
    addUsage(c.tokens, msg.usage);
  }
  if (!Array.isArray(msg.content)) return;
  for (const b of msg.content) {
    if (!b) continue;
    if (b.type === 'text' && b.text) {
      c.lastText = b.text.slice(0, 300);
      continue;
    }
    if (b.type !== 'tool_use' || !b.id || st.seenMain.has(b.id)) continue;
    st.seenMain.add(b.id);
    c.tools++;
    c.toolCounts[b.name] = (c.toolCounts[b.name] || 0) + 1;
    c.lastTool = summarizeTool(b);
    const i = b.input || {};
    if (b.name === 'Agent' || b.name === 'Task') {
      st.launches.set(b.id, { ts, input: i });
      addPost(st, 'brief:' + b.id, {
        ts,
        from: 'coordinator',
        to: 'tu:' + b.id,
        kind: 'brief',
        title: String(i.description || ''),
        text: String(i.prompt || ''),
        meta: { model: i.model || '', effort: i.effort || '', type: i.subagent_type || 'general-purpose', background: String(i.run_in_background) === 'true' },
      });
      const aid = st.tuToAgent.get(b.id);
      if (aid) launchInfo(st, ensureAgent(st, aid), b.id);
    } else if (b.name === 'mcp__ccd_session__start_session') {
      st.sideLaunches.set(b.id, i);
    } else if (b.name === 'SendMessage') {
      const to = String(i.to || i.recipient || '?');
      addPost(st, 'send:' + b.id, { ts, from: 'coordinator', to, kind: 'message', title: String(i.summary || ''), text: typeof i.message === 'string' ? i.message : JSON.stringify(i.message || '') });
      if (st.agents.has(to)) st.agents.get(to).inbox++;
    } else if (b.name === 'mcp__ccd_turn__update_plan' || b.name === 'TodoWrite') {
      const p = planFrom(i);
      if (p) st.plan = { items: p, ts };
      else if (st.plan) st.plan = { items: movePlan(st.plan.items, i), ts };
    } else if (b.name === 'mcp__ccd_turn__wrap_up') {
      // wrap_up also checks off the step that was still in progress
      if (st.plan) st.plan = { items: st.plan.items.map((x) => (x.status === 'in_progress' ? { ...x, status: 'completed' } : x)), ts };
      if (i.ask) {
        const ask = { id: b.id, kind: 'wrap_up', ts, text: String(i.ask), recap: cap(String(i.recap || ''), 2000), options: (Array.isArray(i.actions) ? i.actions : []).map((x) => String((x && x.label) || '')).filter(Boolean), answered: false };
        st.asks.push(ask);
        addPost(st, 'ask:' + b.id, { ts, from: 'coordinator', to: 'human', kind: 'ask', text: (ask.recap ? ask.recap + '\n\n' : '') + '**' + ask.text + '**' + (ask.options.length ? '\n' + ask.options.map((o) => '- ' + o).join('\n') : '') });
      }
    } else if (b.name === 'AskUserQuestion') {
      const qs = Array.isArray(i.questions) ? i.questions : [];
      const text = qs.map((q) => String(q.question || '')).join('\n');
      const options = [];
      for (const q of qs) for (const o of q.options || []) options.push(String(o.label || ''));
      st.asks.push({ id: b.id, kind: 'question', ts, text: cap(text, 4000), recap: '', options: options.slice(0, 12), answered: false });
      addPost(st, 'ask:' + b.id, { ts, from: 'coordinator', to: 'human', kind: 'ask', text: text + (options.length ? '\n' + options.map((o) => '- ' + o).join('\n') : '') });
    } else if (b.name === 'TaskStop') {
      const tid = String(i.task_id || i.shell_id || '');
      if (st.agents.has(tid) || RE_AGENT.test(tid)) {
        const a = ensureAgent(st, tid);
        setOutcome(a, 'failed', ts, 'stopped by coordinator');
      }
    }
  }
}

function mainUser(st, r, ts) {
  const msg = r.message || {};
  const origin = r.origin || {};
  const content = msg.content;
  if (origin.kind === 'human' && !r.isMeta && !r.isCompactSummary) {
    const text = withoutNotes(blockText(content));
    if (text) {
      addPost(st, 'h:' + (r.uuid || fnv(text) + ts), { ts, from: 'human', to: 'coordinator', kind: 'human', text });
      if (ts) st.lastHumanTs = Math.max(st.lastHumanTs, ts);
    }
    return;
  }
  if (origin.kind === 'peer') {
    handlePeer(st, typeof content === 'string' ? content : blockText(content), ts, origin.from);
    return;
  }
  if (origin.kind === 'task-notification' || (typeof content === 'string' && content.startsWith('<task-notification>'))) {
    handleNotification(st, typeof content === 'string' ? content : blockText(content), ts);
    return;
  }
  if (!Array.isArray(content)) return;
  for (const b of content) {
    if (!b || b.type !== 'tool_result') continue;
    const tuid = b.tool_use_id;
    if (st.sideLaunches.has(tuid)) {
      const m = /session_id: (local_[\w-]+)/.exec(blockText(b.content));
      if (m) st.sideByLocal.set(m[1], st.sideLaunches.get(tuid));
      continue;
    }
    const L = st.launches.get(tuid);
    if (L) {
      const tur = r.toolUseResult && typeof r.toolUseResult === 'object' ? r.toolUseResult : {};
      let aid = tur.agentId;
      const txt = blockText(b.content);
      if (!aid) {
        const m = /agentId:\s*(a[0-9a-f]+)/.exec(txt);
        if (m) aid = m[1];
      }
      if (aid) {
        st.tuToAgent.set(tuid, aid);
        const a = ensureAgent(st, aid);
        launchInfo(st, a, tuid);
        if (tur.resolvedModel) a.resolvedModel = tur.resolvedModel;
        if (tur.agentType && !a.type) a.type = tur.agentType;
        if (tur.status === 'completed') {
          const rep = (tur.handbackReport && tur.handbackReport.text) || (/delivered to you as a message/.test(txt) ? '' : txt);
          setOutcome(a, 'done', ts);
          if (rep) addReport(st, aid, ts, rep, 'done', 'agent-result');
        } else if (b.is_error) {
          setOutcome(a, 'failed', ts, 'launch error');
        }
      }
      continue;
    }
    const ask = st.asks.find((x) => x.id === tuid && x.kind === 'question');
    if (ask) ask.answered = true;
  }
}

function handleSub(st, a, r) {
  const ts = tsOf(r);
  if (ts) {
    a.firstTs = a.firstTs || ts;
    a.lastTs = Math.max(a.lastTs, ts);
  }
  if (r.type === 'user') {
    const c = r.message && r.message.content;
    if (!a.prompt && typeof c === 'string' && !r.isMeta) a.prompt = cap(c);
    return;
  }
  if (r.type !== 'assistant') return;
  const msg = r.message || {};
  if (msg.model && msg.model !== '<synthetic>') a.modelUsed = msg.model;
  if (r.effort) a.effortObs = r.effort;
  if (r.isApiErrorMessage || r.error) a.errors++;
  if (msg.id && !a.msgIds.has(msg.id)) {
    a.msgIds.add(msg.id);
    addUsage(a.tokens, msg.usage);
  }
  if (!Array.isArray(msg.content)) return;
  for (const b of msg.content) {
    if (!b) continue;
    if (b.type === 'text' && b.text && b.text.trim()) {
      a.lastText = b.text.trim().slice(0, 400);
      a.lastActTs = ts || a.lastActTs;
      continue;
    }
    if (b.type !== 'tool_use' || !b.id || a.seen.has(b.id)) continue;
    a.seen.add(b.id);
    a.tools++;
    a.toolCounts[b.name] = (a.toolCounts[b.name] || 0) + 1;
    a.lastTool = summarizeTool(b);
    a.lastActTs = ts || a.lastActTs;
    const i = b.input || {};
    if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(b.name)) {
      const p = i.file_path || i.notebook_path;
      if (typeof p === 'string') {
        const f = a.files.get(p) || { via: b.name === 'Write' ? 'write' : 'edit', n: 0 };
        f.n++;
        a.files.set(p, f);
      }
    } else if (b.name === 'Bash' || b.name === 'PowerShell') {
      for (const p of shellTargets(i.command)) {
        if (a.files.size > 400) break;
        const f = a.files.get(p) || { via: 'shell', n: 0 };
        f.n++;
        a.files.set(p, f);
      }
    } else if (b.name === 'SubagentHandback') {
      const text = typeof i.message === 'string' ? i.message : JSON.stringify(i.message || '');
      setOutcome(a, 'done', ts);
      addReport(st, a.id, ts, text, 'done', 'SubagentHandback');
    } else if (b.name === 'SendMessage') {
      addPost(st, 'send:' + b.id, { ts, from: a.id, to: String(i.to || 'coordinator'), kind: 'message', title: String(i.summary || ''), text: typeof i.message === 'string' ? i.message : JSON.stringify(i.message || '') });
    } else if (b.name === 'mcp__ccd_turn__update_plan' || b.name === 'TodoWrite') {
      const p = planFrom(i);
      if (p) a.plan = p;
      else if (a.plan) a.plan = movePlan(a.plan, i);
    }
  }
}

/** A session this one started: its own transcript, shown as one more agent. */
function handleSide(st, a, r) {
  const ts = tsOf(r);
  if (r.type === 'custom-title') {
    if (typeof r.customTitle === 'string' && r.customTitle) a.description = r.customTitle;
    return;
  }
  if (r.type === 'user') {
    if (r.isMeta || r.isCompactSummary || r.toolUseResult) return;
    const text = withoutNotes(blockText(r.message && r.message.content));
    if (!text) return;
    if (!a.prompt) {
      a.prompt = cap(text);
      a.startTs = a.startTs || ts;
      addPost(st, 'brief:' + a.id, { ts, from: 'coordinator', to: a.id, kind: 'brief', title: a.description, text });
    } else if (r.origin && r.origin.kind === 'human') {
      addPost(st, 'h:' + (r.uuid || fnv(text) + ts), { ts, from: 'human', to: a.id, kind: 'message', text });
    }
    return;
  }
  handleSub(st, a, r);
  if (r.type !== 'assistant' || !r.message || r.message.stop_reason !== 'end_turn') return;
  const text = blockText(r.message.content).trim();
  if (!text) return;
  setOutcome(a, 'done', ts);
  addReport(st, a.id, ts, text, 'done', 'side-session');
}

function applyMeta(st, a, m) {
  if (!m || typeof m !== 'object') return;
  if (m.description) a.description = String(m.description);
  if (m.agentType) a.type = String(m.agentType);
  if (m.model && !m.modelNotNamed && !a.model) a.model = String(m.model);
  if (m.effort) a.effort = String(m.effort);
  if (m.requestShape) a.background = m.requestShape === 'background';
  if (m.finished) a.finishedMeta = true;
  if (m.toolUseId) {
    a.toolUseId = String(m.toolUseId);
    st.tuToAgent.set(a.toolUseId, a.id);
    launchInfo(st, a, a.toolUseId);
  }
}

// ---------------------------------------------------------------- incremental reader
// bulky bookkeeping records we never need; skipped before JSON.parse (everything else is parsed)
const SKIP_TOP = new Set(['api-request', 'api-request-blob', 'api-request-shape', 'api-request-route', 'data-flow-records', 'data-flow-incomplete', 'file-history-snapshot', 'file-history-delta', 'queue-operation', 'atis-latch', 'bridge-session', 'relocated', 'last-prompt', 'tools-used', 'agent-name', 'pr-link', 'mode', 'cost-state', 'derived-from']);
async function readIncremental(st, file, onRec, trackProgress) {
  let s;
  try {
    s = await fsp.stat(file);
  } catch {
    return false;
  }
  let f = st.files.get(file);
  if (!f) {
    f = { offset: 0, size: 0, mtime: 0 };
    st.files.set(file, f);
  }
  if (s.size < f.offset) {
    const e = new Error('truncated');
    e.truncated = true;
    throw e;
  }
  f.mtime = s.mtimeMs;
  if (s.size === f.offset) return false;
  const fh = await fsp.open(file, 'r');
  let consumed = false;
  try {
    let pos = f.offset;
    let carry = null;
    const buf = Buffer.allocUnsafe(CHUNK);
    while (pos < s.size) {
      const want = Math.min(CHUNK, s.size - pos);
      const { bytesRead } = await fh.read(buf, 0, want, pos);
      if (!bytesRead) break;
      pos += bytesRead;
      let data = buf.subarray(0, bytesRead);
      if (carry) data = Buffer.concat([carry, data]);
      const last = data.lastIndexOf(10);
      if (last < 0) {
        carry = Buffer.from(data);
        continue;
      }
      let start = 0;
      while (start <= last) {
        const nl = data.indexOf(10, start);
        const end = nl < 0 || nl > last ? last : nl;
        if (end > start) processLine(data, start, end, onRec);
        start = end + 1;
      }
      carry = last + 1 < data.length ? Buffer.from(data.subarray(last + 1)) : null;
      f.offset = pos - (carry ? carry.length : 0);
      consumed = true;
      if (trackProgress) {
        st.loadedBytes += bytesRead;
        progress(st);
      }
      await new Promise((res) => setImmediate(res)); // yield; keeps server responsive
    }
    // a partial trailing line (no newline yet) stays unconsumed and is re-read next time
  } finally {
    await fh.close();
  }
  f.size = s.size;
  return consumed;
}
function processLine(data, start, end, onRec) {
  // cheap pre-filter: top-level bookkeeping records start with {"type":"…"
  if (data[start + 2] === 0x74 && data.toString('latin1', start, start + 9) === '{"type":"') {
    const q = data.indexOf(0x22, start + 9);
    const t = data.toString('latin1', start + 9, q);
    if (SKIP_TOP.has(t)) return;
  }
  let r;
  try {
    r = JSON.parse(data.toString('utf8', start, end));
  } catch {
    return; // corrupt / partial line
  }
  try {
    onRec(r);
  } catch {
    // never let one odd record break the session
  }
}

// ---------------------------------------------------------------- scanning
async function scan(st, initial) {
  let changed = false;
  if (initial) {
    let total = 0;
    try {
      total += (await fsp.stat(st.mainPath)).size;
    } catch {}
    try {
      for (const n of await fsp.readdir(st.subDir)) if (n.endsWith('.jsonl')) total += (await fsp.stat(path.join(st.subDir, n))).size;
    } catch {}
    for (const k of await sideSessions(st.id)) total += k.size;
    st.totalBytes = total;
  }
  // custom title
  try {
    const tp = path.join(st.dir, 'custom-title.json');
    const s = await fsp.stat(tp);
    if (s.mtimeMs !== st.titleFileMtime) {
      st.titleFileMtime = s.mtimeMs;
      const j = JSON.parse(await fsp.readFile(tp, 'utf8'));
      if (j && typeof j.customTitle === 'string' && j.customTitle) st.customTitle = j.customTitle;
      changed = true;
    }
  } catch {}
  // subagent metas first so main-file launches resolve names
  let names = [];
  try {
    names = await fsp.readdir(st.subDir);
  } catch {}
  for (const n of names) {
    const m = /^agent-(a[0-9a-zA-Z]+)\.meta\.json$/.exec(n);
    if (!m) continue;
    const p = path.join(st.subDir, n);
    try {
      const s = await fsp.stat(p);
      if (st.metaMtimes.get(p) === s.mtimeMs) continue;
      st.metaMtimes.set(p, s.mtimeMs);
      applyMeta(st, ensureAgent(st, m[1]), JSON.parse(await fsp.readFile(p, 'utf8')));
      changed = true;
    } catch {}
  }
  if (await readIncremental(st, st.mainPath, (r) => handleMain(st, r), initial)) changed = true;
  try {
    st.mainMtime = (await fsp.stat(st.mainPath)).mtimeMs;
  } catch {}
  for (const n of names) {
    const m = /^agent-(a[0-9a-zA-Z]+)\.jsonl$/.exec(n);
    if (!m) continue;
    const a = ensureAgent(st, m[1]);
    a.hasFile = true;
    const p = path.join(st.subDir, n);
    if (await readIncremental(st, p, (r) => handleSub(st, a, r), initial)) changed = true;
    const f = st.files.get(p);
    if (f && f.mtime !== a.mtime) {
      a.mtime = f.mtime;
      changed = true;
    }
  }
  for (const k of await sideSessions(st.id)) {
    const a = ensureAgent(st, 'a' + k.id.replace(/-/g, '').toLowerCase());
    if (!a.session) {
      a.session = k.project + '/' + k.id;
      a.type = 'side session';
      a.background = true;
      a.hasFile = true;
      changed = true;
    }
    const file = path.join(ROOT, k.project, k.id + '.jsonl');
    const title = (await customTitle(k.project, k.id)) || a.description || (await firstHumanTitle(file));
    if (title && title !== a.description) {
      a.description = title;
      changed = true;
    }
    const launch = [...st.sideByLocal.values()].find((x) => x.title === a.description);
    if (launch && launch.model) a.model = String(launch.model);
    if (await readIncremental(st, file, (r) => handleSide(st, a, r), initial)) changed = true;
    const f = st.files.get(file);
    if (f && f.mtime !== a.mtime) {
      a.mtime = f.mtime;
      changed = true;
    }
  }
  if (st.sideByLocal.size) for (const p of st.posts) p.to = sideTarget(st, p.from, p.to, true);
  return changed;
}

async function refresh(st) {
  if (st.busy) {
    st.again = true;
    return;
  }
  st.busy = true;
  try {
    const initial = st.loading;
    let changed;
    try {
      changed = await scan(st, initial);
    } catch (e) {
      if (e && e.truncated) {
        // file rewritten — start over cleanly
        const fresh = newState(st.project, st.id);
        for (const k of Object.keys(fresh)) if (!['clients', 'watchers', 'pollTimer', 'timer', 'busy', 'ready'].includes(k)) st[k] = fresh[k];
        st.busy = false;
        return refresh(st);
      }
      throw e;
    }
    st.lastRefresh = Date.now();
    if (initial) {
      st.loading = false;
      changed = true;
    }
    if (changed) {
      st.version++;
      st.lastSig = statusSig(st);
      broadcast(st);
    }
  } catch (e) {
    console.error('[swarm] refresh failed', e && e.message);
  } finally {
    st.busy = false;
    if (st.again) {
      st.again = false;
      schedule(st);
    }
  }
}
function schedule(st, delay = 400) {
  if (st.timer) return;
  const wait = Math.max(delay, st.lastRefresh + 1000 - Date.now());
  st.timer = setTimeout(() => {
    st.timer = null;
    refresh(st);
  }, wait);
}

function startWatching(st) {
  if (st.demo) return;
  if (st.watchers.length || st.pollTimer) return;
  const add = (dir, filter) => {
    try {
      const w = fs.watch(dir, { persistent: false }, (_ev, name) => {
        if (!filter || !name || filter(String(name))) schedule(st);
      });
      w.on('error', () => {});
      st.watchers.push(w);
    } catch {}
  };
  add(path.join(ROOT, st.project), (n) => n === st.id + '.jsonl');
  add(st.dir);
  add(st.subDir);
  // polling fallback (cheap stats only; reads only when sizes change)
  st.pollTimer = setInterval(() => schedule(st, 0), POLL_MS);
}
function stopWatching(st) {
  for (const w of st.watchers) {
    try {
      w.close();
    } catch {}
  }
  st.watchers = [];
  if (st.pollTimer) clearInterval(st.pollTimer);
  st.pollTimer = null;
}

async function getSession(project, id) {
  const key = project + '/' + id;
  let st = sessions.get(key);
  if (!st) {
    st = newState(project, id);
    sessions.set(key, st);
    st.ready = refresh(st);
    // LRU eviction of idle sessions
    if (sessions.size > MAX_CACHED) {
      const idle = [...sessions.values()].filter((x) => x !== st && x.clients.size === 0).sort((x, y) => x.lastUse - y.lastUse);
      while (sessions.size > MAX_CACHED && idle.length) {
        const v = idle.shift();
        stopWatching(v);
        sessions.delete(v.key);
      }
    }
  }
  st.lastUse = Date.now();
  return st;
}

// ---------------------------------------------------------------- serialization
function agentStatus(a, now) {
  const recent = a.mtime && now - a.mtime < RUNNING_MS;
  const o = a.outcome;
  if (o && !(recent && a.lastActTs > o.ts + 5000)) return o.kind;
  if (recent) return 'running';
  if (a.finishedMeta) return 'done';
  return a.hasFile || a.startTs ? 'waiting' : 'waiting';
}
/** Something is being written: here, or in a session this one started. */
const isLive = (st, now) => now - Math.max(st.mainMtime, ...[...st.agents.values()].map((a) => (a.session ? a.mtime : 0))) < LIVE_MS;
function serAgent(a, now) {
  const status = agentStatus(a, now);
  const plan = a.plan ? { done: a.plan.filter((x) => x.status === 'completed').length, total: a.plan.length, items: a.plan } : null;
  return {
    id: a.id,
    toolUseId: a.toolUseId,
    description: a.description || a.id,
    type: a.type || 'general-purpose',
    model: a.model || '', // requested on the Agent call ('' = not specified)
    modelObserved: a.modelUsed || a.resolvedModel || '',
    effort: a.effort || '', // requested on the Agent call ('' = default)
    effortObserved: a.effortObs || '',
    resumed: !!(a.outcome && a.outcome.kind === 'done' && a.lastActTs > a.outcome.ts + 5000),
    background: a.background,
    session: a.session || '', // a side session has a page of its own
    startTs: a.startTs || a.firstTs,
    firstTs: a.firstTs,
    lastTs: a.lastTs,
    mtime: a.mtime,
    status,
    outcome: a.outcome,
    tools: a.tools,
    toolCounts: a.toolCounts,
    tokens: a.tokens,
    notifUsage: a.notifUsage,
    filesCount: a.files.size,
    lastText: a.lastText,
    lastTool: a.lastTool,
    lastActTs: a.lastActTs,
    plan,
    errors: a.errors,
    inbox: a.inbox,
    hasReport: !!a.report,
  };
}
function snapshot(st, fromSeq) {
  const now = Date.now();
  const agents = [...st.agents.values()].filter((a) => a.description || a.hasFile || a.toolUseId).map((a) => serAgent(a, now));
  let pending = st.asks.filter((x) => !x.answered && x.ts > st.lastHumanTs);
  const lastWrap = pending.filter((x) => x.kind === 'wrap_up').pop();
  pending = pending.filter((x) => x.kind !== 'wrap_up' || x === lastWrap);
  const firstHuman = st.posts.find((p) => p.kind === 'human');
  const humans = st.posts.filter((p) => p.kind === 'human');
  const firstAgentTs = agents.reduce((m, a) => (a.startTs && (!m || a.startTs < m) ? a.startTs : m), 0);
  let request = null;
  if (firstAgentTs) for (const h of humans) if (h.ts <= firstAgentTs) request = h;
  request = request || firstHuman || null;
  const c = st.coord;
  return {
    type: fromSeq ? 'delta' : 'snap',
    v: st.version,
    now,
    meta: {
      key: st.key,
      project: st.project,
      id: st.id,
      title: st.customTitle || (firstHuman ? firstHuman.text.split('\n')[0].slice(0, 120) : st.id),
      live: isLive(st, now),
      mainMtime: st.mainMtime,
      lastTs: st.lastTs,
      loading: st.loading,
      request: request ? { ts: request.ts, text: cap(request.text, 3000) } : null,
      latestHuman: humans.length ? { ts: humans[humans.length - 1].ts, text: cap(humans[humans.length - 1].text, 1500) } : null,
      lastHumanTs: st.lastHumanTs,
    },
    coord: { tools: c.tools, toolCounts: c.toolCounts, tokens: c.tokens, model: c.model, effort: c.effort, firstTs: c.firstTs, lastTs: c.lastTs, lastText: c.lastText, lastTool: c.lastTool },
    plan: st.plan,
    asks: pending.map((x) => ({ id: x.id, kind: x.kind, ts: x.ts, text: x.text, recap: x.recap, options: x.options })),
    agents,
    postsFrom: fromSeq || 0,
    posts: st.posts.slice(fromSeq || 0),
    totalPosts: st.posts.length,
  };
}
function agentDetail(st, id) {
  const a = st.agents.get(id);
  if (!a) return null;
  return {
    id,
    prompt: a.prompt,
    report: a.report,
    files: [...a.files.entries()].slice(0, 400).map(([p, f]) => ({ path: p, via: f.via, n: f.n })),
    toolCounts: a.toolCounts,
    plan: a.plan,
    lastText: a.lastText,
  };
}

// ---------------------------------------------------------------- SSE
function send(res, obj) {
  try {
    res.write('data: ' + JSON.stringify(obj) + '\n\n');
    return true;
  } catch {
    return false;
  }
}
function broadcast(st) {
  for (const cl of st.clients) {
    const payload = snapshot(st, cl.sent);
    payload.type = cl.sent ? 'delta' : 'snap';
    if (!send(cl.res, payload)) st.clients.delete(cl);
    else cl.sent = st.posts.length;
  }
}
const progressAt = new Map();
function progress(st) {
  const now = Date.now();
  if (now - (progressAt.get(st.key) || 0) < 400) return;
  progressAt.set(st.key, now);
  for (const cl of st.clients) send(cl.res, { type: 'progress', loaded: st.loadedBytes, total: st.totalBytes });
}
function statusSig(st) {
  const now = Date.now();
  let sig = String(isLive(st, now));
  for (const ag of st.agents.values()) sig += ag.id + agentStatus(ag, now);
  return sig;
}
setInterval(() => {
  for (const st of sessions.values()) {
    if (!st.clients.size || st.loading) continue;
    // statuses/live dot are time-dependent: push a delta when they flip without any file change
    const sig = statusSig(st);
    if (sig !== st.lastSig) {
      st.lastSig = sig;
      st.version++;
      broadcast(st);
    } else for (const cl of st.clients) if (!send(cl.res, { type: 'tick', now: Date.now() })) st.clients.delete(cl);
  }
}, 30000).unref();

// ---------------------------------------------------------------- session list
const titleCache = new Map(); // path -> {mtimeKey, title}
async function firstHumanTitle(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(512 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const lines = buf.toString('utf8', 0, bytesRead).split('\n');
    let custom = null;
    let human = null;
    for (const l of lines) {
      if (!custom && l.startsWith('{"type":"custom-title"')) {
        try {
          { const c = JSON.parse(l).customTitle; if (typeof c === 'string') custom = c; }
        } catch {}
      }
      if (!human && l.includes('"type":"user"') && !l.includes('"isMeta":true')) {
        try {
          const r = JSON.parse(l);
          const c = r.message && r.message.content;
          const t = typeof c === 'string' ? c : blockText(c);
          if ((r.origin ? r.origin.kind === 'human' : true) && t && !t.startsWith('<') && !r.toolUseResult) human = t;
        } catch {}
      }
      if (custom) break;
    }
    return (custom || human || '').split('\n')[0].slice(0, 140);
  } catch {
    return '';
  } finally {
    if (fh) await fh.close();
  }
}
async function customTitle(project, id) {
  try {
    const c = JSON.parse(await fsp.readFile(path.join(ROOT, project, id, 'custom-title.json'), 'utf8'));
    return c && typeof c.customTitle === 'string' ? c.customTitle : '';
  } catch {
    return '';
  }
}
const parentCache = new Map(); // path -> id of the session that started it, '' = none
/** A session started by another one names it in a derived-from record at the top of its transcript. */
async function parentOf(file, id) {
  if (parentCache.has(file)) return parentCache.get(file);
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(16 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const lines = buf.toString('utf8', 0, bytesRead).split('\n');
    if (lines.length < 2) return ''; // still being written
    let parent = '';
    for (const l of lines.slice(0, -1)) {
      if (!l.startsWith('{"type":"derived-from"')) continue;
      const from = (JSON.parse(l).sessions || []).find((x) => x && x.via === 'launch' && x.id !== id && RE_SESSION.test(x.id));
      if (from) parent = from.id;
    }
    parentCache.set(file, parent);
    return parent;
  } catch {
    return '';
  } finally {
    if (fh) await fh.close();
  }
}
async function allSessions() {
  const out = [];
  let projects = [];
  try {
    projects = await fsp.readdir(ROOT, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const p of projects) {
    if (!p.isDirectory() || !RE_PROJECT.test(p.name)) continue;
    let files = [];
    try {
      files = await fsp.readdir(path.join(ROOT, p.name));
    } catch {
      continue;
    }
    for (const f of files) {
      if (!f.endsWith('.jsonl')) continue;
      const id = f.slice(0, -6);
      if (!RE_SESSION.test(id)) continue;
      try {
        const s = await fsp.stat(path.join(ROOT, p.name, f));
        out.push({ project: p.name, id, mtime: s.mtimeMs, size: s.size, parent: await parentOf(path.join(ROOT, p.name, f), id) });
      } catch {}
    }
  }
  return out;
}
let sideIndex = { at: 0, list: [] };
async function sideSessions(id) {
  if (Date.now() - sideIndex.at > 4000) sideIndex = { at: Date.now(), list: (await allSessions()).filter((x) => x.parent) };
  return sideIndex.list.filter((x) => x.parent === id);
}
/** Newest first; the sessions a session started follow it, one level deeper. */
function nest(all) {
  const ids = new Set(all.map((x) => x.id));
  const kids = new Map();
  for (const x of all) if (x.parent && ids.has(x.parent)) kids.set(x.parent, [...(kids.get(x.parent) || []), x]);
  const out = [];
  const seen = new Set();
  const newest = (x, path = []) => (path.includes(x.id) ? 0 : Math.max(x.mtime, ...(kids.get(x.id) || []).map((k) => newest(k, [...path, x.id]))));
  const add = (x, depth) => {
    if (seen.has(x.id)) return;
    seen.add(x.id);
    const mine = (kids.get(x.id) || []).sort((a, b) => b.mtime - a.mtime);
    out.push({ ...x, depth, side: mine.length });
    for (const k of mine) add(k, depth + 1);
  };
  const byNew = all.map((x) => [newest(x), x]).sort((a, b) => b[0] - a[0]);
  for (const [, x] of byNew) if (!x.parent || !ids.has(x.parent)) add(x, 0);
  for (const [, x] of byNew) add(x, 0);
  return out;
}
async function listSessions(limit = 80) {
  const top = nest(await allSessions()).slice(0, limit);
  for (const s of top) {
    const dir = path.join(ROOT, s.project, s.id);
    try {
      s.agents = (await fsp.readdir(path.join(dir, 'subagents'))).filter((n) => n.endsWith('.jsonl')).length;
    } catch {
      s.agents = 0;
    }
    s.agents += s.side;
    let title = await customTitle(s.project, s.id);
    if (!title) {
      const file = path.join(ROOT, s.project, s.id + '.jsonl');
      const c = titleCache.get(file);
      if (c) title = c;
      else {
        title = await firstHumanTitle(file);
        titleCache.set(file, title);
      }
    }
    s.title = String(title || s.id);
  }
  return top;
}

// ---------------------------------------------------------------- demo (synthetic, fictional data only)
const DEMO_PROJECT = 'demo-acme-recipes';
const DEMO_ID = '00000000-0000-4000-8000-00000000d3e0';
let demoSt = null;
function demoListing() {
  return { project: DEMO_PROJECT, id: DEMO_ID, title: 'Acme Recipes: v2 launch sprint (demo)', agents: 6, mtime: Date.now(), size: 0 };
}
function demoState() {
  if (demoSt) return demoSt;
  const st = newState(DEMO_PROJECT, DEMO_ID);
  st.demo = true;
  const T0 = Date.now() - 82 * 60000;
  const at = (min) => new Date(T0 + min * 60000).toISOString();
  let n = 0;
  const uid = () => 'demo-' + ++n;
  const usage = (i, o) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: i * 18, cache_creation_input_tokens: i * 2 });
  const asst = (min, blocks, model, effort) => ({ type: 'assistant', timestamp: at(min), uuid: uid(), effort: effort || 'medium', message: { id: 'msg_' + uid(), model: model || 'claude-opus-4-5', content: blocks, usage: usage(900 + n * 7, 400 + n * 3) } });
  const tool = (name, input, id) => ({ type: 'tool_use', id: id || 'toolu_' + uid(), name, input });
  const human = (min, text) => ({ type: 'user', timestamp: at(min), uuid: uid(), origin: { kind: 'human' }, message: { role: 'user', content: text } });
  const result = (min, tuid, tur, text) => ({ type: 'user', timestamp: at(min), uuid: uid(), toolUseResult: tur, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tuid, content: [{ type: 'text', text: text || 'ok' }] }] } });
  const handback = (min, from, report) => ({ type: 'user', timestamp: at(min), uuid: uid(), origin: { kind: 'peer', from }, message: { role: 'user', content: `Another Claude session sent a message:\n<agent-message from="${from}">\n[Subagent hand-back] The text below is the final report of a subagent. The report follows:\n` + report.split('\n').map((l) => '  ' + l).join('\n') + '\n</agent-message>' } });
  const notif = (min, id, status, summary, res) => ({ type: 'user', timestamp: at(min), uuid: uid(), origin: { kind: 'task-notification' }, message: { role: 'user', content: `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n<result>${res}</result>\n</task-notification>` } });
  const AG = [
    { id: 'a1000000000000aa1', d: 'Track A: Recipe API & schema', model: 'sonnet', effort: 'medium', start: 6, prompt: '## Task\nDesign and implement the v2 recipe API.\n\n- Add `servings`, `prepMinutes` and `tags[]` to the schema\n- Keep v1 endpoints working (deprecation header only)\n- Write contract tests for every endpoint\n\nDo not touch the mobile app. Report: endpoints added, test count, open questions.' },
    { id: 'a1000000000000bb2', d: 'Track B: Mobile recipe screens', model: 'sonnet', start: 7, prompt: 'Build the new recipe detail and shopping-list screens in the mobile app against the v2 API mock. Follow the design tokens in `ui/tokens.ts`. Add snapshot tests. Report screenshots paths and test results.' },
    { id: 'a1000000000000cc3', d: 'Track C: Search index & ranking', model: 'sonnet', start: 8, prompt: 'Rebuild the search index with the new `tags[]` field and tune ranking so exact title matches win. Produce a before/after relevance table on the 40 fixture queries.' },
    { id: 'a1000000000000dd4', d: 'Track D: Load test harness', model: 'haiku', start: 20, prompt: 'Create a k6-style load test for the recipe API (p95 < 300 ms at 200 rps) and run it against the local stack.' },
    { id: 'a1000000000000ee5', d: 'Track E: Docs & changelog', model: 'sonnet', effort: 'low', start: 21, prompt: 'Update the public API docs and CHANGELOG for v2. Keep it short; link every new field to an example.' },
    { id: 'a1000000000000ff6', d: 'Read framework release notes', type: 'web-fetch', start: 4, fg: true, prompt: 'Summarise the breaking changes in the UI framework 5.0 release notes that affect navigation and list virtualisation.' },
  ];
  const recs = [];
  recs.push({ type: 'custom-title', customTitle: 'Acme Recipes: v2 launch sprint (demo)' });
  recs.push(human(0, 'Plan and run the v2 launch sprint: API, mobile screens, search, load tests and docs in parallel. Coordinate the agents, check their work, and ask me before anything goes to staging.'));
  const planItems = (done) => ['Split the sprint into parallel tracks', 'Recipe API & schema', 'Mobile screens', 'Search index & ranking', 'Load test the API', 'Docs & changelog', 'Staging rollout (needs approval)'].map((c, i) => ({ content: c, status: i < done ? 'completed' : i === done ? 'in_progress' : 'pending' }));
  recs.push(asst(2, [tool('mcp__ccd_turn__update_plan', { items: planItems(0) })]));
  const tus = {};
  for (const a of AG) {
    const tuid = 'toolu_launch_' + a.id.slice(-3);
    tus[a.id] = tuid;
    recs.push(asst(a.start, [tool('Agent', { description: a.d, prompt: a.prompt, subagent_type: a.type || 'general-purpose', ...(a.model ? { model: a.model } : {}), ...(a.effort ? { effort: a.effort } : {}), ...(a.fg ? {} : { run_in_background: 'true' }) }, tuid)]));
    if (!a.fg) recs.push(result(a.start, tuid, { isAsync: true, status: 'async_launched', agentId: a.id, resolvedModel: 'claude-' + a.model + '-4-5' }, 'Async agent launched.'));
  }
  recs.push(result(5, tus.a1000000000000ff6, { status: 'completed', agentId: 'a1000000000000ff6', handbackReport: { text: '**UI framework 5.0: breaking changes that matter here**\n\n- Stack navigator: `headerMode` removed, use per-screen `header` instead\n- `FlatList` virtualisation now requires stable `keyExtractor`\n- Gesture handler must be the root view\n\nNothing blocks Track B; two small migrations needed.' } }, 'Report delivered.'));
  recs.push(asst(9, [tool('mcp__ccd_turn__update_plan', { items: planItems(1) })]));
  recs.push(asst(12, [tool('SendMessage', { to: 'a1000000000000bb2', summary: 'Framework 5.0 migration notes', message: 'Heads-up from the release notes: replace `headerMode` with per-screen `header`, and give every `FlatList` a stable `keyExtractor`. Gesture handler must wrap the root view.' })]));
  recs.push(notif(31, 'a1000000000000cc3', 'completed', 'Agent "Track C: Search index & ranking" is waiting on its own background work', 'This agent has not reported yet: it is waiting on its own background work (index rebuild, ~20 min).'));
  recs.push(notif(38, 'a1000000000000dd4', 'failed', 'Agent "Track D: Load test harness" failed', 'Local stack did not start: port 5432 already in use (another Postgres instance). No load numbers collected.'));
  recs.push(handback(44, 'a1000000000000aa1', '## Track A done\n\nAdded `servings`, `prepMinutes`, `tags[]` and three endpoints:\n\n- `GET /v2/recipes?tag=`\n- `GET /v2/recipes/:id`\n- `POST /v2/recipes/:id/scale` (servings → ingredient amounts)\n\nv1 still served with a `Deprecation` header. **48 contract tests, all green.**\n\nOpen question: should `scale` round to kitchen units (½ tsp) or keep decimals?'));
  recs.push(asst(45, [tool('mcp__ccd_turn__update_plan', { items: planItems(2) })]));
  recs.push(handback(52, 'a1000000000000ee5', 'Docs updated for all v2 fields with examples; CHANGELOG entry added under 2.0.0. One TODO left: the `scale` endpoint rounding rule is undecided, documented as "decimals for now".'));
  recs.push(asst(55, [tool('SendMessage', { to: 'a1000000000000ee5', summary: 'Add migration guide section', message: 'Please add a short "Migrating from v1" section with a before/after request example.' })]));
  recs.push(human(60, 'Load tests failing on port 5432 is fine, I had another DB running. Stopped it now.'));
  recs.push(asst(61, [tool('SendMessage', { to: 'a1000000000000cc3', summary: 'Index rebuild status?', message: 'Status check: is the index rebuild finished? If yes, post the before/after relevance table.' })]));
  recs.push(asst(78, [{ type: 'text', text: 'Track A is done and verified; mobile screens are still in progress.' }, tool('mcp__ccd_turn__wrap_up', { recap: 'API v2 is done and its 48 contract tests pass. Mobile screens are halfway, search is rebuilding its index, and docs are updated. The load test failed only because another database held the port; it can rerun now.', ask: 'Deploy the v2 API to staging now, or wait for the load test rerun?', actions: [{ label: 'Deploy to staging' }, { label: 'Wait for load test' }] })]));
  for (const r of recs) handleMain(st, r);
  // subagent transcripts
  const sub = {
    a1000000000000aa1: [
      [7, 'Read', { file_path: 'src/api/schema.ts' }],
      [9, 'Edit', { file_path: 'src/api/schema.ts' }],
      [14, 'Write', { file_path: 'src/api/v2/recipes.ts' }],
      [18, 'Write', { file_path: 'src/api/v2/scale.ts' }],
      [25, 'Write', { file_path: 'tests/contract/recipes.v2.test.ts' }],
      [30, 'Bash', { command: 'npm test -- contract', description: 'Run contract tests' }],
      [41, 'Bash', { command: 'npm test', description: 'Run full test suite' }],
      [44, 'SubagentHandback', { message: 'see hand-back' }],
    ],
    a1000000000000bb2: [
      [8, 'TodoWrite', { todos: [{ content: 'Recipe detail screen', status: 'completed' }, { content: 'Shopping list screen', status: 'completed' }, { content: 'Servings stepper', status: 'in_progress' }, { content: 'Snapshot tests', status: 'pending' }] }],
      [15, 'Write', { file_path: 'app/screens/RecipeDetail.tsx' }],
      [27, 'Write', { file_path: 'app/screens/ShoppingList.tsx' }],
      [40, 'Edit', { file_path: 'app/navigation/stack.tsx' }],
      [66, 'Write', { file_path: 'app/components/ServingsStepper.tsx' }],
      [81, 'Bash', { command: 'npm run test:ui -- --updateSnapshot', description: 'Update UI snapshots' }],
    ],
    a1000000000000cc3: [
      [9, 'Read', { file_path: 'search/index.ts' }],
      [16, 'Edit', { file_path: 'search/index.ts' }],
      [22, 'Edit', { file_path: 'search/rank.ts' }],
      [29, 'Monitor', { description: 'Wait for index rebuild to finish' }],
    ],
    a1000000000000dd4: [
      [21, 'Write', { file_path: 'load/recipes.load.js' }],
      [30, 'Bash', { command: 'docker compose up -d db api', description: 'Start local stack' }],
      [36, 'Bash', { command: 'docker compose logs db | tail -20', description: 'Inspect db startup failure' }],
    ],
    a1000000000000ee5: [
      [23, 'Read', { file_path: 'docs/api/README.md' }],
      [33, 'Edit', { file_path: 'docs/api/recipes.md' }],
      [47, 'Edit', { file_path: 'CHANGELOG.md' }],
      [52, 'SubagentHandback', { message: 'Docs updated for all v2 fields with examples; CHANGELOG entry added under 2.0.0. One TODO left: the `scale` endpoint rounding rule is undecided, documented as "decimals for now".' }],
      [58, 'Edit', { file_path: 'docs/api/migrating-from-v1.md' }],
      [63, 'Write', { file_path: 'docs/api/examples/v1-to-v2.http' }],
    ],
    a1000000000000ff6: [[4, 'WebFetch', { url: 'https://example.com/ui-framework/5.0/release-notes' }], [5, 'SubagentHandback', { message: 'see hand-back' }]],
  };
  for (const a of AG) {
    const ag = ensureAgent(st, a.id);
    applyMeta(st, ag, { description: a.d, agentType: a.type || 'general-purpose', model: a.model, effort: a.effort, requestShape: a.fg ? 'foreground' : 'background', toolUseId: tus[a.id], finished: a.fg || undefined, modelNotNamed: !a.model });
    ag.hasFile = true;
    const model = 'claude-' + (a.model || 'haiku') + '-4-5';
    handleSub(st, ag, { type: 'user', timestamp: at(a.start), message: { content: a.prompt } });
    for (const [min, name, input] of sub[a.id]) {
      if (name === 'SubagentHandback' && input.message === 'see hand-back') continue; // report already delivered via main transcript
      handleSub(st, ag, { type: 'assistant', timestamp: at(min), effort: a.effort || 'medium', message: { id: 'msg_' + uid(), model, content: [{ type: 'text', text: 'Working on ' + (input.file_path || input.description || name) }, tool(name, input)], usage: usage(1200 + min * 40, 300 + min * 9) } });
    }
    ag.mtime = T0 + sub[a.id][sub[a.id].length - 1][0] * 60000;
  }
  const keepAlive = () => {
    const now = Date.now();
    st.mainMtime = now - 20000;
    ensureAgent(st, 'a1000000000000bb2').mtime = now - 30000;
  };
  keepAlive();
  setInterval(keepAlive, 20000).unref();
  st.loading = false;
  st.version = 1;
  st.ready = Promise.resolve();
  demoSt = st;
  sessions.set(st.key, st);
  return st;
}

// ---------------------------------------------------------------- HTTP
function parseKey(q) {
  const s = q.get('s') || '';
  const i = s.indexOf('/');
  if (i < 0) return null;
  const project = s.slice(0, i);
  const id = s.slice(i + 1);
  if (!RE_PROJECT.test(project) || !RE_SESSION.test(id) || project.includes('..')) return null;
  const full = path.resolve(ROOT, project, id + '.jsonl');
  if (!full.startsWith(path.resolve(ROOT) + path.sep)) return null;
  return { project, id };
}
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ...SEC_HEADERS });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host || '');
    const hn = host.replace(/:\d+$/, '');
    if (!/^(127\.0\.0\.1|localhost|\[::1\])$/i.test(hn) && (LOOPBACK || hn.toLowerCase() !== HOST.toLowerCase())) {
      res.writeHead(403);
      return res.end('forbidden');
    }
    if (req.method !== 'GET') {
      res.writeHead(405);
      return res.end();
    }
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const p = u.pathname;
    const asset = p === '/' ? 'index.html' : (/^\/ui\/((?:vendor\/)?[a-z0-9.-]+\.(?:js|css|woff2))$/.exec(p) || [])[1];
    if (asset && !(DEMO && u.searchParams.get('snapshot') === '1')) {
      const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2' };
      let body;
      try {
        body = await fsp.readFile(new URL('./ui/' + asset, import.meta.url));
      } catch {
        res.writeHead(404, SEC_HEADERS);
        return res.end('not found');
      }
      res.writeHead(200, {
        'Content-Type': types[asset.split('.').pop()],
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
        ...SEC_HEADERS,
      });
      return res.end(body);
    }
    if (p === '/' || p === '/classic') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
        ...SEC_HEADERS,
      });
      if (DEMO && u.searchParams.get('snapshot') === '1') {
        const snap = JSON.stringify(snapshot(demoState(), 0)).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
        return res.end(PAGE.replace('<script>(', () => '<script>window.__SWARM_SNAP__=' + snap + ';</script><script>('));
      }
      return res.end(PAGE);
    }
    if (p === '/api/health') return json(res, 200, { ok: true, pid: process.pid, port: PORT, demo: DEMO, sessionsCached: sessions.size });
    if (p === '/api/sessions') return json(res, 200, { sessions: DEMO ? [demoListing()] : await listSessions() });
    if (p === '/api/session' || p === '/api/agent' || p === '/events') {
      let k = DEMO ? { project: DEMO_PROJECT, id: DEMO_ID } : parseKey(u.searchParams);
      if (!k && p !== '/api/agent') {
        const list = await listSessions(40);
        const pick = list.find((x) => x.agents > 0 && !x.depth) || list[0];
        if (pick) k = { project: pick.project, id: pick.id };
      }
      if (!k) return json(res, 404, { error: 'no session' });
      if (!DEMO) {
        try {
          await fsp.stat(path.join(ROOT, k.project, k.id + '.jsonl'));
        } catch {
          return json(res, 404, { error: 'session not found' });
        }
      }
      const st = DEMO ? demoState() : await getSession(k.project, k.id);
      if (p === '/api/session') {
        await st.ready;
        return json(res, 200, snapshot(st, 0));
      }
      if (p === '/api/agent') {
        await st.ready;
        const id = u.searchParams.get('id') || '';
        const d = RE_AGENT.test(id) ? agentDetail(st, id) : null;
        return d ? json(res, 200, d) : json(res, 404, { error: 'unknown agent' });
      }
      // SSE
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', ...SEC_HEADERS });
      res.write('retry: 3000\n\n');
      const cl = { res, sent: 0 };
      st.clients.add(cl);
      startWatching(st);
      if (st.loading) send(res, { type: 'progress', loaded: st.loadedBytes, total: st.totalBytes, key: st.key });
      else {
        send(res, snapshot(st, 0));
        cl.sent = st.posts.length;
      }
      req.on('close', () => {
        st.clients.delete(cl);
        if (!st.clients.size) {
          setTimeout(() => {
            if (!st.clients.size) stopWatching(st);
          }, 60000).unref();
        }
      });
      return;
    }
    res.writeHead(404, SEC_HEADERS);
    res.end('not found');
  } catch (e) {
    try {
      json(res, 500, { error: String((e && e.message) || e) });
    } catch {}
  }
});

// ---------------------------------------------------------------- page
const CSS = `
:root{--bg:#0d1016;--bg2:#10141c;--card:#141922;--card2:#181e29;--line:#222a37;--line2:#2c3646;--text:#e9edf4;--sub:#9aa5b8;--faint:#5f6b80;
--teal:#3ddbb4;--tealbg:rgba(61,219,180,.10);--sky:#6aa8ff;--skybg:rgba(106,168,255,.12);--honey:#f5b942;--honeybg:rgba(245,185,66,.09);
--lav:#b49cff;--lavbg:rgba(180,156,255,.12);--coral:#ff6f6f;--coralbg:rgba(255,111,111,.12);--r:12px}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 ui-sans-serif,system-ui,"Segoe UI",Roboto,sans-serif}
body{background:radial-gradient(1200px 500px at 70% -10%,rgba(61,219,180,.06),transparent 60%),radial-gradient(900px 400px at -10% 10%,rgba(106,168,255,.05),transparent 60%),var(--bg);min-height:100vh}
a{color:var(--sky)}button,select,input{font:inherit;color:inherit}
.wrap{max-width:1080px;margin:0 auto;padding:0 20px 60px}header .wrap{padding-bottom:0}
header{position:sticky;top:0;z-index:5;background:rgba(13,16,22,.88);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.hrow{display:flex;align-items:center;gap:14px;padding:14px 0 6px}
.logo{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.3px;color:var(--sub);font-size:12px;text-transform:uppercase}
.logo svg{display:block}
h1{font-size:18px;margin:0;font-weight:700;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.live{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--faint);white-space:nowrap}
.live i{width:8px;height:8px;border-radius:50%;background:var(--faint);display:inline-block}
.live.on{color:var(--teal)}.live.on i{background:var(--teal);box-shadow:0 0 0 0 rgba(61,219,180,.6);animation:pulse 2.4s ease-out infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(61,219,180,.55)}70%{box-shadow:0 0 0 7px rgba(61,219,180,0)}100%{box-shadow:0 0 0 0 rgba(61,219,180,0)}}
select.pick{max-width:340px;background:var(--card);border:1px solid var(--line2);border-radius:8px;padding:5px 8px;font-size:12px;color:var(--sub)}
nav{display:flex;gap:4px}
nav button{background:none;border:0;padding:8px 12px 10px;color:var(--sub);cursor:pointer;border-bottom:2px solid transparent;font-weight:600}
nav button:hover{color:var(--text)}nav button.on{color:var(--text);border-bottom-color:var(--teal)}
nav .n{display:inline-block;min-width:18px;padding:0 6px;margin-left:6px;border-radius:9px;background:var(--card2);color:var(--faint);font-size:11px;font-weight:600;text-align:center}
nav button.on .n{background:var(--tealbg);color:var(--teal)}
.sub{color:var(--sub)}.faint{color:var(--faint)}
.card{background:linear-gradient(180deg,var(--card),var(--bg2));border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;margin:12px 0}
.lbl{font-size:11px;letter-spacing:.9px;text-transform:uppercase;color:var(--faint);font-weight:700;margin-bottom:6px}
.goal{font-size:16px;font-weight:700;margin:2px 0 4px;white-space:pre-wrap;word-break:break-word}
.row{display:flex;align-items:center;gap:10px}.grow{flex:1;min-width:0}
.h2{font-size:13px;font-weight:700;margin:22px 0 4px;color:var(--sub);text-transform:uppercase;letter-spacing:.8px}
.dot{width:8px;height:8px;border-radius:50%;display:inline-block;flex:none}
.s-running{color:var(--sky)}.s-done{color:var(--teal)}.s-waiting{color:var(--lav)}.s-failed{color:var(--coral)}
.d-running{background:var(--sky);animation:pulseS 1.8s ease-in-out infinite}.d-done{background:var(--teal)}.d-waiting{background:var(--lav)}.d-failed{background:var(--coral)}
@keyframes pulseS{50%{opacity:.35}}
.chip{display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border-radius:999px;font-size:11px;border:1px solid var(--line2);color:var(--sub);background:rgba(255,255,255,.02);white-space:nowrap}
.chip.m{border-color:rgba(106,168,255,.35);color:#a9c8ff}.chip.e{border-color:rgba(180,156,255,.35);color:#cfc0ff}
.stat{font-weight:600;font-size:12px}
.needs{border-color:rgba(245,185,66,.55);background:linear-gradient(180deg,rgba(245,185,66,.08),rgba(245,185,66,.02))}
.needs .item{background:rgba(0,0,0,.25);border:1px solid rgba(245,185,66,.18);border-radius:10px;padding:10px 12px;margin-top:8px}
.needs .q{font-weight:700}.opt{display:inline-block;margin:6px 6px 0 0;padding:2px 9px;border-radius:7px;border:1px solid rgba(245,185,66,.35);color:var(--honey);font-size:12px}
.empty{color:var(--faint);font-style:italic}
.thread{cursor:pointer;transition:border-color .15s}.thread:hover{border-color:var(--line2)}
.thread .t{font-weight:700}.thread .desc{color:var(--sub);font-size:13px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{width:64px;height:4px;border-radius:3px;background:var(--line2);overflow:hidden;flex:none}.bar>i{display:block;height:100%;background:var(--teal);border-radius:3px}
.chev{color:var(--faint);transition:transform .15s}.open .chev{transform:rotate(90deg)}
.detail{margin-top:12px;border-top:1px dashed var(--line2);padding-top:10px;cursor:auto}
.files{font:12px/1.6 ui-monospace,Consolas,monospace;color:var(--sub);max-height:220px;overflow:auto}
.plan li{list-style:none;margin:3px 0;display:flex;gap:8px}.plan{padding:0;margin:6px 0 0}
.pi{width:16px;flex:none;text-align:center}
.av{display:inline-block;vertical-align:middle;border-radius:7px;flex:none}
/* board */
.tools{display:flex;gap:8px;margin:14px 0 4px;align-items:center}
.search{flex:1;display:flex;align-items:center;gap:8px;background:var(--card);border:1px solid var(--line2);border-radius:10px;padding:7px 10px}
.search input{flex:1;background:none;border:0;outline:0}
.tools select{background:var(--card);border:1px solid var(--line2);border-radius:10px;padding:7px 10px;color:var(--sub)}
.post{position:relative}
.ph{display:flex;align-items:center;gap:8px;font-size:13px}
.who{font-weight:700}.arrow{color:var(--faint)}
.pn{color:var(--faint);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.pt{font-weight:700;margin:8px 0 2px}
.body{margin-top:8px;color:#d6dce7;word-break:break-word;overflow-wrap:anywhere}
.body.clamp{max-height:230px;overflow:hidden;-webkit-mask-image:linear-gradient(180deg,#000 65%,transparent);mask-image:linear-gradient(180deg,#000 65%,transparent)}
.more{background:none;border:0;color:var(--sky);cursor:pointer;padding:4px 0;font-size:12px;font-weight:600}
.body p{margin:4px 0}.body ul{margin:4px 0;padding-left:20px}.body li{margin:2px 0}
.body code{font:12px ui-monospace,Consolas,monospace;background:rgba(255,255,255,.06);border:1px solid var(--line);padding:0 4px;border-radius:5px}
.body pre{font:12px/1.5 ui-monospace,Consolas,monospace;background:#0a0d12;border:1px solid var(--line);padding:8px 10px;border-radius:8px;overflow:auto;max-height:340px;white-space:pre}
.body .hd{font-weight:800;margin:10px 0 4px}.body .hd1{font-size:16px}.body .hd2{font-size:15px}.body .hd3{font-size:14px}
.k-brief{border-left:3px solid var(--sky)}.k-report{border-left:3px solid var(--teal)}.k-human{border-left:3px solid var(--honey)}.k-ask{border-left:3px solid var(--honey)}.k-message{border-left:3px solid var(--lav)}.k-notify{border-left:3px solid var(--line2)}
.k-report.st-failed,.k-notify.st-failed{border-left-color:var(--coral)}
.badge{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;padding:1px 7px;border-radius:6px}
.b-brief{background:var(--skybg);color:var(--sky)}.b-report{background:var(--tealbg);color:var(--teal)}.b-human,.b-ask{background:var(--honeybg);color:var(--honey)}.b-message{background:var(--lavbg);color:var(--lav)}.b-notify{background:rgba(255,255,255,.05);color:var(--sub)}.b-failed{background:var(--coralbg);color:var(--coral)}.b-waiting{background:var(--lavbg);color:var(--lav)}
mark{background:rgba(245,185,66,.35);color:inherit;border-radius:3px}
/* members */
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;color:var(--faint);font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:.7px;padding:8px;border-bottom:1px solid var(--line2);white-space:nowrap;cursor:pointer}
td{padding:8px;border-bottom:1px solid var(--line);vertical-align:middle}
tr:hover td{background:rgba(255,255,255,.015)}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.tblwrap{overflow:auto;border:1px solid var(--line);border-radius:var(--r);background:var(--card);margin-top:14px}
/* graph */
.rbar{display:flex;align-items:center;gap:6px;margin:14px 0 6px}
.ib{width:30px;height:30px;border-radius:8px;border:1px solid var(--line2);background:var(--card);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;color:var(--sub)}
.ib:hover{color:var(--text);border-color:var(--faint)}.ib.play{background:var(--tealbg);border-color:rgba(61,219,180,.4);color:var(--teal)}
input[type=range]{flex:1;accent-color:var(--teal)}
.lv{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--faint);cursor:pointer;border:1px solid var(--line2);border-radius:999px;padding:4px 10px;background:var(--card)}
.lv.on{color:var(--teal);border-color:rgba(61,219,180,.45)}.lv i{width:7px;height:7px;border-radius:50%;background:currentColor}
.seg{display:inline-flex;border:1px solid var(--line2);border-radius:9px;overflow:hidden;background:var(--card)}
.seg button{border:0;background:none;padding:5px 12px;color:var(--sub);cursor:pointer;font-weight:600;font-size:12px}.seg button.on{background:var(--card2);color:var(--text)}
.gmeta{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--sub);margin-bottom:6px}
.gwrap{border:1px solid var(--line);border-radius:var(--r);background:radial-gradient(600px 400px at 50% 45%,rgba(61,219,180,.05),transparent 70%),var(--bg2);overflow:hidden}
svg.hive{display:block;width:100%;height:auto;max-height:72vh}
.hex{cursor:pointer}.hex:hover polygon.hx{fill:#1a2130}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--sub);margin-top:10px}
.legend span{display:inline-flex;align-items:center;gap:6px}
.now{font-size:12px;color:var(--sub);margin:8px 0;min-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.loading{padding:60px 0;text-align:center;color:var(--sub)}
.pbar{width:280px;height:4px;background:var(--line2);border-radius:3px;margin:12px auto;overflow:hidden}.pbar i{display:block;height:100%;background:var(--teal)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:760px){.cols{grid-template-columns:1fr}.hide-s{display:none}}
`;

// Model id -> human name: claude-sonnet-5-5 -> "Sonnet 5.5", claude-3-5-haiku-20241022 -> "Haiku 3.5",
// bare aliases (sonnet/opus/haiku/fable) -> "Sonnet"; anything unrecognised is returned verbatim.
// Kept self-contained: it is also serialized into the page.
function prettyModel(id) {
  const s = String(id == null ? '' : id).trim();
  if (!s) return '';
  const cap1 = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  const base = s.replace(/^(?:anthropic[./]|us\.anthropic\.|eu\.anthropic\.)/i, '').replace(/\[[^\]]*\]$/, '').replace(/(?:-v\d+(?::\d+)?|@\d{8})$/i, '');
  let m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-(\d{8}))?$/i.exec(base);
  if (m) return cap1(m[1]) + ' ' + m[2] + (m[3] ? '.' + m[3] : '');
  m = /^claude-(\d{1,2})(?:-(\d{1,2}))?-([a-z]+)(?:-(\d{8}))?$/i.exec(base);
  if (m) return cap1(m[3]) + ' ' + m[1] + (m[2] ? '.' + m[2] : '');
  if (/^(opus|sonnet|haiku|fable)$/i.test(base)) return cap1(base);
  return s;
}

// Client code: written as a normal function so `node --check` covers it; serialized into the page.
function clientMain() {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const S = { meta: null, agents: [], posts: [], plan: null, asks: [], coord: {}, now: Date.now(), skew: 0 };
  const HASH = (location.hash || '#overview').slice(1).split('-');
  const UI = { tab: HASH[0], open: new Set(), expandedPosts: new Set(), q: '', who: '', details: {}, sort: 'startTs', sortDir: 1, idx: null, live: true, playing: null, mode: HASH[1] === 'mentions' ? 'mentions' : 'hive', boardLimit: 200, selHex: null };
  const params = new URLSearchParams(location.search);
  const sessionKey = params.get('s') || '';

  // ---------- utils
  const fmtTime = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '–');
  const fmtDT = (t) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');
  const now = () => Date.now() + S.skew;
  function ago(t) {
    if (!t) return '';
    const s = Math.max(0, Math.round((now() - t) / 1000));
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    return Math.round(s / 86400) + 'd ago';
  }
  function dur(ms) {
    if (!ms || ms < 0) return '–';
    const s = Math.round(ms / 1000);
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm ' + (s % 60) + 's';
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }
  const kfmt = (n) => (!n ? '0' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n));
  const totTok = (t) => (t ? t.input + t.output + t.cacheRead + t.cacheWrite : 0);
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function modelInfo(a) {
    const req = a.model || '';
    const obs = a.modelObserved || '';
    if (req) {
      const rp = prettyModel(req);
      const op = obs ? prettyModel(obs) : '';
      // "sonnet" requested, "claude-sonnet-5-5" observed -> "Sonnet 5.5"
      const label = op && !/\d/.test(rp) && op.toLowerCase().startsWith(rp.toLowerCase() + ' ') ? op : rp;
      return { label, observedOnly: false, title: 'requested: ' + req + (obs ? ' · observed: ' + obs : '') };
    }
    if (obs) return { label: prettyModel(obs), observedOnly: true, title: 'not set on the Agent call; observed in the transcript: ' + obs };
    return null;
  }
  const modelChip = (a) => {
    const m = modelInfo(a);
    return m ? `<span class="chip m" title="${esc(m.title)}">${esc(m.label)}${m.observedOnly ? ' <span class="faint">obs</span>' : ''}</span>` : '';
  };
  const effortChip = (a) => (a.effort ? `<span class="chip e" title="requested on the Agent call">${esc(a.effort)}</span>` : `<span class="chip" title="no effort set on the Agent call${a.effortObserved ? '; per-turn effort observed in the transcript: ' + esc(a.effortObserved) : ''}"><span class="faint">default</span>${a.effortObserved ? ' · <span style="color:#8f86b8">' + esc(a.effortObserved) + '</span>' : ''}</span>`);
  const statusText = (a) => statusLabel[a.status] + (a.resumed ? ' · resumed' : '');
  const shortModel = (m) => prettyModel(m);

  // ---------- avatars: mirrored 5x5 pixel sprite + initials
  function initials(name) {
    const m = /track\s+([a-z0-9])/i.exec(name);
    if (m) return 'T' + m[1].toUpperCase();
    const w = String(name).replace(/[^\p{L}\p{N} ]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
    return ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
  }
  function avatar(id, name, size, opts) {
    opts = opts || {};
    const h = hash(String(id));
    const hue = opts.hue != null ? opts.hue : h % 360;
    let px = '';
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 3; x++) {
        if ((h >> (y * 3 + x)) & 1) {
          px += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
          if (x < 2) px += `<rect x="${4 - x}" y="${y}" width="1" height="1"/>`;
        }
      }
    const label = opts.label != null ? opts.label : initials(name);
    return `<svg class="av" width="${size}" height="${size}" viewBox="0 0 5 5" ${opts.xy || ''} style="opacity:${opts.dim ? 0.35 : 1}" shape-rendering="crispEdges"><title>${esc(name)}</title><rect width="5" height="5" rx="1" fill="hsl(${hue} 38% 17%)"/><g fill="hsl(${hue} 70% 58%)" opacity=".55">${px}</g><text x="2.5" y="3.35" text-anchor="middle" font-size="2.1" font-weight="800" fill="#fff" font-family="ui-sans-serif,system-ui,sans-serif" style="paint-order:stroke" stroke="hsl(${hue} 40% 12%)" stroke-width=".35">${esc(label)}</text></svg>`;
  }

  // ---------- markdown-ish (input is escaped first; only our own tags are produced)
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
  }
  function md(src, hl) {
    const lines = String(src || '').split('\n');
    const out = [];
    let code = null;
    let list = false;
    const closeList = () => {
      if (list) out.push('</ul>');
      list = false;
    };
    for (const line of lines) {
      if (/^\s*```/.test(line)) {
        if (code) {
          out.push('<pre>' + esc(code.join('\n')) + '</pre>');
          code = null;
        } else {
          closeList();
          code = [];
        }
        continue;
      }
      if (code) {
        code.push(line);
        continue;
      }
      let m;
      if ((m = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line))) {
        closeList();
        out.push(`<div class="hd hd${Math.min(3, m[1].length)}">${inline(m[2])}</div>`);
      } else if ((m = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
        if (!list) out.push('<ul>');
        list = true;
        out.push('<li>' + inline(m[1]) + '</li>');
      } else if (/^\s*\|.*\|\s*$/.test(line)) {
        closeList();
        out.push('<pre style="margin:0;padding:2px 8px;border-radius:0;max-height:none">' + esc(line) + '</pre>');
      } else if (!line.trim()) {
        closeList();
      } else {
        closeList();
        out.push('<p>' + inline(line) + '</p>');
      }
    }
    if (code) out.push('<pre>' + esc(code.join('\n')) + '</pre>');
    closeList();
    let html = out.join('');
    if (hl) {
      const re = new RegExp('(' + esc(hl).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
      html = html.replace(/>([^<]+)</g, (all, txt) => '>' + txt.replace(re, '<mark>$1</mark>') + '<');
    }
    return html;
  }

  // ---------- derived model
  let D = null;
  function derive() {
    const agents = S.agents.slice().sort((a, b) => (a.startTs || a.firstTs || 0) - (b.startTs || b.firstTs || 0));
    const byId = new Map();
    const byTu = new Map();
    const used = new Map();
    for (const a of agents) {
      let h =
        String(a.description || a.id)
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 26)
          .replace(/-$/, '') || a.id.slice(0, 8);
      const n = (used.get(h) || 0) + 1;
      used.set(h, n);
      if (n > 1) h += '-' + n;
      a.handle = h;
      byId.set(a.id, a);
      if (a.toolUseId) byTu.set(a.toolUseId, a);
    }
    const resolve = (k) => {
      if (k === 'coordinator' || k === 'human') return { key: k, name: k, kind: k };
      if (k && k.startsWith('tu:')) {
        const a = byTu.get(k.slice(3));
        return a ? { key: a.id, name: a.handle, kind: 'agent', a } : { key: k, name: 'new-agent', kind: 'agent' };
      }
      const a = byId.get(k) || agents.find((x) => x.handle === k || x.description === k);
      return a ? { key: a.id, name: a.handle, kind: 'agent', a } : { key: k, name: String(k || '?'), kind: 'other' };
    };
    const posts = S.posts.slice().sort((a, b) => a.ts - b.ts || a.seq - b.seq);
    posts.forEach((p, i) => {
      p.n = i + 1;
      p.F = resolve(p.from);
      p.T = resolve(p.to);
    });
    // workstreams: group by description prefix "X: ..." when shared, one-off fetchers into "Other"
    const groups = new Map();
    const prefixCount = new Map();
    const pref = (a) => {
      const m = /^([^:]{2,30}):\s/.exec(a.description || '');
      return m ? m[1].trim() : null;
    };
    for (const a of agents) {
      const p = pref(a);
      if (p) prefixCount.set(p.toLowerCase(), (prefixCount.get(p.toLowerCase()) || 0) + 1);
    }
    const many = agents.length > 14;
    for (const a of agents) {
      const p = pref(a);
      let key;
      let title;
      if (a.type === 'web-fetch' || a.type === 'claude-code-guide' || (many && a.background === false)) {
        key = '~other';
        title = 'Other';
      } else if (p && prefixCount.get(p.toLowerCase()) > 1 && !/^track\s+[a-z0-9]+$/i.test(p)) {
        key = 'p:' + p.toLowerCase();
        title = p;
      } else {
        key = 'd:' + String(a.description || a.id).toLowerCase();
        title = a.description || a.id;
      }
      if (!groups.has(key)) groups.set(key, { key, title, members: [] });
      groups.get(key).members.push(a);
    }
    const ws = [...groups.values()].sort((x, y) => (x.key === '~other') - (y.key === '~other'));
    for (const g of ws) {
      const st = g.members.map((m) => m.status);
      g.status = st.includes('failed') ? 'failed' : st.includes('running') ? 'running' : st.includes('waiting') ? 'waiting' : 'done';
      g.done = st.filter((s) => s === 'done').length;
      g.startTs = Math.min(...g.members.map((m) => m.startTs || m.firstTs || Infinity));
      g.lastAct = Math.max(...g.members.map((m) => m.lastActTs || m.lastTs || 0));
    }
    D = { agents, byId, byTu, resolve, posts, ws };
  }
  const nameOf = (r) => '@' + esc(r.name);
  const avFor = (r, size) => (r.kind === 'coordinator' ? avatar('coordinator', 'Coordinator', size, { hue: 168, label: '◆' }) : r.kind === 'human' ? avatar('human', 'You', size, { hue: 40, label: '☺' }) : avatar(r.key, r.a ? r.a.description : r.name, size));

  // ---------- header
  function renderHeader() {
    const m = S.meta;
    $('#title').textContent = m ? m.title : 'Swarm';
    document.title = (m ? m.title + ' · ' : '') + 'Swarm';
    const lv = $('#live');
    const on = m && m.live;
    lv.className = 'live' + (on ? ' on' : '');
    lv.innerHTML = '<i></i>' + (on ? 'Live' : m && m.mainMtime ? 'Idle · ' + esc(ago(m.mainMtime)) : '');
    const counts = { overview: S.asks.length || '', board: S.posts.length, members: S.agents.length + 1, graph: '' };
    for (const b of document.querySelectorAll('nav button')) {
      const t = b.dataset.tab;
      b.className = t === UI.tab ? 'on' : '';
      b.innerHTML = esc(b.dataset.label) + (counts[t] !== '' ? `<span class="n">${esc(counts[t])}</span>` : '');
    }
  }

  // ---------- overview
  const statusLabel = { running: 'Running', done: 'Done', waiting: 'Waiting', failed: 'Failed' };
  function planHtml(items) {
    const ic = { completed: '<span class="pi s-done">✓</span>', in_progress: '<span class="pi s-running">◐</span>', pending: '<span class="pi faint">○</span>' };
    return '<ul class="plan">' + items.map((x) => `<li>${ic[x.status] || ic.pending}<span class="${x.status === 'completed' ? 'sub' : ''}">${inline(x.content)}</span></li>`).join('') + '</ul>';
  }
  function renderOverview() {
    const m = S.meta;
    const plan = S.plan && S.plan.items ? S.plan.items : null;
    const done = plan ? plan.filter((x) => x.status === 'completed').length : 0;
    const cur = plan ? plan.find((x) => x.status === 'in_progress') : null;
    const running = D.agents.filter((a) => a.status === 'running').length;
    let h = '';
    h += `<div class="card"><div class="lbl">Goal</div><div class="goal">${esc(cur ? cur.content : m.request ? m.request.text.split('\n')[0].slice(0, 220) : m.title)}</div>`;
    if (m.request) h += `<div class="sub" style="font-size:13px;white-space:pre-wrap;max-height:4.5em;overflow:hidden">${esc(m.request.text.slice(0, 600))}</div><div class="faint" style="font-size:12px;margin-top:4px">Request from you · ${esc(fmtDT(m.request.ts))}</div>`;
    h += '</div>';
    h += `<div class="card row" style="padding:10px 16px"><span class="dot d-done"></span><div class="grow"><b>${plan ? done + ' of ' + plan.length : '–'}</b> <span class="sub">tasks done</span>${plan ? ' <span class="faint" style="font-size:12px">· plan updated ' + esc(ago(S.plan.ts)) + '</span>' : ' <span class="faint">(no plan yet)</span>'}</div>`;
    if (S.asks.length) h += `<span class="stat" style="color:var(--honey)">● ${S.asks.length} needs you</span>`;
    h += `<span class="faint stat">${running} running · ${D.agents.length} agents</span></div>`;
    if (plan) h += `<details class="card" style="padding:10px 16px"><summary class="sub" style="cursor:pointer">Coordinator task list</summary>${planHtml(plan)}</details>`;
    h += `<div class="h2">Threads</div>`;
    // needs you
    h += `<div class="card ${S.asks.length ? 'needs' : ''}"><div class="row"><span class="dot" style="background:${S.asks.length ? 'var(--honey)' : 'var(--line2)'}"></span><b class="grow">Needs you</b><span class="faint">${S.asks.length}</span></div>`;
    if (!S.asks.length) h += `<div class="empty" style="margin-top:6px">Nothing is waiting on you.</div>`;
    for (const a of S.asks) {
      h += `<div class="item"><div class="q">${esc(a.text)}</div>${a.recap ? `<div class="sub" style="font-size:13px;margin-top:4px">${esc(a.recap.slice(0, 500))}</div>` : ''}<div>${a.options.map((o) => `<span class="opt">${esc(o)}</span>`).join('')}</div><div class="faint" style="font-size:12px;margin-top:6px">The coordinator asked · ${esc(ago(a.ts))}</div></div>`;
    }
    h += '</div>';
    if (!D.agents.length) h += `<div class="card empty">No subagents in this session yet.</div>`;
    const order = { running: 0, waiting: 1, failed: 2, done: 3 };
    const agents = D.agents.slice().sort((x, y) => order[x.status] - order[y.status] || (y.lastActTs || y.lastTs) - (x.lastActTs || x.lastTs));
    for (const a of agents) h += threadCard(a);
    h += `<div class="h2">The team</div><div class="card row">${avatar('coordinator', 'Coordinator', 44, { hue: 168, label: '◆' })}<div class="grow"><b>Coordinator</b> <span class="chip m" title="${esc(S.coord.model || '')}">${esc(shortModel(S.coord.model))}</span> ${S.coord.effort ? `<span class="chip e">${esc(S.coord.effort)}</span>` : ''}<div class="sub" style="font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(S.coord.lastTool || S.coord.lastText || '')}</div></div><span class="faint" style="font-size:12px">${kfmt(S.coord.tools)} tool calls · ${kfmt(totTok(S.coord.tokens))} tok</span></div>`;
    $('#main').innerHTML = h;
  }
  function progressOf(a) {
    if (a.plan && a.plan.total) return { d: a.plan.done, t: a.plan.total };
    if (a.status === 'done') return { d: 1, t: 1 };
    return null;
  }
  function threadCard(a) {
    const open = UI.open.has(a.id);
    const p = progressOf(a);
    const act = a.lastTool || a.lastText || '';
    let h = `<div class="card thread ${open ? 'open' : ''}" data-open="${esc(a.id)}"><div class="row">${avatar(a.id, a.description, 34)}<div class="grow"><div class="row" style="gap:8px;flex-wrap:wrap"><span class="dot d-${a.status}"></span><span class="t">${esc(a.description)}</span><span class="stat s-${a.status}">${esc(statusText(a))}</span>${a.outcome && a.outcome.note && a.outcome.kind === a.status ? `<span class="faint" style="font-size:12px">${esc(a.outcome.note)}</span>` : ''}</div>`;
    h += `<div class="desc">${esc(ago(a.lastActTs || a.lastTs))}${act ? ' · ' + esc(act.split('\n')[0]) : ''}</div></div>`;
    h += `<span class="hide-s">${modelChip(a)} ${effortChip(a)}</span>`;
    if (p) h += `<div class="bar" title="${p.d}/${p.t}"><i style="width:${Math.round((100 * p.d) / p.t)}%"></i></div><span class="faint" style="font-size:12px;min-width:28px">${p.d}/${p.t}</span>`;
    h += `<span class="chev">›</span></div>`;
    if (open) {
      const d = UI.details[a.id];
      h += `<div class="detail" data-stop="1">`;
      h += `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px"><span class="chip">@${esc(a.handle)}</span><span class="chip">${esc(a.type)}</span><span class="chip">${a.background ? 'background' : 'foreground'}</span><span class="chip">started ${esc(fmtDT(a.startTs))}</span><span class="chip">${a.tools} tool calls</span><span class="chip">${a.filesCount} files</span><span class="chip">${kfmt(totTok(a.tokens) || (a.notifUsage && a.notifUsage.tokens))} tokens</span></div>`;
      if (!d) h += `<div class="faint">Loading…</div>`;
      else {
        if (a.plan) h += `<div class="lbl" style="margin-top:8px">Agent plan</div>${planHtml(a.plan.items)}`;
        h += `<div class="lbl" style="margin-top:10px">Brief</div>${postBody('brief-' + a.id, d.prompt || '(no brief recorded)')}`;
        h += `<div class="lbl" style="margin-top:10px">Final report</div>${d.report ? postBody('rep-' + a.id, d.report) : `<div class="empty">${a.status === 'done' ? 'Finished without a hand-back report.' : 'Not reported yet.'}${d.lastText ? ' Last words:' : ''}</div>${d.lastText ? postBody('lt-' + a.id, d.lastText) : ''}`}`;
        h += `<div class="lbl" style="margin-top:10px">Files touched (${d.files.length})</div>`;
        h += d.files.length ? `<div class="files">${d.files.map((f) => `<div>${esc(f.path)} <span class="faint">${esc(f.via)}${f.n > 1 ? ' ×' + f.n : ''}</span></div>`).join('')}</div>` : `<div class="empty">None recorded (Write/Edit or shell redirects).</div>`;
        const tc = Object.entries(d.toolCounts || {}).sort((x, y) => y[1] - x[1]);
        if (tc.length) h += `<div class="lbl" style="margin-top:10px">Tools</div><div>${tc.map(([k, v]) => `<span class="chip" style="margin:0 4px 4px 0">${esc(k)} ${v}</span>`).join('')}</div>`;
      }
      h += `</div>`;
    }
    return h + '</div>';
  }
  async function loadDetail(id) {
    try {
      const r = await fetch('/api/agent?s=' + encodeURIComponent(S.meta.key) + '&id=' + encodeURIComponent(id));
      if (r.ok) UI.details[id] = await r.json();
    } catch {}
    render();
  }

  // ---------- board
  function postBody(id, text, hl) {
    const long = text.length > 1100 || text.split('\n').length > 16;
    const exp = UI.expandedPosts.has(id);
    return `<div class="body ${long && !exp ? 'clamp' : ''}">${md(text, hl)}</div>${long ? `<button class="more" data-exp="${esc(id)}">${exp ? 'Show less' : 'Show more'}</button>` : ''}`;
  }
  const kindLabel = { brief: 'Task brief', report: 'Report', human: 'You', ask: 'Question', message: 'Message', notify: 'Update' };
  function renderBoard() {
    const q = UI.q.trim().toLowerCase();
    let posts = D.posts;
    if (UI.who) posts = posts.filter((p) => p.F.key === UI.who || p.T.key === UI.who);
    if (q) posts = posts.filter((p) => (p.text + ' ' + (p.title || '') + ' ' + p.F.name + ' ' + p.T.name).toLowerCase().includes(q));
    const total = posts.length;
    const shown = posts.slice(-UI.boardLimit).reverse();
    const opts = [`<option value="">Everyone</option>`, `<option value="coordinator">@coordinator</option>`, `<option value="human">@human</option>`].concat(D.agents.map((a) => `<option value="${esc(a.id)}">@${esc(a.handle)}</option>`));
    let h = `<div class="tools"><label class="search"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" style="color:var(--faint)"><circle cx="7" cy="7" r="5"/><path d="M11 11l3.5 3.5"/></svg><input id="q" placeholder="Search posts…" value="${esc(UI.q)}" autocomplete="off"></label><select id="who" title="Filter by agent">${opts.join('')}</select></div>`;
    h += `<div class="faint" style="font-size:12px;margin:6px 2px">${total} post${total === 1 ? '' : 's'}${total > shown.length ? ` · showing newest ${shown.length}` : ''} · newest first</div>`;
    for (const p of shown) {
      const st = p.status && p.status !== 'done' ? p.status : '';
      h += `<div class="card post k-${p.kind} ${st ? 'st-' + st : ''}"><div class="ph">${avFor(p.F, 22)}<span class="who">${nameOf(p.F)}</span><span class="arrow">→</span><span class="who">${nameOf(p.T)}</span><span class="badge b-${st || p.kind}">${esc(st ? (st === 'failed' ? 'Failed' : 'Waiting') : p.kind === 'report' ? 'Done' : kindLabel[p.kind] || p.kind)}</span><span class="grow"></span><span class="pn">#${p.n} · ${esc(fmtDT(p.ts))}</span></div>`;
      if (p.title) h += `<div class="pt">${md(p.title, q).replace(/^<p>|<\/p>$/g, '')}</div>`;
      if (p.meta) h += `<div style="margin-top:4px">${p.T.a ? modelChip(p.T.a) + ' ' : p.meta.model ? `<span class="chip m" title="${esc(p.meta.model)}">${esc(prettyModel(p.meta.model))}</span> ` : ''}${p.meta.effort ? `<span class="chip e">${esc(p.meta.effort)}</span> ` : ''}<span class="chip">${esc(p.meta.type)}</span> <span class="chip">${p.meta.background ? 'background' : 'foreground'}</span></div>`;
      h += postBody('p' + p.seq, p.text || '', q);
      h += '</div>';
    }
    if (total > shown.length) h += `<button class="more" id="older">Show ${Math.min(200, total - shown.length)} older posts</button>`;
    if (!total) h += `<div class="card empty">No posts match.</div>`;
    const main = $('#main');
    const hadFocus = document.activeElement && document.activeElement.id === 'q';
    const caret = hadFocus ? document.activeElement.selectionStart : 0;
    main.innerHTML = h;
    $('#who').value = UI.who;
    if (hadFocus) {
      const i = $('#q');
      i.focus();
      i.setSelectionRange(caret, caret);
    }
  }

  // ---------- members
  function renderMembers() {
    const c = S.coord;
    const rows = D.agents.map((a) => {
      const end = a.status === 'running' ? now() : a.outcome ? a.outcome.ts : a.lastTs;
      return { a, name: a.handle, desc: a.description, model: (modelInfo(a) || { label: '' }).label, effort: a.effort || '', type: a.type, startTs: a.startTs || a.firstTs || 0, dur: end - (a.startTs || a.firstTs || end), tools: a.tools, files: a.filesCount, status: a.status, tokens: totTok(a.tokens) || (a.notifUsage ? a.notifUsage.tokens : 0), out: a.tokens.output };
    });
    const k = UI.sort;
    rows.sort((x, y) => (x[k] > y[k] ? 1 : x[k] < y[k] ? -1 : 0) * UI.sortDir);
    const cols = [['name', 'Name'], ['model', 'Model'], ['effort', 'Effort'], ['type', 'Type'], ['startTs', 'Started'], ['dur', 'Duration'], ['tools', 'Tools'], ['files', 'Files'], ['status', 'Status'], ['tokens', 'Tokens'], ['out', 'Out']];
    let h = `<div class="tblwrap"><table><thead><tr>${cols.map(([k2, l]) => `<th data-sort="${k2}" class="${['startTs', 'dur', 'tools', 'files', 'tokens', 'out'].includes(k2) ? 'num' : ''}">${l}${UI.sort === k2 ? (UI.sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>`;
    h += `<tr><td><div class="row">${avatar('coordinator', 'Coordinator', 26, { hue: 168, label: '◆' })}<div><b>@coordinator</b><div class="faint" style="font-size:12px">main conversation</div></div></div></td><td>${esc(shortModel(c.model))}</td><td>${esc(c.effort || '')}</td><td>coordinator</td><td class="num">${esc(fmtDT(c.firstTs))}</td><td class="num">${dur(c.lastTs - c.firstTs)}</td><td class="num">${c.tools}</td><td class="num">–</td><td><span class="stat ${S.meta.live ? 's-running' : 'faint'}">${S.meta.live ? 'Active' : 'Idle'}</span></td><td class="num">${kfmt(totTok(c.tokens))}</td><td class="num">${kfmt(c.tokens.output)}</td></tr>`;
    for (const r of rows) {
      h += `<tr><td><div class="row">${avatar(r.a.id, r.desc, 26)}<div style="min-width:0"><b>@${esc(r.name)}</b><div class="faint" style="font-size:12px;max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.desc)}</div></div></div></td><td>${modelChip(r.a)}</td><td>${effortChip(r.a)}</td><td>${esc(r.type)}${r.a.background === false ? ' <span class="faint">(fg)</span>' : ''}</td><td class="num">${esc(fmtDT(r.startTs))}</td><td class="num">${dur(r.dur)}</td><td class="num">${r.tools}</td><td class="num">${r.files}</td><td><span class="dot d-${r.status}"></span> <span class="stat s-${r.status}">${esc(statusText(r.a))}</span></td><td class="num">${kfmt(r.tokens)}</td><td class="num">${kfmt(r.out)}</td></tr>`;
    }
    h += '</tbody></table></div><div class="faint" style="font-size:12px;margin-top:8px">Tokens = input + output + cache read + cache write, summed over unique assistant messages in each transcript. Files = Write/Edit targets plus shell redirect targets (heuristic).</div>';
    $('#main').innerHTML = h;
  }

  // ---------- graph
  const SC = { running: '#6aa8ff', done: '#3ddbb4', waiting: '#b49cff', failed: '#ff6f6f' };
  function ringCoords(n) {
    const dirs = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    const out = [];
    for (let k = 1; out.length < n; k++) {
      let q = -k;
      let r = k; // start at direction 4 * k
      for (let side = 0; side < 6 && out.length < n; side++)
        for (let s = 0; s < k && out.length < n; s++) {
          out.push([q, r]);
          q += dirs[side][0];
          r += dirs[side][1];
        }
    }
    return out;
  }
  function stateAt(t) {
    // per-agent status as of replay time t (null = live)
    const m = new Map();
    for (const a of D.agents) {
      if (t == null) {
        m.set(a.id, { status: a.status, active: true });
        continue;
      }
      const st = a.startTs || a.firstTs || 0;
      if (!st || st > t) m.set(a.id, { status: 'waiting', active: false });
      else if (a.outcome && a.outcome.ts <= t) m.set(a.id, { status: a.outcome.kind, active: true });
      else m.set(a.id, { status: 'running', active: true });
    }
    return m;
  }
  function wrap(s, n, lines) {
    const w = String(s).split(/\s+/);
    const out = [];
    let cur = '';
    for (const x of w) {
      if ((cur + ' ' + x).trim().length > n && cur) {
        out.push(cur);
        cur = x;
      } else cur = (cur + ' ' + x).trim();
    }
    if (cur) out.push(cur);
    if (out.length > lines) {
      out.length = lines;
      out[lines - 1] = out[lines - 1].slice(0, n - 1) + '…';
    }
    return out;
  }
  function renderGraph() {
    const firstStart = D.agents.reduce((m, a) => { const t = a.startTs || a.firstTs; return t && (!m || t < m) ? t : m; }, 0);
    const posts = firstStart ? D.posts.filter((p) => p.ts >= firstStart - 30 * 60000) : D.posts;
    D.rposts = posts;
    if (UI.idx == null || UI.live) UI.idx = posts.length;
    UI.idx = Math.max(0, Math.min(posts.length, UI.idx));
    const t = UI.live || UI.idx >= posts.length ? null : UI.idx > 0 ? posts[UI.idx - 1].ts : (posts[0] ? posts[0].ts - 1 : 0);
    const stAt = stateAt(t);
    const R = 92;
    const G = R + 8;
    const sq = Math.sqrt(3);
    const ws = D.ws;
    const coords = ringCoords(ws.length);
    const pos = new Map();
    const hexPts = (cx, cy, r) =>
      Array.from({ length: 6 }, (_, i) => {
        const ang = (Math.PI / 180) * (60 * i - 30);
        return (cx + r * Math.cos(ang)).toFixed(1) + ',' + (cy + r * Math.sin(ang)).toFixed(1);
      }).join(' ');
    let minX = -R, maxX = R, minY = -R, maxY = R;
    const cells = ws.map((g, i) => {
      const [q, r] = coords[i];
      const x = G * sq * (q + r / 2);
      const y = G * 1.5 * r;
      minX = Math.min(minX, x - R);
      maxX = Math.max(maxX, x + R);
      minY = Math.min(minY, y - R);
      maxY = Math.max(maxY, y + R);
      for (const m of g.members) pos.set(m.id, { x, y });
      return { g, x, y };
    });
    pos.set('coordinator', { x: 0, y: 0 });
    const hx = { x: minX - 70, y: minY + 40 };
    minX -= 120;
    pos.set('human', hx);
    const pad = 30;
    const vb = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad + 10];
    const needs = S.asks.length && t == null;
    let svg = `<svg class="hive" viewBox="${vb.map((v) => v.toFixed(0)).join(' ')}" xmlns="http://www.w3.org/2000/svg"><defs>`;
    for (const [k, c] of Object.entries({ msg: '#b49cff', hot: '#f5b942', brief: '#6aa8ff', rep: '#3ddbb4', hum: '#f5b942' })) svg += `<marker id="ah-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${c}"/></marker>`;
    svg += `<radialGradient id="cg"><stop offset="0" stop-color="#1d2a2a"/><stop offset="1" stop-color="#121820"/></radialGradient></defs>`;
    for (const c of cells) {
      const ms = c.g.members.map((m) => stAt.get(m.id));
      const active = ms.some((s) => s.active);
      const sts = ms.map((s) => s.status);
      const gs = !active ? 'waiting' : sts.includes('failed') ? 'failed' : sts.includes('running') ? 'running' : sts.includes('waiting') ? 'waiting' : 'done';
      const doneN = sts.filter((s) => s === 'done').length;
      const col = active ? SC[gs] : '#2c3646';
      const sel = UI.selHex === c.g.key;
      svg += `<g class="hex" data-hex="${esc(c.g.key)}" opacity="${active ? 1 : 0.38}"><polygon class="hx" points="${hexPts(c.x, c.y, R)}" fill="#141a24" stroke="${col}" stroke-width="${sel ? 4 : 2.5}" stroke-linejoin="round"${gs === 'running' && active ? ' stroke-dasharray="10 6"' : ''}/>`;
      const tl = wrap(c.g.title, 18, 2);
      tl.forEach((l, i) => (svg += `<text x="${c.x}" y="${c.y - 50 + i * 16}" text-anchor="middle" font-size="13" font-weight="700" fill="#e9edf4">${esc(l)}</text>`));
      svg += `<text x="${c.x}" y="${c.y - 50 + tl.length * 16}" text-anchor="middle" font-size="11" fill="${col}">${doneN}/${c.g.members.length} · ${esc(active ? statusLabel[gs] : 'Not started')}</text>`;
      const mem = c.g.members.slice(0, 6);
      const per = Math.min(3, mem.length);
      mem.forEach((m, i) => {
        const row = Math.floor(i / 3);
        const inRow = row === 0 ? per : mem.length - 3;
        const col2 = i % 3;
        const ax = c.x + (col2 - (inRow - 1) / 2) * 46 - 15;
        const ay = c.y + 2 + row * 42;
        const s = stAt.get(m.id);
        svg += avatar(m.id, m.description, 30, { dim: !s.active, xy: `x="${ax.toFixed(1)}" y="${ay.toFixed(1)}"` });
        svg += `<text x="${(ax + 15).toFixed(1)}" y="${(ay + 40).toFixed(1)}" text-anchor="middle" font-size="9" fill="#7d889c">${esc(m.handle.length > 11 ? m.handle.slice(0, 10) + '…' : m.handle)}</text>`;
      });
      if (c.g.members.length > 6) svg += `<text x="${c.x}" y="${c.y + 82}" text-anchor="middle" font-size="10" fill="#7d889c">+${c.g.members.length - 6} more</text>`;
      svg += '</g>';
    }
    // coordinator
    svg += `<g class="hex" data-hex="coordinator"><polygon points="${hexPts(0, 0, R)}" fill="url(#cg)" stroke="${needs ? '#f5b942' : '#3ddbb4'}" stroke-width="3"/>`;
    svg += avatar('coordinator', 'Coordinator', 46, { hue: 168, label: '◆', xy: 'x="-23" y="-40"' });
    svg += `<text x="0" y="28" text-anchor="middle" font-size="14" font-weight="800" fill="#e9edf4">Coordinator</text>`;
    svg += `<text x="0" y="46" text-anchor="middle" font-size="11" fill="${needs ? '#f5b942' : '#9aa5b8'}">${needs ? 'Needs you' : esc(shortModel(S.coord.model))}</text>`;
    if (needs) svg += `<circle cx="34" cy="-40" r="11" fill="#f5b942"/><text x="34" y="-36" text-anchor="middle" font-size="12" font-weight="800" fill="#1a1406">${S.asks.length}</text>`;
    svg += '</g>';
    // mentions
    if (UI.mode === 'mentions') {
      svg += `<g>${avatar('human', 'You', 40, { hue: 40, label: '☺', xy: `x="${hx.x - 20}" y="${hx.y - 20}"` })}<text x="${hx.x}" y="${hx.y + 34}" text-anchor="middle" font-size="11" fill="#9aa5b8">you</text></g>`;
      const upto = posts.slice(0, UI.idx);
      const pairs = new Map();
      for (const p of upto) {
        const k = p.F.key + '>' + p.T.key;
        const e = pairs.get(k) || { f: p.F.key, t: p.T.key, n: 0, kind: p.kind, last: 0 };
        e.n++;
        e.kind = p.kind;
        e.last = p.n;
        pairs.set(k, e);
      }
      const lastN = upto.length ? upto[upto.length - 1].n : -1;
      for (const e of pairs.values()) {
        const A = pos.get(e.f);
        const B = pos.get(e.t);
        if (!A || !B || (A.x === B.x && A.y === B.y)) continue;
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const L = Math.hypot(dx, dy);
        const ux = dx / L;
        const uy = dy / L;
        const sx = A.x + ux * 48;
        const sy = A.y + uy * 48;
        const ex = B.x - ux * 52;
        const ey = B.y - uy * 52;
        const cx = (sx + ex) / 2 - uy * 34;
        const cy = (sy + ey) / 2 + ux * 34;
        const hot = e.last === lastN;
        const mk = hot ? 'hot' : e.kind === 'brief' ? 'brief' : e.kind === 'report' ? 'rep' : e.kind === 'human' || e.kind === 'ask' ? 'hum' : 'msg';
        const col = { hot: '#f5b942', brief: '#6aa8ff', rep: '#3ddbb4', hum: '#f5b942', msg: '#b49cff' }[mk];
        svg += `<path d="M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}" fill="none" stroke="${col}" stroke-opacity="${hot ? 1 : 0.6}" stroke-width="${Math.min(6, 1.4 + Math.log2(e.n + 1))}" marker-end="url(#ah-${mk})"${hot ? '' : ' stroke-dasharray="1 0"'}><title>${e.n} message(s)</title></path>`;
      }
    }
    svg += '</svg>';
    const cur = UI.idx > 0 ? posts[UI.idx - 1] : null;
    const span = posts.length ? posts[posts.length - 1].ts - posts[0].ts : 0;
    let h = `<div class="rbar"><button class="ib" data-r="first" title="Start">⏮</button><button class="ib" data-r="prev" title="Step back">◀</button><button class="ib play" data-r="play" title="Play / pause">${UI.playing ? '❚❚' : '▶'}</button><button class="ib" data-r="next" title="Step forward">▶|</button><input type="range" id="scrub" min="0" max="${posts.length}" value="${UI.idx}"><span class="lv ${UI.live ? 'on' : ''}" data-r="live"><i></i>Live</span></div>`;
    h += `<div class="gmeta"><span><b>${posts.length}</b> posts over ${dur(span)}${posts.length < D.posts.length ? ' <span class="faint">(since the swarm started)</span>' : ''}</span><span class="faint">${t == null ? 'showing now' : 'at ' + esc(fmtDT(t)) + ' · post ' + UI.idx}</span><span class="grow"></span><span class="seg"><button data-mode="hive" class="${UI.mode === 'hive' ? 'on' : ''}">Hive</button><button data-mode="mentions" class="${UI.mode === 'mentions' ? 'on' : ''}">Mentions</button></span></div>`;
    h += `<div class="now">${cur ? `#${cur.n} ${nameOf(cur.F)} → ${nameOf(cur.T)} · ${esc((cur.title || cur.text || '').split('\n')[0].slice(0, 160))}` : '<span class="faint">Before the first post</span>'}</div>`;
    h += `<div class="gwrap">${svg}</div>`;
    h += `<div class="legend"><span><span class="dot d-done"></span>Done</span><span><span class="dot" style="background:var(--sky)"></span>Running (dashed)</span><span><span class="dot d-waiting"></span>Waiting / not started</span><span><span class="dot d-failed"></span>Failed</span><span><span class="dot" style="background:var(--honey)"></span>Needs you / latest message</span>${UI.mode === 'mentions' ? '<span style="color:#6aa8ff">→ brief</span><span style="color:#3ddbb4">→ report</span><span style="color:#b49cff">→ message</span>' : ''}</div>`;
    if (UI.selHex) {
      const g = UI.selHex === 'coordinator' ? null : D.ws.find((x) => x.key === UI.selHex);
      if (g) h += `<div class="card"><div class="lbl">Workstream</div><div class="goal">${esc(g.title)}</div>${g.members.map((m) => `<div class="row" style="margin-top:8px">${avatar(m.id, m.description, 26)}<div class="grow"><b>@${esc(m.handle)}</b> <span class="stat s-${m.status}">${esc(statusText(m))}</span><div class="sub" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ago(m.lastActTs || m.lastTs))} · ${esc((m.lastTool || m.lastText || '').split('\n')[0])}</div></div></div>`).join('')}</div>`;
    }
    $('#main').innerHTML = h;
  }
  function setPlaying(on) {
    if (UI.playing) clearInterval(UI.playing);
    UI.playing = null;
    if (on) {
      UI.live = false;
      if (UI.idx >= (D.rposts || D.posts).length) UI.idx = 0;
      UI.playing = setInterval(() => {
        if (UI.idx >= (D.rposts || D.posts).length) {
          setPlaying(false);
          UI.live = true;
        } else UI.idx++;
        render();
      }, 650);
    }
  }

  // ---------- render dispatch
  function render() {
    if (!S.meta) return;
    renderHeader();
    if (UI.tab === 'board') renderBoard();
    else if (UI.tab === 'members') renderMembers();
    else if (UI.tab === 'graph') renderGraph();
    else renderOverview();
  }

  // ---------- events
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab],[data-exp],[data-open],[data-sort],[data-r],[data-mode],[data-hex],#older,[data-stop]');
    if (!t) return;
    if (t.dataset.stop) return; // clicks inside details don't collapse
    if (t.dataset.tab) {
      UI.tab = t.dataset.tab;
      history.replaceState(null, '', '#' + UI.tab);
      if (UI.tab !== 'graph') setPlaying(false);
      render();
      window.scrollTo(0, 0);
    } else if (t.dataset.exp) {
      UI.expandedPosts.has(t.dataset.exp) ? UI.expandedPosts.delete(t.dataset.exp) : UI.expandedPosts.add(t.dataset.exp);
      render();
    } else if (t.dataset.open) {
      const id = t.dataset.open;
      if (UI.open.has(id)) UI.open.delete(id);
      else {
        UI.open.add(id);
        loadDetail(id);
      }
      render();
    } else if (t.dataset.sort) {
      if (UI.sort === t.dataset.sort) UI.sortDir *= -1;
      else {
        UI.sort = t.dataset.sort;
        UI.sortDir = 1;
      }
      render();
    } else if (t.dataset.mode) {
      UI.mode = t.dataset.mode;
      render();
    } else if (t.dataset.hex) {
      UI.selHex = UI.selHex === t.dataset.hex ? null : t.dataset.hex;
      render();
    } else if (t.id === 'older') {
      UI.boardLimit += 200;
      render();
    } else if (t.dataset.r) {
      const r = t.dataset.r;
      if (r === 'play') setPlaying(!UI.playing);
      else {
        setPlaying(false);
        if (r === 'live') UI.live = !UI.live;
        else {
          UI.live = false;
          if (r === 'first') UI.idx = 0;
          if (r === 'prev') UI.idx = Math.max(0, UI.idx - 1);
          if (r === 'next') UI.idx = Math.min((D.rposts || D.posts).length, UI.idx + 1);
        }
      }
      render();
    }
  });
  let qTimer = null;
  document.addEventListener('input', (e) => {
    if (e.target.id === 'q') {
      UI.q = e.target.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(render, 180);
    } else if (e.target.id === 'scrub') {
      setPlaying(false);
      UI.idx = Number(e.target.value);
      UI.live = UI.idx >= (D.rposts || D.posts).length;
      render();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'who') {
      UI.who = e.target.value;
      render();
    } else if (e.target.id === 'pick' && e.target.value) {
      location.href = '/?s=' + encodeURIComponent(e.target.value) + location.hash;
    }
  });

  // ---------- session picker
  async function loadSessions() {
    try {
      const r = await fetch('/api/sessions');
      const j = await r.json();
      const sel = $('#pick');
      const cur = S.meta ? S.meta.key : sessionKey;
      sel.innerHTML = j.sessions
        .map((s) => {
          const k = s.project + '/' + s.id;
          const proj = s.project.replace(/--claude-worktrees-.*$/, '').replace(/^(?:[A-Za-z]-)?-(?:Users|home)-[^-]+-/i, '');
          return `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${s.depth ? '&nbsp;&nbsp;'.repeat(s.depth) + '↳ ' : ''}${esc(s.title.slice(0, 60))} — ${esc(proj)}${s.agents ? ' · ' + s.agents + ' agents' : ''} · ${esc(ago(s.mtime))}</option>`;
        })
        .join('');
    } catch {}
  }

  // ---------- SSE
  function connect() {
    const es = new EventSource('/events' + (sessionKey ? '?s=' + encodeURIComponent(sessionKey) : ''));
    es.onmessage = (ev) => {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      onMsg(m);
    };
    es.onerror = () => {
      const lv = $('#live');
      if (lv) {
        lv.className = 'live';
        lv.innerHTML = '<i></i>Reconnecting…';
      }
    };
  }
  function onMsg(m) {
    {
      if (m.now) S.skew = m.now - Date.now();
      if (m.type === 'progress') {
        if (!S.meta) $('#main').innerHTML = `<div class="loading">Reading transcripts… ${Math.round(m.loaded / 1048576)} / ${Math.round(m.total / 1048576)} MB<div class="pbar"><i style="width:${m.total ? Math.round((100 * m.loaded) / m.total) : 0}%"></i></div></div>`;
        return;
      }
      if (m.type === 'tick') {
        if (UI.tab === 'overview' || UI.tab === 'members') render();
        else renderHeader();
        return;
      }
      if (m.type === 'snap') S.posts = m.posts;
      else if (m.type === 'delta') {
        if (m.postsFrom !== S.posts.length) S.posts = S.posts.slice(0, m.postsFrom);
        S.posts = S.posts.concat(m.posts);
      } else return;
      const first = !S.meta;
      S.meta = m.meta;
      S.agents = m.agents;
      S.plan = m.plan;
      S.asks = m.asks;
      S.coord = m.coord;
      for (const id of UI.open) if (UI.details[id]) loadDetailQuiet(id);
      derive();
      render();
      if (first && !window.__SWARM_SNAP__) loadSessions();
    }
  }
  let quiet = new Set();
  function loadDetailQuiet(id) {
    if (quiet.has(id)) return;
    quiet.add(id);
    setTimeout(async () => {
      quiet.delete(id);
      try {
        const r = await fetch('/api/agent?s=' + encodeURIComponent(S.meta.key) + '&id=' + encodeURIComponent(id));
        if (r.ok) {
          UI.details[id] = await r.json();
          if (UI.tab === 'overview') render();
        }
      } catch {}
    }, 1500);
  }
  if (window.__SWARM_SNAP__) {
    // static snapshot (demo screenshots): no SSE, render synchronously
    onMsg(window.__SWARM_SNAP__);
    const sel = $('#pick');
    sel.innerHTML = '<option>' + esc(S.meta ? S.meta.title : '') + '</option>';
  } else connect();
}

const LOGO = `<svg width="22" height="22" viewBox="0 0 24 24"><polygon points="12,2 20.7,7 20.7,17 12,22 3.3,17 3.3,7" fill="none" stroke="#3ddbb4" stroke-width="2"/><polygon points="12,8 15.5,10 15.5,14 12,16 8.5,14 8.5,10" fill="#f5b942"/></svg>`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Swarm</title><link rel="icon" href="data:,"><style>${CSS}</style></head><body>
<header><div class="wrap"><div class="hrow"><span class="logo">${LOGO}Swarm</span><h1 id="title">Claude Swarm</h1><select id="pick" class="pick" title="Session"><option>Loading sessions…</option></select><span id="live" class="live"><i></i></span></div>
<nav><button data-tab="overview" data-label="Overview">Overview</button><button data-tab="board" data-label="Board">Board</button><button data-tab="members" data-label="Members">Members</button><button data-tab="graph" data-label="Graph">Graph</button></nav></div></header>
<main class="wrap" id="main"><div class="loading">Connecting…</div></main>
<script>${prettyModel.toString()}</script><script>(${clientMain.toString()})();</script></body></html>`;

server.on('error', (e) => {
  console.error('[swarm] server error:', e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const shown = HOST.includes(':') ? '[' + HOST + ']' : HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
  const url = 'http://' + shown + ':' + PORT + '/';
  console.log('[swarm] ' + url + '  (pid ' + process.pid + (DEMO ? ', DEMO data' : ', reading ' + ROOT) + ')');
  if (!LOOPBACK) console.warn('[swarm] WARNING: bound to ' + HOST + ' — anyone who can reach this address can read your transcripts.');
  if (CFG.open) openBrowser(url);
});
function openBrowser(url) {
  try {
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    const ch = spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true });
    ch.on('error', () => console.log('[swarm] open ' + url + ' in your browser'));
    ch.unref();
  } catch {
    console.log('[swarm] open ' + url + ' in your browser');
  }
}
let stopping = false;
function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  console.log('[swarm] ' + sig + ' — shutting down');
  for (const st of sessions.values()) {
    stopWatching(st);
    if (st.timer) clearTimeout(st.timer);
    for (const cl of st.clients) {
      try {
        cl.res.end();
      } catch {}
    }
    st.clients.clear();
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  try {
    process.on(sig, () => shutdown(sig));
  } catch {}
}
process.on('uncaughtException', (e) => console.error('[swarm] uncaught:', (e && e.stack) || e));
process.on('unhandledRejection', (e) => console.error('[swarm] unhandled rejection:', (e && e.message) || e));
