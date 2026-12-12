import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createSubprojectTracker, listChildSubprojects, parseCodexRecords, renderDashboardHtml } from '../skills/usage-report/scripts/usage-report.mjs';

const require = createRequire(import.meta.url);
const board = require('../skills/project-brain/scripts/project-brain-board.js');

test('parseCodexRecords parses session_meta, turn_context, and last_token_usage events', () => {
  const recs = [
    { timestamp: '2026-12-05T10:15:00.000Z', type: 'session_meta', payload: { cwd: process.cwd() } },
    { timestamp: '2026-12-05T10:15:01.000Z', type: 'turn_context', payload: { model: 'gpt-5.3-codex', cwd: process.cwd() } },
    {
      timestamp: '2026-12-05T10:15:05.000Z',
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: {
          last_token_usage: { input_tokens: 20000, cached_input_tokens: 15000, output_tokens: 1000, reasoning_output_tokens: 200 },
          total_token_usage: { input_tokens: 20000, cached_input_tokens: 15000, output_tokens: 1000 },
        },
      },
    },
    // Identical cumulative snapshot should be deduplicated
    {
      timestamp: '2026-12-05T10:15:06.000Z',
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: {
          last_token_usage: { input_tokens: 20000, cached_input_tokens: 15000, output_tokens: 1000 },
          total_token_usage: { input_tokens: 20000, cached_input_tokens: 15000, output_tokens: 1000 },
        },
      },
    },
  ];

  const res = parseCodexRecords(recs, { fileKey: 'sample.jsonl' });
  assert.equal(res.calls.length, 1);
  const r = res.calls[0].row;
  assert.equal(r.agent, 'Codex');
  assert.equal(r.model, 'gpt-5.3-codex');
  assert.equal(r.input, 5000);
  assert.equal(r.cacheRead, 15000);
  assert.equal(r.output, 1000);
  assert.equal(r.priced, true);
  assert.ok(r.cost > 0);
  assert.match(r.hour, /^\d{2}$/);
  assert.equal(res.project, path.basename(process.cwd()));
});

test('3-tier project-brain-board discovery classifies non-Brain repo as docs and supports .brain.json', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-test-'));
  try {
    fs.writeFileSync(path.join(tmp, 'PROJECT-STATUS.md'), '# Project Status\n\nActive milestone: Phase 2.', 'utf8');
    fs.mkdirSync(path.join(tmp, 'bench'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'bench', 'EVAL.md'), '# Benchmark Eval\nPassed 10/10.', 'utf8');

    assert.equal(board.hasBrainDocs(tmp), false);
    assert.equal(board.hasAnyMemoryDocs(tmp), true);

    const scanned = board.scanRepo(tmp);
    assert.equal(scanned.mode, 'docs');
    assert.ok(scanned.docs.length >= 2);
    assert.ok(scanned.plan.extra.some((x) => x.file === 'PROJECT-STATUS.md'));

    fs.writeFileSync(path.join(tmp, '.brain.json'), JSON.stringify({ docs: ['bench'] }), 'utf8');
    const custom = board.scanRepo(tmp);
    assert.equal(custom.mode, 'brain');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('renderDashboardHtml renders Obsidian stream/heat/KPIs, 1d button, Codex toggle, and valid inline JS', () => {
  const html = renderDashboardHtml(
    {
      generatedAt: '2026-12-05T14:00:00.000Z',
      today: '2026-12-05',
      since7: '2026-11-29',
      unpriced: [],
      rows: [{ ag: 'Codex', d: '2026-12-05', p: 'demo', m: 'gpt-5-codex', c: 1, in: 5000, out: 500, cr: 1000, cw: 0, usd: 0.01 }],
      hourlyToday: [{ ag: 'Codex', h: '14', p: 'demo', m: 'gpt-5-codex', c: 1, in: 5000, out: 500, cr: 1000, cw: 0, usd: 0.01 }],
      whoRows: [{ ag: 'Codex', d: '2026-12-05', p: 'demo', who: 'Main chat', c: 1, in: 5000, out: 500, cr: 1000, cw: 0, usd: 0.01 }],
    },
    { live: true, brain: { repos: [] }, initialView: 'overview' }
  );

  assert.match(html, /id="stream"/);
  assert.match(html, /id="heat"/);
  assert.match(html, /id="kpis"/);
  assert.doesNotMatch(html, /id="orbit-svg"/);
  assert.match(html, /data-period="1"/);
  assert.match(html, /data-agent="Codex"/);
  assert.match(html, /rel="icon" type="image\/svg\+xml"/);

  const m = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(m && m[1]);
  assert.doesNotThrow(() => new vm.Script(m[1]));
});

test('Superpowers docs/superpowers specs & plans compatibility classifies mode and counts tasks', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-test-'));
  try {
    fs.mkdirSync(path.join(tmp, 'docs', 'superpowers', 'specs'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'docs', 'superpowers', 'plans'), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, 'docs', 'superpowers', 'specs', '2026-12-05-auth.md'),
      '# Auth Spec\n\nOAuth flow design.',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp, 'docs', 'superpowers', 'plans', '2026-12-05-auth.md'),
      '# Auth Plan\n\n- [x] Create schema\n- [ ] Write callback route\n- [ ] Add tests\n',
      'utf8'
    );

    assert.equal(board.hasBrainDocs(tmp), false);
    assert.equal(board.hasSuperpowersDocs(tmp), true);
    assert.equal(board.hasAnyMemoryDocs(tmp), true);

    const scanned = board.scanRepo(tmp);
    assert.equal(scanned.mode, 'superpowers');
    assert.equal(scanned.plan.doneTotal, 1);
    assert.equal(scanned.plan.openTotal, 2);
    assert.ok(scanned.decisions.some((d) => d.file === 'docs/superpowers/specs/2026-12-05-auth.md'));
    assert.ok(scanned.plan.extra.some((p) => p.file === 'docs/superpowers/plans/2026-12-05-auth.md'));

    const html = renderDashboardHtml(
      { generatedAt: '2026-12-05T14:00:00.000Z', today: '2026-12-05', since7: '2026-11-29', unpriced: [], rows: [], hourlyToday: [], whoRows: [] },
      { live: false, brain: { repos: [scanned] }, initialView: 'overview' }
    );
    assert.match(html, /Superpowers/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('scanRepo stops at nested child .git repositories and does not duplicate child journals or decisions', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nested-git-'));
  try {
    fs.mkdirSync(path.join(tmp, '.git'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'docs', 'journal'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'docs', 'decisions'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'docs', 'journal', '2026-12-05.md'), '# Parent Journal\n\nRoot entry.', 'utf8');
    fs.writeFileSync(path.join(tmp, 'docs', 'decisions', '0001-parent.md'), '# 0001 Parent ADR\n\n**Status:** Accepted', 'utf8');

    const child = path.join(tmp, 'child-repo');
    fs.mkdirSync(path.join(child, '.git'), { recursive: true });
    fs.mkdirSync(path.join(child, 'docs', 'journal'), { recursive: true });
    fs.mkdirSync(path.join(child, 'docs', 'decisions'), { recursive: true });
    fs.mkdirSync(path.join(child, 'docs', 'superpowers', 'plans'), { recursive: true });
    fs.writeFileSync(path.join(child, 'docs', 'journal', '2026-12-05.md'), '# Child Journal\n\nChild entry.', 'utf8');
    fs.writeFileSync(path.join(child, 'docs', 'decisions', '0001-child.md'), '# 0001 Child ADR\n\n**Status:** Accepted', 'utf8');
    fs.writeFileSync(path.join(child, 'docs', 'superpowers', 'plans', 'plan.md'), '- [ ] Child task', 'utf8');

    const scanned = board.scanRepo(tmp);
    assert.equal(scanned.journals.length, 1);
    assert.equal(scanned.journals[0].file, 'docs/journal/2026-12-05.md');
    assert.equal(scanned.decisions.length, 1);
    assert.equal(scanned.decisions[0].file, 'docs/decisions/0001-parent.md');
    assert.equal(
      scanned.docs.some((d) => d.file.includes('child-repo')),
      false
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('resolveBrainTargets auto-discovers nested child git/Brain repos without leaking into parent', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nested-discover-'));
  try {
    fs.mkdirSync(path.join(tmp, '.git'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'docs', 'journal'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'docs', 'journal', '2026-12-05.md'), '# Parent Journal\n\nRoot.', 'utf8');

    const childGit = path.join(tmp, 'child-git-app');
    fs.mkdirSync(path.join(childGit, '.git'), { recursive: true });
    fs.mkdirSync(path.join(childGit, 'docs', 'plan'), { recursive: true });
    fs.mkdirSync(path.join(childGit, 'docs', 'journal'), { recursive: true });
    fs.writeFileSync(path.join(childGit, 'docs', 'plan', 'STATUS.md'), '# Child Git Status\n', 'utf8');
    fs.writeFileSync(path.join(childGit, 'docs', 'journal', '2026-12-05.md'), '# Child Git Journal\n', 'utf8');

    const childNoGit = path.join(tmp, 'child-nogit-brain');
    fs.mkdirSync(path.join(childNoGit, 'docs', 'plan'), { recursive: true });
    fs.mkdirSync(path.join(childNoGit, 'docs', 'journal'), { recursive: true });
    fs.writeFileSync(path.join(childNoGit, 'docs', 'plan', 'STATUS.md'), '# Child NoGit Status\n', 'utf8');
    fs.writeFileSync(path.join(childNoGit, 'docs', 'journal', '2026-12-05.md'), '# Child NoGit Journal\n', 'utf8');

    const childPlain = path.join(tmp, 'child-plain-dir');
    fs.mkdirSync(childPlain, { recursive: true });
    fs.writeFileSync(path.join(childPlain, 'README.md'), '# Plain Dir\n', 'utf8');

    const targets = board.resolveBrainTargets([tmp], {});
    assert.equal(targets.length, 3);
    const resolvedNames = targets.map((t) => path.basename(t.dir)).sort();
    assert.deepEqual(resolvedNames, ['child-git-app', 'child-nogit-brain', path.basename(tmp)].sort());

    const repos = board.discoverBrainRepos([tmp], {});
    assert.equal(repos.length, 3);
    const byName = Object.fromEntries(repos.map((r) => [r.name, r]));
    assert.equal(byName[path.basename(tmp)].journals.length, 1);
    assert.equal(byName['child-git-app'].mode, 'brain');
    assert.equal(byName['child-git-app'].journals.length, 1);
    assert.equal(byName['child-nogit-brain'].mode, 'brain');
    assert.equal(byName['child-nogit-brain'].journals.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('createSubprojectTracker attributes dedicated child-app chats while keeping multi-repo chats on parent', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'subproj-track-'));
  try {
    const wsName = path.basename(tmp);
    fs.mkdirSync(path.join(tmp, 'child-a', '.git'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'child-b', '.git'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.agents', 'skills'), { recursive: true });

    const childMap = listChildSubprojects(tmp);
    assert.equal(childMap.size, 2);
    assert.ok(childMap.has('child-a'));
    assert.ok(childMap.has('child-b'));

    // Case A: dedicated child chat (even with root docs & .agents skill reads)
    const dedicated = createSubprojectTracker(tmp, childMap);
    for (let i = 0; i < 20; i++) dedicated.scan(`Edited C:\\dev\\${wsName}\\child-a\\docs\\spec.md`);
    for (let i = 0; i < 3; i++) dedicated.scan(`Read C:\\dev\\${wsName}\\docs\\STATUS.md`);
    for (let i = 0; i < 15; i++) dedicated.scan(`Read C:\\dev\\${wsName}\\.agents\\skills\\app-factory\\SKILL.md`);
    const resolvedA = dedicated.resolve();
    assert.ok(resolvedA);
    assert.equal(resolvedA.name, 'child-a');

    // Case B: multi-repo chat touching both child-a and child-b stays on parent
    const multi = createSubprojectTracker(tmp, childMap);
    for (let i = 0; i < 20; i++) multi.scan(`Read C:\\dev\\${wsName}\\child-a\\README.md`);
    for (let i = 0; i < 15; i++) multi.scan(`Read C:\\dev\\${wsName}\\child-b\\README.md`);
    for (let i = 0; i < 10; i++) multi.scan(`Read C:\\dev\\${wsName}\\docs\\journal.md`);
    assert.equal(multi.resolve(), null);

    // Case C: brief mention (< 3 hits) stays on parent
    const brief = createSubprojectTracker(tmp, childMap);
    for (let i = 0; i < 2; i++) brief.scan(`See C:\\dev\\${wsName}\\child-a\\README.md`);
    for (let i = 0; i < 15; i++) brief.scan(`Edit C:\\dev\\${wsName}\\docs\\STATUS.md`);
    assert.equal(brief.resolve(), null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
