#!/usr/bin/env node
// Git workflow for the agentic-calis skill: one worktree per agent, section check,
// local merge + test, "working-NNN" tags and rollback. Zero dependencies.
// The only network use is `git push` to origin, and only with "push": true in .agentic/config.json.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const CONFIG = '.agentic/config.json';
const USAGE = `Usage: node agentic.mjs <command>
  start <agent>            create or update .worktrees/<agent> and print its path
  check <agent>            fail if agent/<agent> changed files outside its section
  merge <agent> <message>  check, merge here, test, tag working-NNN, push if enabled
  baseline [message]       test the main branch as it is and tag it
  rollback <working-NNN>   return to a working version with a new commit
  list                     show the working versions`;

class Stop extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

let root = process.cwd();
const run = (args, cwd = root) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error) throw new Stop(`cannot run git: ${r.error.message}`);
  return r;
};
const git = (args, cwd) => {
  const r = run(args, cwd);
  if (r.status !== 0) throw new Stop(`git ${args[0]} failed: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
};
const ok = (args, cwd) => run(args, cwd).status === 0;
const hasBranch = (name) => ok(['show-ref', '--verify', '--quiet', `refs/heads/${name}`]);
const isDirty = (cwd) => git(['status', '--porcelain'], cwd) !== '';

function parseConfig(text, where) {
  let c;
  try {
    c = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Stop(`${where}: ${err.message}`);
  }
  if (!c || typeof c.test !== 'string' || !c.test.trim()) throw new Stop(`${where}: "test" command is missing`);
  if (!c.sections || typeof c.sections !== 'object') throw new Stop(`${where}: "sections" is missing`);
  for (const [name, paths] of Object.entries(c.sections)) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new Stop(`${where}: agent name "${name}" must be a-z, 0-9 and single hyphens`);
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string' && p)) throw new Stop(`${where}: "${name}" needs a list of paths`);
  }
  return c;
}

function config() {
  const file = resolve(root, CONFIG);
  if (!existsSync(file)) throw new Stop(`${CONFIG} not found; agree the roster first`);
  return parseConfig(readFileSync(file, 'utf8'), CONFIG);
}

function section(agent) {
  if (!agent) throw new Stop(USAGE);
  const { sections } = config();
  if (!Object.hasOwn(sections, agent)) throw new Stop(`"${agent}" is not in the roster`);
  return sections[agent];
}

function needCleanMain(main) {
  if (git(['branch', '--show-current']) !== main) throw new Stop(`the main folder must be on ${main}`);
  if (isDirty()) throw new Stop(`${main} has uncommitted changes`);
}

function check(main, agent) {
  const paths = section(agent);
  if (!hasBranch(`agent/${agent}`)) throw new Stop(`branch agent/${agent} does not exist`);
  // --no-renames: a file moved out of someone else's section counts as a change there too.
  const files = git(['diff', '-z', '--name-only', '--no-renames', `${main}...agent/${agent}`]).split('\0').filter(Boolean);
  const outside = files.filter((f) => !paths.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)));
  if (outside.length) throw new Stop(`${agent} changed files outside its section:\n  ${outside.join('\n  ')}`);
}

function test() {
  const { test: command } = config();
  console.log(`Testing: ${command}`);
  return spawnSync(command, { cwd: root, shell: true, stdio: ['ignore', 'inherit', 'inherit'] }).status === 0;
}

function tagAndPush(main, message) {
  const last = Math.max(0, ...git(['tag', '-l', 'working-*']).split('\n').map((t) => Number(/^working-(\d+)$/.exec(t)?.[1] ?? 0)));
  const tag = `working-${String(last + 1).padStart(3, '0')}`;
  git(['tag', '-a', tag, '-m', message]);
  console.log(`Working version: ${tag}`);
  if (config().push !== true) return;
  const r = run(['push', '--atomic', 'origin', main, tag]);
  if (r.status !== 0) throw new Stop(`${tag} is ready on this computer but was not pushed: ${r.stderr.trim()}`, 3);
  console.log(`Pushed ${main} and ${tag}`);
}

/** Runs `change`, tests, commits. Any failure puts the (previously clean) main branch back. */
function commitIfWorking(main, message, change) {
  const before = git(['rev-parse', 'HEAD']);
  try {
    change();
    if (!test()) throw new Stop('the test failed');
    git(['commit', '-q', '--allow-empty', '-m', message]);
  } catch (err) {
    git(['reset', '-q', '--hard', before]);
    throw new Stop(`${err.message}\n${main} was not changed`);
  }
  tagAndPush(main, message);
}

const commands = {
  start(main, agent) {
    section(agent);
    const exclude = resolve(root, git(['rev-parse', '--git-path', 'info/exclude']));
    if (!existsSync(exclude) || !readFileSync(exclude, 'utf8').split(/\r?\n/).includes('/.worktrees/')) {
      mkdirSync(dirname(exclude), { recursive: true });
      appendFileSync(exclude, '\n/.worktrees/\n');
    }
    const dir = resolve(root, '.worktrees', agent);
    const branch = `agent/${agent}`;
    if (!existsSync(dir)) {
      git(['worktree', 'prune']);
      git(['worktree', 'add', '-q', ...(hasBranch(branch) ? [dir, branch] : ['-b', branch, dir, main])]);
    }
    if (isDirty(dir)) throw new Stop(`${dir} has uncommitted work`);
    if (!ok(['merge', '-q', '--ff-only', main], dir)) throw new Stop(`${branch} has work that is not merged yet`);
    console.log(dir);
  },
  check(main, agent) {
    check(main, agent);
    console.log(`${agent} stayed in its section`);
  },
  merge(main, agent, message) {
    if (!message) throw new Stop(USAGE);
    needCleanMain(main);
    check(main, agent);
    const dir = resolve(root, '.worktrees', agent);
    if (existsSync(dir) && isDirty(dir)) throw new Stop(`${agent} has not committed its work`);
    if (git(['rev-list', '--count', `${main}..agent/${agent}`]) === '0') throw new Stop('nothing new to merge');
    commitIfWorking(main, `${agent}: ${message}`, () => {
      const r = run(['merge', '-q', '--no-ff', '--no-commit', `agent/${agent}`]);
      if (r.status !== 0) throw new Stop(`merge conflict:\n${(r.stdout + r.stderr).trim()}`);
    });
  },
  baseline(main, message = 'baseline') {
    needCleanMain(main);
    if (!test()) throw new Stop('the test failed; no tag was made');
    tagAndPush(main, message);
  },
  rollback(main, tag) {
    if (!/^working-\d+$/.test(tag ?? '')) throw new Stop(USAGE);
    needCleanMain(main);
    if (!ok(['show-ref', '--verify', '--quiet', `refs/tags/${tag}`])) throw new Stop(`${tag} does not exist`);
    if (ok(['diff', '--quiet', tag, 'HEAD', '--', '.', `:(exclude)${CONFIG}`])) throw new Stop(`${main} is already the same as ${tag}`);
    const now = config();
    commitIfWorking(main, `rollback to ${tag}`, () => {
      git(['restore', `--source=${tag}`, '--staged', '--worktree', '--', '.']);
      // The old version is tested the old way, but keeps today's roster and push setting.
      const old = config();
      writeFileSync(resolve(root, CONFIG), `${JSON.stringify({ ...now, test: old.test }, null, 2)}\n`);
      git(['add', '--', CONFIG]);
    });
  },
  list() {
    console.log(git(['tag', '-l', 'working-*', '--sort=-version:refname', '--format=%(refname:short)  %(creatordate:short)  %(contents:subject)']));
  },
};

try {
  const [name, ...args] = process.argv.slice(2);
  if (!name || !Object.hasOwn(commands, name)) throw new Stop(USAGE);
  if (!ok(['rev-parse', '--git-dir'])) throw new Stop('this is not a git repository');
  // The first worktree is always the main folder, so agents' worktrees work as a starting point too.
  root = git(['worktree', 'list', '--porcelain']).split(/\r?\n/)[0].replace(/^worktree /, '');
  const main = ['main', 'master'].find(hasBranch);
  if (!main) throw new Stop('no main or master branch');
  commands[name](main, ...args);
} catch (err) {
  if (!(err instanceof Stop)) throw err;
  console.error(`error: ${err.message}`);
  process.exitCode = err.code;
}
