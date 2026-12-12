// Synthetic demo data: writes fake Claude Code / Codex / Antigravity logs and fake Project Brain
// repos into a temporary folder, so the real collector pipeline can be shown (and screenshotted)
// without touching anyone's real sessions. Deterministic (seeded) so screenshots are stable.
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PROJECTS = [
  { name: 'acme-web', weight: 1.0, brain: true },
  { name: 'payments-api', weight: 0.7, brain: true },
  { name: 'mobile-app', weight: 0.5, brain: false },
  { name: 'data-pipeline', weight: 0.35, brain: true },
  { name: 'docs-site', weight: 0.15, brain: false },
];
const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

function writeRepo(dir, name, rand) {
  mkdirSync(join(dir, 'docs', 'journal'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'decisions'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'bugs'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'plan'), { recursive: true });
  writeFileSync(join(dir, 'AGENTS.md'), `# ${name}\n\nDemo repository used by the usage-report demo mode.\n`);
  writeFileSync(
    join(dir, 'docs', 'plan', 'STATUS.md'),
    `# Status\n\n- **Phase:** Beta hardening\n- **Baseline:** typecheck ok / lint ok / tests 142 passed\n\n## Assumptions to verify\n- Cache hit rate stays above 80% on long sessions\n- Nightly job finishes under 10 minutes\n`
  );
  const today = new Date();
  for (let i = 0; i < 4; i++) {
    const d = new Date(today.getTime() - i * 3 * 864e5).toISOString().slice(0, 10);
    writeFileSync(
      join(dir, 'docs', 'journal', `${d}.md`),
      `# ${d}\n\n## Shipped search filters\n- **Seen:** tests passed (${Math.round(100 + rand() * 80)} cases).\n\n## Profiled the build\n- **Tested:** cold build ${Math.round(20 + rand() * 30)}s.\n`
    );
  }
  writeFileSync(join(dir, 'docs', 'decisions', '0001-use-postgres.md'), `# 0001: Use Postgres for the primary store\n\n- **Date:** 2026-10-02\n- **Status:** Accepted\n`);
  writeFileSync(join(dir, 'docs', 'decisions', '0002-edge-cache.md'), `# 0002: Cache rendered pages at the edge\n\n- **Date:** 2026-11-14\n- **Status:** Accepted\n`);
  writeFileSync(join(dir, 'docs', 'bugs', '0001-timezone-off-by-one.md'), `# 0001: Day totals off by one near midnight\n\n- **Fixed:** 2026-11-20\n- **Guarded by:** tests/day-boundary.test.mjs\n`);
}

/** Creates the demo workspace. Returns { root, roots, repos, tick(), cleanup() }. */
/** Removes demo folders left behind by killed processes (only our own prefix, older than 1 hour). */
function sweepStaleDemos() {
  try {
    for (const name of readdirSync(tmpdir())) {
      if (!name.startsWith('usage-report-demo-')) continue;
      const p = join(tmpdir(), name);
      if (Date.now() - statSync(p).mtimeMs > 3600e3) rmSync(p, { recursive: true, force: true });
    }
  } catch {
    // best effort
  }
}

export function createDemoWorkspace({ seed = 42, days = 84, now = Date.now() } = {}) {
  sweepStaleDemos();
  const rand = rng(seed);
  const root = mkdtempSync(join(tmpdir(), 'usage-report-demo-'));
  const roots = { claude: join(root, 'claude'), codex: join(root, 'codex'), antigravity: join(root, 'antigravity') };
  const repos = [];
  const files = {};
  for (const p of PROJECTS) {
    const repoDir = join(root, 'repos', p.name);
    mkdirSync(repoDir, { recursive: true });
    if (p.brain) {
      writeRepo(repoDir, p.name, rand);
      repos.push(repoDir);
    }
    const folder = join(roots.claude, `-home-demo-${p.name}`);
    mkdirSync(folder, { recursive: true });
    files[p.name] = { dir: repoDir, claude: join(folder, 'session-demo.jsonl') };
  }
  let seq = 0;
  const claudeLine = (p, ts, model, scale, sidechain) => {
    seq++;
    const input = Math.round((200 + rand() * 1800) * scale);
    const cacheRead = Math.round((20000 + rand() * 90000) * scale);
    const c5 = Math.round(rand() * 6000 * scale);
    const c1 = rand() < 0.2 ? Math.round(rand() * 9000 * scale) : 0;
    const output = Math.round((150 + rand() * 2500) * scale);
    return (
      JSON.stringify({
        type: 'assistant',
        cwd: files[p.name].dir,
        timestamp: new Date(ts).toISOString(),
        requestId: `req_demo_${seq}`,
        isSidechain: sidechain,
        message: {
          id: `msg_demo_${seq}`,
          model,
          usage: {
            input_tokens: input,
            output_tokens: output,
            cache_read_input_tokens: cacheRead,
            cache_creation_input_tokens: c5 + c1,
            cache_creation: { ephemeral_5m_input_tokens: c5, ephemeral_1h_input_tokens: c1 },
          },
        },
      }) + '\n'
    );
  };

  for (const p of PROJECTS) {
    let buf = '';
    for (let d = days - 1; d >= 0; d--) {
      const dayStart = new Date(now - d * 864e5);
      dayStart.setHours(0, 0, 0, 0);
      const weekday = dayStart.getDay();
      const busy = (weekday === 0 || weekday === 6 ? 0.25 : 1) * p.weight * (0.4 + 0.9 * Math.sin((days - d) / 9) ** 2);
      const calls = Math.round(busy * (10 + rand() * 30));
      for (let i = 0; i < calls; i++) {
        const ts = dayStart.getTime() + (9 + rand() * 11) * 3600e3;
        if (ts > now) continue;
        const r = rand();
        const model = r < 0.7 ? CLAUDE_MODELS[0] : r < 0.93 ? CLAUDE_MODELS[1] : CLAUDE_MODELS[2];
        buf += claudeLine(p, ts, model, 1, rand() < 0.3);
      }
    }
    writeFileSync(files[p.name].claude, buf);
  }

  // Codex CLI session (cumulative token_count events) for one project.
  const codexDir = join(roots.codex, '2026', '12');
  mkdirSync(codexDir, { recursive: true });
  let cx = JSON.stringify({ timestamp: new Date(now - 20 * 864e5).toISOString(), type: 'session_meta', payload: { cwd: files['payments-api'].dir } }) + '\n';
  cx += JSON.stringify({ timestamp: new Date(now - 20 * 864e5).toISOString(), type: 'turn_context', payload: { model: 'gpt-5.3-codex' } }) + '\n';
  let tin = 0;
  let tcr = 0;
  let tout = 0;
  for (let d = 20; d >= 0; d -= 2) {
    for (let i = 0; i < 6; i++) {
      tin += Math.round(20000 + rand() * 40000);
      tcr += Math.round(15000 + rand() * 30000);
      tout += Math.round(800 + rand() * 3000);
      const ts = new Date(now - d * 864e5 - (6 - i) * 1800e3).toISOString();
      cx += JSON.stringify({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: tin, cached_input_tokens: tcr, output_tokens: tout } } } }) + '\n';
    }
  }
  writeFileSync(join(codexDir, 'rollout-demo.jsonl'), cx);

  // Antigravity conversation, including one model id that has no price (shows the "unpriced" badge).
  const conv = join(roots.antigravity, 'demo0000-conversation', '.system_generated', 'logs');
  mkdirSync(conv, { recursive: true });
  let ag = '';
  let step = 0;
  for (let d = 30; d >= 0; d -= 3) {
    for (let i = 0; i < 5; i++) {
      const ts = new Date(now - d * 864e5 - (5 - i) * 2400e3).toISOString();
      const model = i === 4 ? 'demo-experimental-model' : rand() < 0.6 ? 'gemini-4-hydrogen-high' : 'gemini-4-neon-medium';
      ag += JSON.stringify({ step_index: step++, created_at: ts, model, input_tokens: Math.round(3000 + rand() * 9000), output_tokens: Math.round(300 + rand() * 1500), cache_read_tokens: Math.round(rand() * 30000), source: i === 2 ? 'subagent' : 'main' }) + '\n';
    }
  }
  writeFileSync(join(conv, 'transcript.jsonl'), ag);

  return {
    root,
    roots,
    repos,
    /** Appends one new Claude Code call (used by the live server to show updates). */
    tick() {
      const p = PROJECTS[Math.floor(rand() * 3)];
      appendFileSync(files[p.name].claude, claudeLine(p, Date.now(), CLAUDE_MODELS[rand() < 0.8 ? 0 : 1], 1, rand() < 0.3));
    },
    cleanup() {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // best effort
      }
    },
  };
}
