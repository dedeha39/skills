// Row-level diff of two dashboard payloads, sent as SSE `delta` events.
// Keys must match the client's rk() in renderDashboardHtml.
export const DELTA_KEYS = {
  rows: (r) => `${r.ag}\u0001${r.d}\u0001${r.p}\u0001${r.m}`,
  hourlyToday: (r) => `${r.ag}\u0001${r.h}\u0001${r.p}\u0001${r.m}`,
  whoRows: (r) => `${r.ag}\u0001${r.d}\u0001${r.p}\u0001${r.who}`,
};

/** Returns { rows?: {set, del}, hourlyToday?: {...}, whoRows?: {...} } with only changed entries. */
export function diffPayload(prev, next) {
  const out = {};
  for (const [kind, keyOf] of Object.entries(DELTA_KEYS)) {
    const before = new Map((prev[kind] || []).map((r) => [keyOf(r), r]));
    const set = [];
    const seen = new Set();
    for (const r of next[kind] || []) {
      const k = keyOf(r);
      seen.add(k);
      const old = before.get(k);
      if (!old || JSON.stringify(old) !== JSON.stringify(r)) set.push(r);
    }
    const del = [...before.keys()].filter((k) => !seen.has(k));
    if (set.length || del.length) out[kind] = { set, del };
  }
  return out;
}

/** Applies a diff produced by diffPayload() to a payload (used by tests; the browser has its own copy). */
export function applyDelta(payload, delta) {
  const out = { ...payload };
  for (const [kind, keyOf] of Object.entries(DELTA_KEYS)) {
    const ch = delta[kind];
    if (!ch) continue;
    const m = new Map((payload[kind] || []).map((r) => [keyOf(r), r]));
    for (const k of ch.del || []) m.delete(k);
    for (const r of ch.set || []) m.set(keyOf(r), r);
    out[kind] = [...m.values()];
  }
  return out;
}
