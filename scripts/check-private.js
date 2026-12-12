#!/usr/bin/env node
/**
 * Scans project text files for forbidden private terms (from git-ignored `.private-terms.local`)
 * and leaked OS user home paths (e.g., C:\Users\<name>, /Users/<name>, /home/<name>).
 * Exit 0 = clean, Exit 1 = leak detected.
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const TERMS_FILE = path.join(ROOT, '.private-terms.local');
const SKIP_DIRS = new Set(['.git', 'node_modules', '.expo', 'dist', 'build', '.next', '__pycache__']);
const SKIP_FILES = new Set(['.private-terms.local', '.private-terms.local.example']);
const TEXT_EXT = new Set([
  '.md', '.txt', '.json', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs',
  '.py', '.ps1', '.sh', '.yml', '.yaml', '.toml', '.env', '.html', '.css', '.sql'
]);

const PLACEHOLDER_USERS = new Set(['user', 'username', 'your-user', 'owner', 'name', '<user>', '<name>', '%username%']);

function loadPrivateTerms() {
  if (!fs.existsSync(TERMS_FILE)) return [];
  return fs.readFileSync(TERMS_FILE, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (!SKIP_FILES.has(entry.name)) {
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXT.has(ext) || entry.name.startsWith('.')) out.push(full);
    }
  }
  return out;
}

const privateTerms = loadPrivateTerms();
const userPathRe = /(?:[A-Za-z]:\\Users\\|\/Users\/|\/home\/)([A-Za-z0-9._-]+)/g;
const findings = [];

for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file);
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  const lines = content.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const lower = line.toLowerCase();
    for (const term of privateTerms) {
      if (lower.includes(term.toLowerCase())) {
        findings.push(`${rel}:${idx + 1}: matched private term "${term}"`);
      }
    }
    userPathRe.lastIndex = 0;
    let m;
    while ((m = userPathRe.exec(line)) !== null) {
      if (!PLACEHOLDER_USERS.has(m[1].toLowerCase())) {
        findings.push(`${rel}:${idx + 1}: leaked OS user home path "${m[0]}"`);
      }
    }
  });
}

if (findings.length > 0) {
  console.error('Privacy guard failed:');
  findings.forEach((f) => console.error(`  - ${f}`));
  process.exit(1);
}

console.log(`Privacy guard passed (${privateTerms.length} local term(s) checked).`);
