#!/usr/bin/env node
// Validates every skills/*/SKILL.md against the Agent Skills spec (https://agentskills.io/specification)
// and checks that .claude-plugin/marketplace.json lists each skill. Zero dependencies.
// Usage: node scripts/validate-skills.mjs [repoRoot]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..'));
const KNOWN = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
const errors = [];
const warnings = [];

/** Minimal YAML subset: `key: value` scalars and one nested map level (2-space indent). */
export function parseFrontmatter(text) {
  const m = text.replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const data = {};
  let current = null;
  for (const raw of m[1].split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const nested = raw.match(/^\s{2,}([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (nested && current) {
      data[current][nested[1]] = unquote(nested[2]);
      continue;
    }
    const top = raw.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!top) throw new Error(`cannot parse frontmatter line: ${raw}`);
    if (top[2] === '') {
      data[top[1]] = {};
      current = top[1];
    } else {
      data[top[1]] = unquote(top[2]);
      current = null;
    }
  }
  return { data, body: m[2] };
}

function unquote(v) {
  const s = v.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  return s;
}

const skillsDir = join(ROOT, 'skills');
const skillNames = readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

for (const dir of skillNames) {
  const file = join(skillsDir, dir, 'SKILL.md');
  const where = `skills/${dir}/SKILL.md`;
  if (!existsSync(file)) {
    errors.push(`${where}: missing`);
    continue;
  }
  let fm;
  try {
    fm = parseFrontmatter(readFileSync(file, 'utf8'));
  } catch (err) {
    errors.push(`${where}: ${err.message}`);
    continue;
  }
  if (!fm) {
    errors.push(`${where}: no YAML frontmatter`);
    continue;
  }
  const { data, body } = fm;
  for (const k of Object.keys(data)) if (!KNOWN.has(k)) warnings.push(`${where}: unknown field "${k}"`);
  const name = data.name;
  if (typeof name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64) {
    errors.push(`${where}: name must be 1-64 chars of a-z, 0-9 and single hyphens`);
  } else if (name !== dir) errors.push(`${where}: name "${name}" must match folder "${dir}"`);
  const desc = data.description;
  if (typeof desc !== 'string' || !desc.trim()) errors.push(`${where}: description is required`);
  else if (desc.length > 1024) errors.push(`${where}: description is ${desc.length} chars (max 1024)`);
  if (data.compatibility !== undefined && (typeof data.compatibility !== 'string' || !data.compatibility || data.compatibility.length > 500)) {
    errors.push(`${where}: compatibility must be 1-500 chars`);
  }
  if (data.metadata !== undefined) {
    if (typeof data.metadata !== 'object') errors.push(`${where}: metadata must be a map`);
    else for (const [k, v] of Object.entries(data.metadata)) if (typeof v !== 'string') errors.push(`${where}: metadata.${k} must be a string`);
  }
  if (!data.license) warnings.push(`${where}: no license field`);
  if (!data.metadata || !data.metadata.version) warnings.push(`${where}: no metadata.version`);
  const lines = body.split(/\r?\n/).length;
  if (lines > 500) errors.push(`${where}: body is ${lines} lines (keep under 500)`);
  // relative links must resolve inside the skill folder
  for (const link of body.matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g)) {
    const target = link[1].split('#')[0];
    if (target && !existsSync(join(skillsDir, dir, target))) errors.push(`${where}: broken link ${target}`);
  }
}

const mpFile = join(ROOT, '.claude-plugin', 'marketplace.json');
if (!existsSync(mpFile)) errors.push('.claude-plugin/marketplace.json: missing');
else {
  try {
    const mp = JSON.parse(readFileSync(mpFile, 'utf8'));
    if (!mp.name || !/^[a-z0-9-]+$/.test(mp.name)) errors.push('marketplace.json: name must be kebab-case');
    if (!mp.owner || !mp.owner.name) errors.push('marketplace.json: owner.name is required');
    const listed = new Set();
    const pluginNames = new Set();
    for (const p of mp.plugins || []) {
      if (!p.name || pluginNames.has(p.name)) errors.push(`marketplace.json: duplicate or missing plugin name ${p.name}`);
      pluginNames.add(p.name);
      if (!p.source) errors.push(`marketplace.json: plugin ${p.name} has no source`);
      for (const s of p.skills || []) {
        const rel = s.replace(/^\.\//, '');
        if (!existsSync(join(ROOT, rel, 'SKILL.md'))) errors.push(`marketplace.json: ${p.name} lists missing skill ${s}`);
        listed.add(rel);
      }
    }
    for (const dir of skillNames) if (!listed.has(`skills/${dir}`)) errors.push(`marketplace.json: skills/${dir} is not listed in any plugin`);
  } catch (err) {
    errors.push(`marketplace.json: ${err.message}`);
  }
}

for (const w of warnings) console.warn(`warn  ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error ${e}`);
  console.error(`\n${errors.length} error(s) in ${skillNames.length} skill(s).`);
  process.exit(1);
}
console.log(`ok    ${skillNames.length} skill(s) valid: ${skillNames.join(', ')}`);
