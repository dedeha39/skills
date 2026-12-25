import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {
  UsageCollector,
  buildSnapshot,
  createPricing,
  loadPrices,
  normalizeModelId,
  parseClaudeRecord,
  readLines,
  renderMiniHtml,
  miniSummary,
} from '../skills/usage-report/scripts/usage-report.mjs';
import { claudeProjectName, mainCheckout } from '../skills/usage-report/scripts/lib/collector.mjs';
import { diffPayload, applyDelta } from '../skills/usage-report/scripts/lib/delta.mjs';
import { isAllowedHost, parseOptions, configDir } from '../skills/usage-report/scripts/lib/config.mjs';

const pricing = loadPrices();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'usage-test-'));

function claudeLine({ id = 'msg_1', req = 'req_1', model = 'claude-opus-5-5', out = 10, c5 = 0, c1 = 0, cw, ts = '2026-12-10T10:00:00.000Z', side = false } = {}) {
  const usage = { input_tokens: 100, output_tokens: out, cache_read_input_tokens: 1000 };
  if (cw !== undefined) usage.cache_creation_input_tokens = cw;
  else {
    usage.cache_creation_input_tokens = c5 + c1;
    usage.cache_creation = { ephemeral_5m_input_tokens: c5, ephemeral_1h_input_tokens: c1 };
  }
  return JSON.stringify({ type: 'assistant', timestamp: ts, requestId: req, isSidechain: side, message: { id, model, usage } }) + '\n';
}

function makeClaudeRoot() {
  const root = tmp();
  const proj = path.join(root, 'claude', '-home-demo-sample-app');
  fs.mkdirSync(proj, { recursive: true });
  return { root, roots: { claude: path.join(root, 'claude'), codex: path.join(root, 'none1'), antigravity: path.join(root, 'none2') }, file: path.join(proj, 's.jsonl') };
}

// ---------------------------------------------------------------- incremental parser

test('readLines leaves a partial last line for the next pass and resumes from the offset', async () => {
  const dir = tmp();
  const f = path.join(dir, 'a.jsonl');
  fs.writeFileSync(f, '{"a":1}\n{"b":2}\n{"c":');
  const seen = [];
  let off = await readLines(f, 0, fs.statSync(f).size, (l) => seen.push(l));
  assert.deepEqual(seen, ['{"a":1}', '{"b":2}']);
  assert.equal(off, Buffer.byteLength('{"a":1}\n{"b":2}\n'));
  fs.appendFileSync(f, '3}\n{"d":4}');
  off = await readLines(f, off, fs.statSync(f).size, (l) => seen.push(l));
  assert.deepEqual(seen, ['{"a":1}', '{"b":2}', '{"c":3}', '{"d":4}'], 'complete JSON tail without newline is consumed');
  assert.equal(off, fs.statSync(f).size);
});

test('readLines handles CRLF and multi-byte UTF-8 across chunk-sized input', async () => {
  const dir = tmp();
  const f = path.join(dir, 'u.jsonl');
  const lines = Array.from({ length: 2000 }, (_, i) => JSON.stringify({ i, s: 'çğüşöı—✓'.repeat(20) }));
  fs.writeFileSync(f, lines.join('\r\n') + '\r\n');
  const seen = [];
  await readLines(f, 0, fs.statSync(f).size, (l) => seen.push(l));
  assert.equal(seen.length, 2000);
  assert.deepEqual(JSON.parse(seen[1999]), JSON.parse(lines[1999]));
});

test('collector parses only appended bytes, dedups by message.id:requestId, keeps max output', async () => {
  const { roots, file } = makeClaudeRoot();
  fs.writeFileSync(file, claudeLine({ out: 5 }) + claudeLine({ out: 50 }) + claudeLine({ id: 'msg_2', req: 'req_2', out: 7 }).slice(0, 30));
  const c = new UsageCollector({ roots, pricing });
  assert.equal(await c.refresh(), true);
  let rows = c.rows();
  assert.equal(rows.length, 1, 'two streaming chunks of one message become one call; partial line ignored');
  assert.equal(rows[0].output, 50);
  assert.equal(rows[0].project, 'sample-app');
  const bytesAfterFirst = c.stats.bytesRead;

  // complete the partial line + append a new message
  fs.appendFileSync(file, claudeLine({ id: 'msg_2', req: 'req_2', out: 7 }).slice(30) + claudeLine({ id: 'msg_3', req: 'req_3', out: 9 }));
  assert.equal(await c.refresh(), true);
  rows = c.rows();
  assert.equal(rows.length, 3);
  assert.ok(c.stats.bytesRead - bytesAfterFirst < 2 * claudeLine().length, 'second pass reads only the new bytes');

  assert.equal(await c.refresh(), false, 'no change -> no work');
});

test('collector re-reads a truncated or replaced file from scratch', async () => {
  const { roots, file } = makeClaudeRoot();
  fs.writeFileSync(file, claudeLine({ id: 'a', req: '1' }) + claudeLine({ id: 'b', req: '2' }));
  const c = new UsageCollector({ roots, pricing });
  await c.refresh();
  assert.equal(c.rows().length, 2);
  fs.writeFileSync(file, claudeLine({ id: 'z', req: '9', ts: '2026-12-11T10:00:00.000Z' }));
  await c.refresh({ forceDiscover: true });
  const rows = c.rows();
  assert.equal(rows.length, 1);
  assert.equal(c.stats.resets, 1);
  fs.rmSync(file);
  await c.refresh({ forceDiscover: true });
  assert.equal(c.rows().length, 0, 'deleted file rows are dropped');
});

test('cache writes are split into 5m (1.25x) and 1h (2x) and legacy totals count as 5m', () => {
  const split = parseClaudeRecord(JSON.parse(claudeLine({ c5: 1000, c1: 2000 })));
  assert.equal(split.cache5m, 1000);
  assert.equal(split.cache1h, 2000);
  const legacy = parseClaudeRecord(JSON.parse(claudeLine({ cw: 3000 })));
  assert.equal(legacy.cache5m, 3000);
  assert.equal(legacy.cache1h, 0);
  const p = createPricing({ models: { m: { input: 10, output: 0, cacheRead: 0 } } });
  // defaults: 5m = 1.25x input, 1h = 2x input
  assert.equal(p.cost('m', { cache5m: 1e6 }), 12.5);
  assert.equal(p.cost('m', { cache1h: 1e6 }), 20);
});

test('synthetic and malformed records never crash and are not counted', async () => {
  const { roots, file } = makeClaudeRoot();
  fs.writeFileSync(
    file,
    [
      '{not json',
      JSON.stringify({ message: { model: '<synthetic>', usage: { output_tokens: 1 } }, timestamp: '2026-12-10T10:00:00Z' }),
      JSON.stringify({ message: { model: 'claude-opus-5-5', usage: 'x' }, timestamp: '2026-12-10T10:00:00Z' }),
      JSON.stringify({ message: { model: 'claude-opus-5-5', usage: { output_tokens: 1 } } }),
      JSON.stringify({ usage: null }),
      '',
    ].join('\n') + '\n'
  );
  const c = new UsageCollector({ roots, pricing });
  await c.refresh();
  assert.equal(c.rows().length, 0);
});

// ---------------------------------------------------------------- pricing

test('price lookup: exact ids, dated snapshots, provider prefixes, effort suffixes', () => {
  assert.equal(pricing.lookup('claude-opus-5-5').id, 'claude-opus-5-5');
  assert.equal(pricing.lookup('claude-haiku-4-5-20251001').id, 'claude-haiku-4-5');
  assert.equal(pricing.lookup('us.anthropic.claude-sonnet-4-5-20250929-v1:0').id, 'claude-sonnet-4-5');
  assert.equal(pricing.lookup('claude-opus-4-6[1m]').id, 'claude-opus-4-6');
  assert.equal(pricing.lookup('claude-sonnet-4-5@20250929').id, 'claude-sonnet-4-5');
  assert.equal(pricing.lookup('claude-opus-5-5-high').id, 'claude-opus-5-5', 'Antigravity effort suffix');
  assert.equal(pricing.lookup('gemini-4-hydrogen-tiered-high').id, 'gemini-4-hydrogen');
  assert.equal(pricing.lookup('claude-mythos-5-2').id, 'claude-fable-5-2', 'alias');
  assert.equal(normalizeModelId('models/Gemini-4-Neon'), 'gemini-4-neon');
});

test('unknown or newer models are unpriced, never mis-priced by a shorter prefix', () => {
  assert.equal(pricing.lookup('claude-opus-5-9'), null, 'must not fall back to claude-opus-5');
  assert.equal(pricing.lookup('claude-sonnet-6'), null);
  assert.equal(pricing.lookup('gpt-5.5-cyber-preview'), null);
  assert.equal(pricing.lookup('gemini-flash-worker-agy'), null);
  assert.equal(pricing.lookup(''), null);
  assert.equal(pricing.lookup(undefined), null);
  assert.equal(pricing.cost('totally-new-model', { input: 1e6 }), null);
});

test('official per-model rates and long-context tier are applied', () => {
  // Opus 5.5: $4 in, $20 out, $0.20 cache read, $5 5m write, $8 1h write (per MTok)
  const c = pricing.cost('claude-opus-5-5', { input: 1e6, output: 1e6, cacheRead: 1e6, cache5m: 1e6, cache1h: 1e6 });
  assert.equal(Math.round(c * 100) / 100, 37.2);
  // Haiku 5.5 switches to the >100k prompt rates for that request only
  const small = pricing.cost('claude-haiku-5-5', { input: 50000 });
  const big = pricing.cost('claude-haiku-5-5', { input: 150000 });
  assert.equal(small, 50000 * 0.1 / 1e6);
  assert.equal(big, 150000 * 0.5 / 1e6);
  const table = JSON.parse(fs.readFileSync(new URL('../skills/usage-report/scripts/prices.json', import.meta.url), 'utf8'));
  assert.match(table.lastVerified, /^\d{4}-\d{2}-\d{2}$/);
  for (const [id, m] of Object.entries(table.models)) {
    assert.match(m.source, /^https:\/\//, `${id} has a source URL`);
    assert.ok(Number.isFinite(m.input) && Number.isFinite(m.output), `${id} has input/output`);
  }
});

test('snapshot marks unpriced rows (np) and lists unpriced models instead of hiding them', async () => {
  const { roots, file } = makeClaudeRoot();
  const today = new Date().toISOString();
  fs.writeFileSync(file, claudeLine({ id: 'a', req: '1', ts: today }) + claudeLine({ id: 'b', req: '2', model: 'claude-future-9', ts: today }));
  const c = new UsageCollector({ roots, pricing });
  await c.refresh();
  const snap = buildSnapshot(c.rows(), { projectDirs: c.projectDirs, pricing });
  assert.deepEqual(snap.payload.unpriced, ['claude-future-9']);
  const futureRow = snap.payload.rows.find((r) => r.m === 'claude-future-9');
  assert.equal(futureRow.np, 1);
  assert.equal(futureRow.usd, 0);
  assert.equal(snap.stats.unpricedCalls, 1);
  assert.match(snap.csvText, /claude-future-9,.*,no$/m);
  assert.equal(snap.payload.pricing.lastVerified, pricing.lastVerified);
  const mini = miniSummary(snap.payload);
  assert.equal(mini.unpricedCalls, 1);
});

// ---------------------------------------------------------------- deltas, mini page, security, config

test('diffPayload/applyDelta round-trip only sends changed rows', () => {
  const a = { rows: [{ ag: 'A', d: '1', p: 'x', m: 'm', usd: 1 }, { ag: 'A', d: '2', p: 'x', m: 'm', usd: 2 }], hourlyToday: [], whoRows: [] };
  const b = { rows: [{ ag: 'A', d: '1', p: 'x', m: 'm', usd: 1 }, { ag: 'A', d: '3', p: 'x', m: 'm', usd: 3 }], hourlyToday: [], whoRows: [] };
  const d = diffPayload(a, b);
  assert.equal(d.rows.set.length, 1);
  assert.equal(d.rows.del.length, 1);
  assert.equal(d.hourlyToday, undefined);
  assert.deepEqual(applyDelta(a, d).rows.sort((x, y) => x.d.localeCompare(y.d)), b.rows);
});

test('mini page is small and its inline script parses', () => {
  const html = renderMiniHtml();
  assert.ok(Buffer.byteLength(html) < 8 * 1024, `mini page is ${Buffer.byteLength(html)} bytes`);
  const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new vm.Script(js));
});

test('Host header guard blocks DNS-rebinding names and allows loopback', () => {
  const o = { host: '127.0.0.1', port: 3847 };
  assert.equal(isAllowedHost('127.0.0.1:3847', o), true);
  assert.equal(isAllowedHost('localhost:3847', o), true);
  assert.equal(isAllowedHost('[::1]:3847', o), true);
  assert.equal(isAllowedHost('evil.example:3847', o), false);
  assert.equal(isAllowedHost('localhost:9999', o), false);
  assert.equal(isAllowedHost('', o), false);
  assert.equal(isAllowedHost(undefined, o), false);
  assert.equal(isAllowedHost('box.lan:3847', { ...o, allowHosts: ['box.lan'] }), true);
  assert.equal(isAllowedHost('192.168.1.5:3847', { host: '0.0.0.0', port: 3847 }), true);
  assert.equal(isAllowedHost('rebind.example:3847', { host: '0.0.0.0', port: 3847 }), false);
});

test('options: defaults bind loopback, flags override, config dir is per-platform', () => {
  const env = { USAGE_REPORT_CONFIG_DIR: tmp() };
  const d = parseOptions([], { env });
  assert.equal(d.host, '127.0.0.1');
  assert.equal(d.port, 3847);
  const o = parseOptions(['--port', '3857', '--host', '::1', '--open', '--projects-dir', 'x'], { env });
  assert.equal(o.port, 3857);
  assert.equal(o.host, '::1');
  assert.equal(o.open, true);
  assert.equal(path.basename(o.roots.claude), 'x');
  assert.match(configDir({}, 'linux', '/h'), /[\\/]h[\\/]\.config[\\/]usage-report$/);
  assert.match(configDir({ XDG_CONFIG_HOME: '/x' }, 'linux', '/h'), /[\\/]x[\\/]usage-report$/);
  assert.match(configDir({}, 'darwin', '/h'), /Library[\\/]Application Support[\\/]usage-report$/);
});

test('a Claude Code worktree counts as the project it belongs to', () => {
  const root = path.join('x', 'projects');
  const name = (folder) => claudeProjectName(path.join(root, folder, 's.jsonl'), root);
  assert.equal(name('C--Users-me-Desktop-shop--claude-worktrees-fix-prices-ab12cd'), 'shop');
  assert.equal(name('C--Users-me-Desktop-shop'), 'shop');
  assert.equal(mainCheckout('C:\\work\\shop\\.claude\\worktrees\\fix-prices-ab12cd'), 'C:\\work\\shop');
  assert.equal(mainCheckout('/work/shop'), '/work/shop');
});
