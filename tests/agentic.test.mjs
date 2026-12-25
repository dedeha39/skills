// agentic-calis: runs the workflow script in throwaway git repos with a local bare repo as "origin".
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../skills/agentic-calis/scripts/agentic.mjs', import.meta.url));

function project(t, { branch = 'main', push = false } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'agentic test-'));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
  const root = join(base, 'app');
  const origin = join(base, 'origin.git');
  mkdirSync(root);
  const git = (args, cwd = root) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const write = (file, text, dir = root) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  git(['init', '-q', '-b', branch]);
  for (const [k, v] of [['user.name', 'test'], ['user.email', 'test@example.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false'], ['tag.gpgsign', 'false']]) git(['config', k, v]);
  git(['init', '-q', '--bare', '-b', branch, origin]);
  git(['remote', 'add', 'origin', origin]);
  const config = { push, test: 'node check.js', sections: { coordinator: ['.agentic/', 'check.js'], ui: ['src/ui/'], api: ['src/api/'] } };
  write('.agentic/config.json', JSON.stringify(config));
  write('check.js', "process.exit(require('fs').existsSync('src/api/broken') ? 1 : 0);\n");
  write('src/ui/a.txt', 'one\n');
  write('src/api/a.txt', 'one\n');
  git(['add', '-A']);
  git(['commit', '-qm', 'first']);
  const run = (args, cwd = root) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
  const pass = (args, cwd) => {
    const r = run(args, cwd);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const fail = (args, pattern, code = 1) => {
    const head = git(['rev-parse', branch]);
    const r = run(args);
    assert.equal(r.status, code, r.stdout + r.stderr);
    assert.match(r.stderr, pattern);
    if (code === 1) assert.equal(git(['rev-parse', branch]), head, 'main branch must not move');
    assert.equal(git(['status', '--porcelain']), '', 'main folder must stay clean');
  };
  const tree = (agent) => join(root, '.worktrees', agent);
  const work = (agent, file, text) => {
    write(file, text, tree(agent));
    git(['add', '-A'], tree(agent));
    git(['commit', '-qm', 'work'], tree(agent));
  };
  const remoteTags = () => git(['tag', '-l'], origin);
  return { root, origin, git, write, pass, fail, tree, work, config, remoteTags };
}

for (const branch of ['main', 'master']) {
  test(`agents work in parallel, merges are tagged and can be rolled back (${branch})`, (t) => {
    const p = project(t, { branch });
    assert.match(p.pass(['baseline']), /working-001/);
    assert.ok(existsSync(p.pass(['start', 'ui']).trim()), 'start prints an existing path');
    p.pass(['start', 'api']);
    p.work('ui', 'src/ui/new.txt', 'ui');
    p.work('api', 'src/api/new.txt', 'api');
    assert.match(p.pass(['merge', 'ui', 'menu'], p.tree('ui')), /working-002/, 'works from inside a worktree');
    assert.match(p.pass(['merge', 'api', 'route']), /working-003/);
    p.pass(['rollback', 'working-001']);
    assert.ok(!existsSync(join(p.root, 'src/ui/new.txt')));
    p.pass(['rollback', 'working-003']);
    assert.ok(existsSync(join(p.root, 'src/ui/new.txt')) && existsSync(join(p.root, 'src/api/new.txt')));
    assert.match(p.pass(['list']), /^working-005 .*rollback to working-003\nworking-004/);
    assert.equal(p.remoteTags(), '', 'nothing is pushed while "push" is false, even with an origin');
  });
}

test('refused merges leave the main branch alone', (t) => {
  const p = project(t);
  p.pass(['baseline']);
  p.fail(['start', 'nobody'], /not in the roster/);
  p.fail(['rollback', 'working-009'], /does not exist/);
  p.fail(['rollback', 'working-001'], /already the same/);
  p.pass(['start', 'ui']);
  p.pass(['start', 'api']);
  p.fail(['merge', 'ui', 'x'], /nothing new/);
  p.write('src/ui/a.txt', 'draft\n', p.tree('ui'));
  p.fail(['merge', 'ui', 'x'], /not committed/);
  p.git(['checkout', '-q', '--', '.'], p.tree('ui'));

  p.git(['mv', 'src/api/a.txt', 'src/ui/stolen.txt'], p.tree('ui'));
  p.git(['commit', '-qm', 'move'], p.tree('ui'));
  p.fail(['merge', 'ui', 'x'], /outside its section:\s+src\/api\/a\.txt/);

  p.work('api', 'src/api/broken', '');
  p.fail(['merge', 'api', 'x'], /test failed/);

  p.git(['reset', '-q', '--hard', 'main'], p.tree('ui'));
  p.work('ui', 'src/ui/a.txt', 'theirs\n');
  p.write('src/ui/a.txt', 'ours\n');
  p.git(['commit', '-qam', 'ours']);
  p.fail(['merge', 'ui', 'x'], /merge conflict/);
  assert.equal(p.git(['tag', '-l']), 'working-001');
});

test('push is opt-in, and a rollback keeps the current roster and push setting', (t) => {
  const p = project(t);
  p.pass(['baseline']);
  p.pass(['start', 'coordinator']);
  p.work('coordinator', '.agentic/config.json', JSON.stringify({ ...p.config, push: true, sections: { ...p.config.sections, docs: ['docs/'] } }));
  p.pass(['merge', 'coordinator', 'go to GitHub']);
  assert.match(p.remoteTags(), /working-002/);
  p.pass(['start', 'ui']);
  p.work('ui', 'src/ui/new.txt', 'ui');
  p.pass(['merge', 'ui', 'menu']);
  p.pass(['rollback', 'working-001']);
  const after = JSON.parse(readFileSync(join(p.root, '.agentic/config.json'), 'utf8'));
  assert.equal(after.push, true);
  assert.deepEqual(after.sections.docs, ['docs/']);
  assert.equal(p.git(['rev-parse', 'main'], p.origin), p.git(['rev-parse', 'main']));

  p.git(['remote', 'set-url', 'origin', `${p.origin}-missing`]);
  p.fail(['rollback', 'working-003'], /ready on this computer but was not pushed/, 3);
});
