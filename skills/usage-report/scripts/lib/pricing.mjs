// Price table loading, model-id normalisation and cost calculation (zero dependencies).
// Unknown models are never priced by guesswork: lookupPrice() returns null and the
// dashboard reports them as "unpriced" instead of silently counting $0.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PRICES_FILE = join(HERE, '..', 'prices.json');

// Suffix segments that only describe an effort level, a routing tier or a snapshot,
// never a different model. "claude-opus-5-5-high" -> "claude-opus-5-5".
const VARIANT_SEGMENT = /^(?:low|medium|high|xhigh|max|minimal|none|thinking|fast|tiered|latest|preview|exp|experimental|\d{8})$/;

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
}

/** Loads prices.json (and an optional local override file merged on top). */
export function loadPrices({ file = DEFAULT_PRICES_FILE, overrideFile = null } = {}) {
  let table = { models: {}, aliases: {}, defaults: {} };
  try {
    table = readJson(file);
  } catch (err) {
    process.emitWarning(`usage-report: could not read ${file}: ${err.message}`);
  }
  if (overrideFile && existsSync(overrideFile)) {
    try {
      const extra = readJson(overrideFile);
      table = {
        ...table,
        models: { ...(table.models || {}), ...(extra.models || {}) },
        aliases: { ...(table.aliases || {}), ...(extra.aliases || {}) },
      };
    } catch (err) {
      process.emitWarning(`usage-report: ignoring malformed ${overrideFile}: ${err.message}`);
    }
  }
  return createPricing(table);
}

/** Lower-cases and strips provider prefixes and snapshot/context suffixes from a model id. */
export function normalizeModelId(id) {
  if (typeof id !== 'string') return '';
  let s = id.trim().toLowerCase();
  s = s.replace(/\[[^\]]*\]$/, ''); // claude-opus-4-6[1m]
  s = s.replace(/^(?:[a-z]{2,4}\.)?anthropic\./, ''); // us.anthropic.claude-... (Bedrock)
  s = s.replace(/^(?:anthropic|openai|google|models)\//, ''); // router / Gemini "models/" prefixes
  s = s.replace(/-v\d+(?::\d+)?$/, ''); // Bedrock -v1:0
  s = s.replace(/@\d{8}$/, ''); // Vertex @20250929
  s = s.replace(/-\d{4}-\d{2}-\d{2}$/, ''); // OpenAI dated snapshots
  return s;
}

export function createPricing(table) {
  const models = {};
  for (const [k, v] of Object.entries(table.models || {})) {
    if (v && typeof v === 'object' && Number.isFinite(v.input)) models[k.toLowerCase()] = v;
  }
  const aliases = {};
  for (const [k, v] of Object.entries(table.aliases || {})) {
    if (typeof v === 'string' && !k.startsWith('$')) aliases[k.toLowerCase()] = v.toLowerCase();
  }
  const keysByLength = Object.keys(models).sort((a, b) => b.length - a.length);
  const defaults = { cacheWrite5mMultiplier: 1.25, cacheWrite1hMultiplier: 2, ...(table.defaults || {}) };
  const memo = new Map();

  function resolve(model) {
    const norm = normalizeModelId(model);
    if (!norm) return null;
    if (models[norm]) return norm;
    if (aliases[norm] && models[aliases[norm]]) return aliases[norm];
    for (const key of keysByLength) {
      if (!norm.startsWith(key + '-')) continue;
      const rest = norm.slice(key.length + 1).split('-');
      if (rest.every((seg) => VARIANT_SEGMENT.test(seg))) return key;
    }
    for (const [alias, target] of Object.entries(aliases)) {
      if (norm.startsWith(alias + '-') && models[target]) {
        const rest = norm.slice(alias.length + 1).split('-');
        if (rest.every((seg) => VARIANT_SEGMENT.test(seg))) return target;
      }
    }
    return null;
  }

  /** Returns { id, price } for a model id, or null when the model is unpriced. */
  function lookup(model) {
    if (memo.has(model)) return memo.get(model);
    const id = resolve(model);
    const res = id ? { id, price: models[id] } : null;
    memo.set(model, res);
    return res;
  }

  /**
   * Cost in USD for one request. Tokens: { input, output, cacheRead, cache5m, cache1h }.
   * Long-context tiers are applied per request (prompt = input + cache reads + cache writes).
   */
  function cost(model, t) {
    const hit = lookup(model);
    if (!hit) return null;
    let p = hit.price;
    const prompt = (t.input || 0) + (t.cacheRead || 0) + (t.cache5m || 0) + (t.cache1h || 0);
    if (p.longContext && prompt > p.longContext.thresholdTokens) p = { ...p, ...p.longContext };
    const w5 = Number.isFinite(p.cacheWrite5m) ? p.cacheWrite5m : p.input * defaults.cacheWrite5mMultiplier;
    const w1 = Number.isFinite(p.cacheWrite1h) ? p.cacheWrite1h : p.input * defaults.cacheWrite1hMultiplier;
    const read = Number.isFinite(p.cacheRead) ? p.cacheRead : p.input;
    return (
      ((t.input || 0) * p.input +
        (t.output || 0) * (p.output || 0) +
        (t.cacheRead || 0) * read +
        (t.cache5m || 0) * w5 +
        (t.cache1h || 0) * w1) /
      1e6
    );
  }

  return {
    lookup,
    cost,
    lastVerified: table.lastVerified || null,
    sources: table.sources || {},
    modelCount: Object.keys(models).length,
  };
}
