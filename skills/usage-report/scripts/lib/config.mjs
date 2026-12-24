// Cross-platform paths, user config and CLI flags for usage-report / usage-live (zero dependencies).
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { defaultRoots } from './collector.mjs';

export const APP_NAME = 'usage-report';

/** Per-user config directory: %APPDATA%, ~/Library/Application Support, or $XDG_CONFIG_HOME. */
export function configDir(env = process.env, platform = process.platform, home = homedir()) {
  if (env.USAGE_REPORT_CONFIG_DIR) return resolve(env.USAGE_REPORT_CONFIG_DIR);
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), APP_NAME);
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', APP_NAME);
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), APP_NAME);
}

/** Per-user data directory for generated reports, summary JSON and logs. */
export function dataDir(env = process.env, platform = process.platform, home = homedir()) {
  if (env.USAGE_REPORT_DATA_DIR) return resolve(env.USAGE_REPORT_DATA_DIR);
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), APP_NAME);
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', APP_NAME);
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), APP_NAME);
}

/** Legacy install folder used by v0.1 (install.ps1 -InstallScripts). Still honoured when present. */
export const legacyDir = (home = homedir()) => join(home, 'claude-usage');

function readJsonSafe(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

export const HELP = `usage-live / usage-report options
  --port <n>            HTTP port (default 3847)
  --host <addr>         bind address (default 127.0.0.1; anything else exposes your usage data)
  --allow-host <name>   extra Host header value to accept (repeatable)
  --open                open the dashboard in the default browser
  --projects-dir <dir>  Claude Code projects folder (default ~/.claude/projects)
  --codex-dir <dir>     Codex CLI sessions folder (default ~/.codex/sessions)
  --antigravity-dir <d> Antigravity brain folder (default ~/.gemini/antigravity/brain)
  --repos <a,b>         Project Brain repos to show (also: config.json "repos")
  --interval <ms>       poll interval for the live server (default 2000)
  --out-dir <dir>       where usage-report writes html/csv/json (default: user data dir)
  --demo                synthetic data only (for screenshots and trying it out)
  --config <file>       config file (default: <config dir>/config.json)
  --help                show this help`;

/** Parses argv + config.json into one options object. Unknown flags are ignored. */
export function parseOptions(argv, { env = process.env, scriptDir = null } = {}) {
  const cli = { allowHosts: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => (i + 1 < argv.length ? argv[++i] : '');
    if (a === '--port' || a === '-p') cli.port = Number(next());
    else if (a === '--host') cli.host = next();
    else if (a === '--allow-host') cli.allowHosts.push(next());
    else if (a === '--open') cli.open = true;
    else if (a === '--projects-dir') cli.projectsDir = next();
    else if (a === '--codex-dir') cli.codexDir = next();
    else if (a === '--antigravity-dir') cli.antigravityDir = next();
    else if (a === '--repos' || a === '-r') cli.repos = next().split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    else if (a === '--interval') cli.intervalMs = Number(next());
    else if (a === '--out-dir' || a === '-o') cli.outDir = next();
    else if (a === '--demo') cli.demo = true;
    else if (a === '--config') cli.config = next();
    else if (a === '--help' || a === '-h') cli.help = true;
  }
  const cfgFile = cli.config ? resolve(cli.config) : join(configDir(env), 'config.json');
  const cfg = readJsonSafe(cfgFile) || {};
  let repos = cli.repos || (Array.isArray(cfg.repos) ? cfg.repos : null);
  if (!repos && scriptDir) {
    const legacy = readJsonSafe(join(scriptDir, 'repos.json'));
    if (Array.isArray(legacy)) repos = legacy;
  }
  const roots = defaultRoots();
  const port = Number.isInteger(cli.port) && cli.port > 0 && cli.port < 65536 ? cli.port : Number(cfg.port) || 3847;
  const intervalMs = Number.isFinite(cli.intervalMs) && cli.intervalMs >= 250 ? cli.intervalMs : Number(cfg.intervalMs) || 2000;
  return {
    help: !!cli.help,
    demo: !!cli.demo,
    open: !!(cli.open || cfg.open),
    port,
    host: cli.host || cfg.host || '127.0.0.1',
    allowHosts: [...cli.allowHosts, ...(Array.isArray(cfg.allowHosts) ? cfg.allowHosts : [])].map((h) => String(h).toLowerCase()),
    intervalMs,
    outDir: cli.outDir ? resolve(cli.outDir) : null,
    configFile: cfgFile,
    roots: {
      claude: resolve(cli.projectsDir || cfg.projectsDir || roots.claude),
      codex: resolve(cli.codexDir || cfg.codexDir || roots.codex),
      antigravity: resolve(cli.antigravityDir || cfg.antigravityDir || roots.antigravity),
      opencode: resolve(cfg.opencodeDb || roots.opencode),
    },
    repos: (repos || [])
      .filter((r) => typeof r === 'string' && r.trim())
      .map((r) => resolve(r.trim()))
      .filter((r, i, all) => existsSync(r) && all.findIndex((x) => x.toLowerCase() === r.toLowerCase()) === i),
  };
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * DNS-rebinding guard: only accept requests whose Host header names this machine.
 * Returns true when the Host header (with optional port) is allowed.
 */
export function isAllowedHost(hostHeader, { host = '127.0.0.1', port, allowHosts = [] } = {}) {
  if (typeof hostHeader !== 'string' || !hostHeader) return false;
  let h = hostHeader.trim().toLowerCase();
  let p = '';
  const v6 = h.match(/^(\[[^\]]+\])(?::(\d+))?$/);
  if (v6) {
    h = v6[1];
    p = v6[2] || '';
  } else {
    const idx = h.lastIndexOf(':');
    if (idx > -1) {
      p = h.slice(idx + 1);
      h = h.slice(0, idx);
    }
  }
  if (p && port && p !== String(port)) return false;
  if (LOOPBACK_HOSTS.has(h) || h.endsWith('.localhost')) return true;
  if (allowHosts.includes(h)) return true;
  const bound = String(host).toLowerCase();
  if (h === bound || `[${bound}]` === h) return true;
  // When bound to all interfaces, accept literal IP addresses (never DNS names).
  if ((bound === '0.0.0.0' || bound === '::') && (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /^\[[0-9a-f:.]+\]$/.test(h))) return true;
  return false;
}
