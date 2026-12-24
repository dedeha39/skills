// Real model names for Antigravity calls whose transcript line has none. Antigravity keeps one
// protobuf row per generation (conversations/<id>.db, gen_metadata) with the same token counts as
// the transcript, so a call is matched on input|output tokens. Ambiguous matches stay unknown.
import { existsSync } from 'node:fs';

const MODEL = /^(?:gemini|claude|gpt|glm|deepseek|qwen)-[a-z0-9.-]+$/;

function walk(buf, path, out) {
  let i = 0;
  const varint = () => {
    let r = 0;
    let m = 1;
    for (;;) {
      if (i >= buf.length) throw new RangeError('eof');
      const c = buf[i++];
      r += (c & 127) * m;
      if (!(c & 128)) return r;
      m *= 128;
    }
  };
  while (i < buf.length) {
    const tag = varint();
    const wire = tag % 8;
    const p = `${path}/${Math.floor(tag / 8)}`;
    if (wire === 0) out.push([p, varint()]);
    else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else if (wire === 2) {
      const n = varint();
      if (i + n > buf.length) throw new RangeError('eof');
      const s = buf.subarray(i, i + n);
      i += n;
      const text = Buffer.from(s).toString('utf8');
      if (/^[\x20-\x7e]{3,}$/.test(text)) out.push([p, text]);
      else {
        const inner = [];
        try {
          walk(s, p, inner);
          out.push(...inner);
        } catch {
          /* not a message */
        }
      }
    } else throw new RangeError('wire');
  }
  return out;
}

export function readAgyModels(dbFile) {
  const map = new Map();
  const sqlite = process.getBuiltinModule?.('node:sqlite');
  if (!sqlite || !existsSync(dbFile)) return map;
  let db;
  try {
    db = new sqlite.DatabaseSync(dbFile, { readOnly: true });
    for (const { data } of db.prepare('select data from gen_metadata').all()) {
      let f;
      try {
        f = walk(data, '', []);
      } catch {
        continue;
      }
      const get = (p) => f.find((e) => e[0] === p)?.[1];
      const model = get('/1/19');
      if (typeof model !== 'string' || !MODEL.test(model)) continue;
      const key = `${get('/1/4/2') || 0}|${get('/1/4/3') || 0}`;
      map.set(key, map.has(key) && map.get(key) !== model ? null : model);
    }
  } catch {
    /* locked or another schema */
  } finally {
    db?.close();
  }
  return map;
}
