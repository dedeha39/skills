// Smoke tests: start each live server in --demo mode (synthetic data only) on a free port.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { renderDashboardHtml } from '../skills/usage-report/scripts/usage-report.mjs';

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

function get(port, path, host) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers: host ? { Host: host } : {} }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('timeout')));
  });
}

async function startServer(script, args, readyPath, mode = ['--demo']) {
  const port = await freePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...mode, '--port', String(port), ...args], { stdio: 'ignore' });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const r = await get(port, readyPath);
      if (r.status === 200 && (!r.body.includes('"ready"') || r.body.includes('"ready":true'))) return { port, child };
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error(`${script} did not start`);
}

test('usage-live --demo serves small static pages, data API, lite brain and blocks foreign Host', async () => {
  const { port, child } = await startServer('../skills/usage-report/scripts/usage-live.mjs', [], '/api/health');
  try {
    const page = await get(port, '/');
    assert.equal(page.status, 200);
    assert.ok(page.body.length < 200 * 1024, 'live page does not embed data');
    const data = JSON.parse((await get(port, '/api/data')).body);
    assert.ok(data.payload.rows.length > 0);
    assert.ok(data.payload.unpriced.includes('demo-experimental-model'));
    for (const p of ['/detail', '/classic', '/usage', '/brain', '/ui/app.js', '/ui/detail.js', '/ui/comb.js', '/ui/blocks.js', '/ui/models.js']) assert.equal((await get(port, p)).status, 200, p);
    assert.equal((await get(port, '/ui/%2e%2e/usage-live.mjs')).status, 404);
    assert.equal(JSON.parse((await get(port, '/api/limits')).body).on, false);
    const mini = await get(port, '/?mini=1');
    assert.ok(mini.body.length < 8 * 1024);
    const miniApi = JSON.parse((await get(port, '/api/mini')).body);
    assert.ok(miniApi.last7 > 0);
    const lite = (await get(port, '/api/brain?lite=1')).body;
    assert.ok(!lite.includes('"raw"'), 'lite brain omits document bodies');
    assert.equal((await get(port, '/api/data', `evil.example:${port}`)).status, 403);
    assert.equal((await get(port, '/nope')).status, 404);
  } finally {
    child.kill();
  }
});

test('swarm-view --demo starts and answers /api/health', async () => {
  const { port, child } = await startServer('../skills/swarm-view/scripts/swarm-live.mjs', [], '/api/health');
  try {
    const h = JSON.parse((await get(port, '/api/health')).body);
    assert.equal(h.ok, true);
    assert.equal((await get(port, '/api/health', `evil.example:${port}`)).status, 403);
    // page scripts parse; model ids are shown as "Family X.Y"
    const page = await get(port, '/classic');
    assert.equal(page.status, 200);
    const scripts = [...page.body.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.ok(scripts.length >= 2);
    for (const js of scripts) assert.doesNotThrow(() => new vm.Script(js));
    const ctx = vm.createContext({});
    new vm.Script(scripts[0]).runInContext(ctx);
    assert.equal(ctx.prettyModel('claude-sonnet-5-5'), 'Sonnet 5.5');
    assert.equal(ctx.prettyModel('claude-opus-4-1-20250805'), 'Opus 4.1');
    assert.equal(ctx.prettyModel('claude-3-5-haiku-20241022'), 'Haiku 3.5');
    assert.equal(ctx.prettyModel('sonnet'), 'Sonnet');
    assert.equal(ctx.prettyModel('some-other-model'), 'some-other-model');
    // hive UI: page, its local modules, and nothing outside ui/
    assert.match((await get(port, '/')).body, /src="\/ui\/app\.js"/);
    for (const f of ['app.js', 'hive.js', 'app.css', 'vendor/three.module.min.js', 'vendor/three.core.min.js']) assert.equal((await get(port, '/ui/' + f)).status, 200, f);
    for (const f of ['../swarm-live.mjs', '%2e%2e/swarm-live.mjs', 'package.json', 'nope.js']) assert.equal((await get(port, '/ui/' + f)).status, 404, f);
    // synthetic demo session: one pending ask and every status represented
    const snap = JSON.parse((await get(port, '/api/session')).body);
    assert.equal(snap.asks.length, 1);
    const statuses = new Set(snap.agents.map((a) => a.status));
    for (const st of ['running', 'done', 'waiting', 'failed']) assert.ok(statuses.has(st), st);
    assert.ok(snap.agents.every((a) => a.modelObserved.startsWith('claude-')));
  } finally {
    child.kill();
  }
});

test('swarm-view shows a session started by another one as its agent, not as a project of its own', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swarm-side-'));
  const parent = '11111111-1111-4111-8111-111111111111';
  const side = '22222222-2222-4222-8222-222222222222';
  const local = 'local_33333333-3333-4333-8333-333333333333';
  const at = (min) => new Date(Date.now() - (60 - min) * 60000).toISOString();
  const write = (dir, id, recs) => {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.writeFileSync(path.join(root, dir, id + '.jsonl'), recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  };
  const asst = (min, content, stop) => ({ type: 'assistant', timestamp: at(min), message: { id: 'm' + min, model: 'claude-opus-4-5', stop_reason: stop, content, usage: { input_tokens: 5, output_tokens: 7 } } });
  write('C--work-shop', parent, [
    { type: 'user', timestamp: at(0), uuid: 'u1', origin: { kind: 'human' }, message: { role: 'user', content: 'Build the shop' } },
    asst(1, [{ type: 'tool_use', id: 't1', name: 'mcp__ccd_session__start_session', input: { title: 'Fix prices' } }], 'tool_use'),
    { type: 'user', timestamp: at(2), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: `Started session "Fix prices" (session_id: ${local}, name: fix)` }] }] } },
    asst(3, [{ type: 'tool_use', id: 't2', name: 'SendMessage', input: { to: local, message: 'Also check VAT' } }], 'tool_use'),
  ]);
  write('C--work-shop--claude-worktrees-fix-prices-ab12cd', side, [
    { type: 'derived-from', v: 1, sessionId: side, sessions: [{ type: 'claude_code_session', id: parent, via: 'launch', started: side }] },
    { type: 'custom-title', customTitle: 'Fix prices', sessionId: side },
    { type: 'user', timestamp: at(2), message: { role: 'user', content: '<system-reminder>\nnoise\n</system-reminder>\nTask: correct the prices' } },
    asst(4, [{ type: 'text', text: 'Prices corrected.' }], 'end_turn'),
  ]);
  const { port, child } = await startServer('../skills/swarm-view/scripts/swarm-live.mjs', [], '/api/health', ['--projects-dir', root]);
  try {
    const { sessions } = JSON.parse((await get(port, '/api/sessions')).body);
    assert.deepEqual(sessions.map((s) => [s.id, s.depth, s.agents]), [[parent, 0, 1], [side, 1, 0]]);
    const snap = JSON.parse((await get(port, '/api/session')).body);
    assert.equal(snap.meta.id, parent);
    assert.equal(snap.agents.length, 1);
    const [a] = snap.agents;
    assert.equal(a.description, 'Fix prices');
    assert.equal(a.status, 'done');
    assert.equal(a.tokens.output, 7);
    assert.ok(a.session.endsWith('/' + side));
    assert.deepEqual(snap.posts.filter((p) => p.from === a.id || p.to === a.id).map((p) => [p.kind, p.text]).sort(), [['brief', 'Task: correct the prices'], ['message', 'Also check VAT'], ['report', 'Prices corrected.']]);
  } finally {
    child.kill();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('live dashboard HTML inline script parses', () => {
  const html = renderDashboardHtml(
    { generatedAt: '2026-12-05T14:00:00.000Z', today: '2026-12-05', since7: '2026-11-29', unpriced: [], rows: [], hourlyToday: [], whoRows: [] },
    { live: true }
  );
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length > 0);
  for (const js of scripts) assert.doesNotThrow(() => new vm.Script(js));
});
