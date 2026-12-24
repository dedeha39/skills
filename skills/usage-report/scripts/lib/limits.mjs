// Remaining 5-hour and weekly subscription limits. OFF until the user turns it on in the page,
// because it sends the login that Claude Code / Codex already keep on this machine to
// api.anthropic.com / chatgpt.com. Tokens are only read: never logged, stored or refreshed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const TTL = 5 * 60 * 1000;
const clamp = (n) => Math.max(0, Math.min(100, Number(n) || 0));

async function getJson(url, headers) {
  const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'usage-report', ...headers }, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'login' : `http ${r.status}`);
  return r.json();
}

async function claude(home) {
  const file = join(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), '.credentials.json');
  if (!existsSync(file)) throw new Error('no-login');
  const o = JSON.parse(readFileSync(file, 'utf8')).claudeAiOauth;
  if (!o?.accessToken) throw new Error('no-login');
  if ((o.expiresAt || 0) < Date.now()) throw new Error('expired');
  const j = await getJson('https://api.anthropic.com/api/oauth/usage', { Authorization: `Bearer ${o.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' });
  const windows = [];
  for (const [k, key] of [['five_hour', '5h'], ['seven_day', '7d']]) if (j[k]?.utilization != null) windows.push({ key, used: clamp(j[k].utilization), resets: j[k].resets_at });
  for (const l of j.limits || []) {
    const model = l.scope?.model?.display_name;
    if (l.kind === 'weekly_scoped' && model && l.percent != null) windows.push({ key: '7d', model, used: clamp(l.percent), resets: l.resets_at });
  }
  return windows;
}

async function codex(home) {
  const file = join(process.env.CODEX_HOME || join(home, '.codex'), 'auth.json');
  if (!existsSync(file)) return null;
  const t = JSON.parse(readFileSync(file, 'utf8')).tokens;
  if (!t?.access_token) return null;
  const j = await getJson('https://chatgpt.com/backend-api/wham/usage', { Authorization: `Bearer ${t.access_token}`, ...(t.account_id ? { 'ChatGPT-Account-Id': t.account_id } : {}) });
  const out = [];
  for (const w of [j.rate_limit?.primary_window, j.rate_limit?.secondary_window])
    if (w?.used_percent != null) out.push({ key: w.limit_window_seconds > 86400 ? '7d' : '5h', used: clamp(w.used_percent), resets: w.reset_at ? new Date(w.reset_at * 1000).toISOString() : null });
  return out;
}

export class Limits {
  constructor(flagFile, home = homedir()) {
    Object.assign(this, { flagFile, home, at: 0, data: [] });
    this.on = existsSync(flagFile) && readFileSync(flagFile, 'utf8').trim() === 'on';
  }

  set(on) {
    this.on = !!on;
    this.at = 0;
    this.data = [];
    writeFileSync(this.flagFile, this.on ? 'on' : 'off');
  }

  async get() {
    if (!this.on) return { on: false, providers: [] };
    if (Date.now() - this.at > TTL) {
      this.at = Date.now();
      const next = [];
      for (const [name, fn] of [['Claude', claude], ['Codex', codex]]) {
        const old = this.data.find((p) => p.name === name);
        try {
          const windows = await fn(this.home);
          if (windows) next.push({ name, windows });
        } catch (e) {
          next.push({ name, windows: old?.windows || [], stale: true, error: /^(login|no-login|expired|http \d+)$/.test(e.message) ? e.message : 'network' });
        }
      }
      this.data = next;
    }
    return { on: true, at: this.at, providers: this.data };
  }
}
