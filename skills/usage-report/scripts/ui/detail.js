import { color, fam, order, pretty } from '/ui/models.js';

const T = {
  tr: {
    sum: 'Özet', use: 'Detay', notes: 'Notlar', all: 'Bütün projeler', find: 'Proje bul', loose: { agy: 'Klasörsüz Antigravity sohbetleri', cc: 'Klasörsüz Claude oturumları' }, less: 'Kapat', only: (n) => `Az kullanılan ${n} proje`,
    dark: 'Koyu', light: 'Açık', mini: 'Mini şerit', old: 'Eski panel', menu: 'Projeler', jump: 'Ara', share: 'Kart indir', d1: 'Bugün', days: (n) => `${n} gün`, whole: 'Tümü', every: 'Hepsi',
    cost: 'Tutar', tokens: 'Token', calls: 'Çağrı', cache: 'Cache payı', up: (x) => `${x} arttı`, down: (x) => `${x} azaldı`, vs: 'Önceki aynı uzunluktaki döneme göre', same: 'değişmedi', was: (x) => `önceden ${x}`, wasDay: (x) => `dün ${x}`, unp: (n) => `${n} çağrı fiyatsız`,
    about: (n, d) => `${d} tarihinden beri ${n} çağrı. Tutarlar API liste fiyatı, abonelikte planını ödersin.`, by: { f: 'Model', g: 'Proje', ag: 'Agent' }, chart: { cost: 'Günlere göre tutar', tokens: 'Günlere göre token', calls: 'Günlere göre çağrı' }, chartH: { cost: 'Saatlere göre tutar', tokens: 'Saatlere göre token', calls: 'Saatlere göre çağrı' }, other: 'Diğer', only1: (d) => `Yalnızca ${d}`, clear: 'Günü bırak', none: 'Bu seçimde kayıt yok',
    shape: { flow: 'Akış', comb: '3D petek' }, combTitle: { cost: 'Projelere göre tutar', tokens: 'Projelere göre token', calls: 'Projelere göre çağrı' }, reset: 'Seçimi temizle', note: 'not', noteOf: (p) => `${p} notlarını aç`, ncols: ['Proje', 'Belge', 'Günlük', 'Karar', 'Hata', 'Biten iş', 'Varsayım', 'Durum'], facts: { today: 'Bugün', week: 'Son 7 gün', top: 'En yoğun gün', run: 'Aralıksız', runV: (a, b) => `${a} gün, rekor ${b}` }, part: (x) => `toplamın ${x} kadarı`, weeks: 'Son 12 hafta', active: (n) => `84 günün ${n} tanesinde çalışmışsın`, hours: 'Günün saatleri', tab: { g: 'Projeler', f: 'Modeller', ag: 'Agent’lar', who: 'Ana / alt agent', d: 'Günler', n: 'Notlar' }, filter: 'Tabloda ara', csv: 'CSV', cols: { k: 'Ad', c: 'Çağrı', in: 'Girdi', out: 'Çıktı', cr: 'Cache okuma', cw: 'Cache yazma', usd: 'Tutar', p: 'Pay' }, who: { 'Main chat': 'Ana sohbet', 'Sub-agents': 'Alt agent’lar' }, prices: (d) => `Fiyatlar en son ${d} tarihinde kontrol edildi.`, unpL: (l) => `Fiyatı bilinmeyen ve toplama katılmayan: ${l}.`,
    repos: 'Projelerin notları', rc: (r) => [`${r.docs} belge`, r.j ? `${r.j} günlük` : '', r.dec ? `${r.dec} karar` : '', r.bugs ? `${r.bugs} hata kaydı` : '', r.com ? `son ${r.com} commit okundu` : ''], tasks: (a, b) => `${a}/${b} iş bitti`,
    ntab: { journals: 'Günlük', decisions: 'Kararlar', bugs: 'Hatalar', plan: 'Plan ve durum', docs: 'Bütün belgeler', glossary: 'Sözlük' }, nfind: 'Notlarda ara', nnone: 'Burada not yok', loading: 'Notlar yükleniyor…', ev: (e) => `${e.tested} test edildi, ${e.seen} görüldü, ${e.read} okundu`, sup: 'yerine yenisi geçti', guard: 'testi var', noguard: 'testi yok', open: (a, b) => `${a} açık, ${b} bitti`, terms: (n) => `${n} terim`, pal: 'Proje, belge ya da sayfa ara', page: 'Sayfa', proj: 'Proje', err: 'Sunucuya ulaşılamıyor', reading: 'Kayıtlar okunuyor…', assume: (n) => `${n} doğrulanacak varsayım`,
  },
  en: {
    sum: 'Summary', use: 'Detail', notes: 'Notes', all: 'All projects', find: 'Find a project', loose: { agy: 'Antigravity chats without a folder', cc: 'Claude sessions without a folder' }, less: 'Collapse', only: (n) => `${n} rarely used projects`,
    dark: 'Dark', light: 'Light', mini: 'Mini strip', old: 'Old dashboard', menu: 'Projects', jump: 'Search', share: 'Save card', d1: 'Today', days: (n) => `${n} days`, whole: 'All time', every: 'All',
    cost: 'Cost', tokens: 'Tokens', calls: 'Calls', cache: 'Cache share', up: (x) => `up ${x}`, down: (x) => `down ${x}`, vs: 'Compared with the period of the same length before it', same: 'no change', was: (x) => `was ${x}`, wasDay: (x) => `${x} yesterday`, unp: (n) => `${n} ${n === "1" ? "call" : "calls"} unpriced`,
    about: (n, d) => `${n} calls since ${d}. Costs are API list prices; on a subscription you pay your plan.`, by: { f: 'Model', g: 'Project', ag: 'Agent' }, chart: { cost: 'Cost by day', tokens: 'Tokens by day', calls: 'Calls by day' }, chartH: { cost: 'Cost by hour', tokens: 'Tokens by hour', calls: 'Calls by hour' }, other: 'Other', only1: (d) => `Only ${d}`, clear: 'Clear day', none: 'Nothing recorded for this selection',
    shape: { flow: 'Flow', comb: '3D comb' }, combTitle: { cost: 'Cost by project', tokens: 'Tokens by project', calls: 'Calls by project' }, reset: 'Clear selection', note: 'notes', noteOf: (p) => `Open the notes of ${p}`, ncols: ['Project', 'Docs', 'Journals', 'Decisions', 'Bugs', 'Tasks done', 'Assumptions', 'Status'], facts: { today: 'Today', week: 'Last 7 days', top: 'Busiest day', run: 'In a row', runV: (a, b) => `${a} ${a === 1 ? 'day' : 'days'}, best ${b}` }, part: (x) => `${x} of the total`, weeks: 'Last 12 weeks', active: (n) => `You worked on ${n} of 84 days`, hours: 'Hours of the day', tab: { g: 'Projects', f: 'Models', ag: 'Agents', who: 'Main / subagents', d: 'Days', n: 'Notes' }, filter: 'Search the table', csv: 'CSV', cols: { k: 'Name', c: 'Calls', in: 'Input', out: 'Output', cr: 'Cache read', cw: 'Cache write', usd: 'Cost', p: 'Share' }, who: {}, prices: (d) => `Prices last checked ${d}.`, unpL: (l) => `No known price, not in the total: ${l}.`,
    repos: 'Notes in your projects', rc: (r) => [`${r.docs} docs`, r.j ? `${r.j} journals` : '', r.dec ? `${r.dec} decisions` : '', r.bugs ? `${r.bugs} bug notes` : '', r.com ? `last ${r.com} commits read` : ''], tasks: (a, b) => `${a}/${b} tasks done`,
    ntab: { journals: 'Journal', decisions: 'Decisions', bugs: 'Bugs', plan: 'Plan and status', docs: 'All documents', glossary: 'Glossary' }, nfind: 'Search notes', nnone: 'No notes here', loading: 'Loading notes…', ev: (e) => `${e.tested} tested, ${e.seen} seen, ${e.read} read`, sup: 'superseded', guard: 'has a test', noguard: 'no test', open: (a, b) => `${a} open, ${b} done`, terms: (n) => `${n} terms`, pal: 'Find a project, document or page', page: 'Page', proj: 'Project', err: 'Server unreachable', reading: 'Reading logs…', assume: (n) => `${n} assumptions to verify`,
  },
};
const $ = (id) => document.getElementById(id);
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k) => k != null && k !== false));
  return e;
};
const button = (cls, fn, ...kids) => {
  const b = el('button', cls, ...kids);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
const mem = JSON.parse(localStorage.getItem('range') || '{}');
const own = JSON.parse(localStorage.getItem('detail3') || '{}');
const S = {
  lang: mem.lang || (navigator.language.startsWith('tr') ? 'tr' : 'en'), period: own.period ?? 30, measure: own.measure || 'cost', split: own.split || 'g', shape: own.shape || 'flow', theme: own.theme || 'honey',
  agent: '', project: '', day: '', hidden: new Set(), tab: 'g', sort: ['usd', -1], q: '', pq: '', open: new Set(), view: new URLSearchParams(location.search).get('view') === 'notes' ? 'notes' : 'use', ntab: 'journals', nq: '', note: '',
};
const save = () => {
  localStorage.setItem('range', JSON.stringify({ ...mem, lang: S.lang }));
  localStorage.setItem('detail3', JSON.stringify({ period: S.period, measure: S.measure, split: S.split, shape: S.shape, theme: S.theme }));
};
let t = T[S.lang];
let D = null;
let G = [];
let R = [];
let full = false;
const loc = () => (S.lang === 'tr' ? 'tr-TR' : 'en-US');
const money = (n) => '$' + n.toLocaleString(loc(), n >= 100 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = (n) => Math.round(n).toLocaleString(loc());
const short = (n) => new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (n) => new Intl.NumberFormat(loc(), { style: 'percent', maximumFractionDigits: n < 0.1 || n > 0.9 ? 1 : 0 }).format(n);
const dparse = (d) => new Date(d + 'T12:00:00');
const dkey = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
const day = (d) => dparse(d).toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
const back = (d, n) => {
  const x = dparse(d);
  x.setDate(x.getDate() - n);
  return dkey(x);
};
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const tok = (r) => r.in + r.out + r.cr + r.cw;
const val = { cost: (r) => r.usd, tokens: tok, calls: (r) => r.c };
const show = { cost: money, tokens: short, calls: int };
const low = (s) => s.toLocaleLowerCase(loc());

// chats opened without a project folder are one entry, not a hundred
const looseOf = (p) => (/^antigravity-[0-9a-f]{6,}$/.test(p) ? '~agy' : /^AppData-Local-Claude/.test(p) ? '~cc' : p);
const gname = (g) => (g === '~agy' ? t.loose.agy : g === '~cc' ? t.loose.cc : g);
const pname = (p) => (/^AppData-Local-Claude/.test(p) ? `Claude ${p.slice(-6)}` : p);
const inProject = (r) => !S.project || r.p === S.project || r.g === S.project;
const match = (r) => (!S.agent || r.ag === S.agent) && inProject(r);
// this order passes the colour-blind check on white and on the dark ground
const PAL = ['#cf9000', '#12a37c', '#f2562a', '#0f9fbd', '#84a51a', '#ec4688', '#3f8cff', '#c46a2b'];
const AG = { 'Claude Code': '#ff5a2b', Antigravity: '#3f8cff', Codex: '#14b389', opencode: '#e39a00', Ollama: '#8d9298' };
let rank = new Map();
const paint = (k, by) => (k === '~other' ? '#8d9298' : by === 'f' ? color(k) : by === 'ag' ? AG[k] || '#8d9298' : PAL[rank.get(k)] || '#8d9298');
const named = (k, by) => (k === '~other' ? t.other : by === 'g' ? gname(k) : by === 'who' ? t.who[k] || k : by === 'd' ? day(k) : k);
const group = (rows, k) => {
  const m = new Map();
  for (const r of rows) {
    let a = m.get(r[k]);
    if (!a) m.set(r[k], (a = { k: r[k], in: 0, out: 0, cr: 0, cw: 0, c: 0, usd: 0, np: 0 }));
    for (const f of ['in', 'out', 'cr', 'cw', 'c', 'usd']) a[f] += r[f];
    a.np += r.np || 0;
  }
  return [...m.values()];
};
const first = () => D.rows.reduce((m, r) => (match(r) && r.d < m ? r.d : m), D.today);
function span() {
  const n = S.period || Math.max(7, Math.round((dparse(D.today) - dparse(first())) / 864e5) + 1);
  return { n, from: back(D.today, n - 1), before: back(D.today, 2 * n - 1), list: Array.from({ length: n }, (_, i) => back(D.today, n - 1 - i)) };
}
/** the rows every number on the page is made of */
const scope = () => {
  const from = span().from;
  return D.rows.filter((r) => match(r) && (S.day ? r.d === S.day : r.d >= from));
};

function seg(id, items, cur, set) {
  $(id).replaceChildren(...items.map(([v, label]) => {
    const b = button('', () => {
      set(v);
      save();
      render();
    }, label);
    b.setAttribute('aria-pressed', String(v === cur));
    return b;
  }));
}
const tip = $('tip');
function hint(node, make) {
  const on = () => {
    tip.replaceChildren(...make().filter(Boolean));
    tip.hidden = false;
    const r = node.getBoundingClientRect();
    const right = r.right + tip.offsetWidth + 14 < innerWidth;
    tip.style.left = Math.max(8, right ? r.right + 8 : r.left - tip.offsetWidth - 8) + 'px';
    tip.style.top = Math.max(8, Math.min(innerHeight - tip.offsetHeight - 8, r.top + Math.min(40, r.height / 3))) + 'px';
  };
  node.onpointerenter = node.onfocus = on;
  node.onpointerleave = node.onblur = () => (tip.hidden = true);
}
const line = (k, v, bg) => {
  const i = el('i');
  i.style.background = bg;
  return el('div', '', i, el('span', '', k), el('span', 'num', v));
};

const swatch = (c) => {
  const i = el('i', 'hx');
  i.style.background = c;
  return i;
};
// ------------------------------------------------------------ rail
function rail() {
  const cur = (id) => {
    if (S.view === id) return { 'aria-current': 'page' };
  };
  const home = el('a', '', t.sum);
  home.href = '/';
  const tabs = ['use', 'notes'].map((v) => {
    const b = button('', () => go(v), t[v]);
    if (cur(v)) b.setAttribute('aria-current', 'page');
    return b;
  });
  $('views').replaceChildren(home, ...tabs);
  $('pq').placeholder = t.find;
  $('pq').setAttribute('aria-label', t.find);
  $('theme').textContent = S.theme === 'dark' ? t.light : t.dark;
  $('lang').textContent = S.lang === 'tr' ? 'English' : 'Türkçe';
  $('mini').textContent = t.mini;
  $('old').textContent = t.old;
  const rows = D.rows.filter((r) => !S.agent || r.ag === S.agent);
  const item = (key, name, v, kid) => {
    const b = button('proj' + (kid ? ' kid' : ''), () => {
      S.project = S.project === key ? '' : key;
      S.note = '';
      document.body.classList.remove('menu');
      render();
    }, kid || !key ? null : swatch(paint(key, 'g')), el('span', '', name), el('b', '', v ? money(v) : ''));
    b.title = name;
    b.setAttribute('aria-pressed', String(S.project === key));
    if (!noted.has(key)) return b;
    const n = button('tonotes', () => openNotes(key), t.note);
    n.setAttribute('aria-label', t.noteOf(name));
    return el('div', 'both', b, n);
  };
  const noted = new Set(R.map(repoKey));
  const q = low(S.pq);
  const out = [];
  if (!q) out.push(item('', t.all, sum(rows, (r) => r.usd)));
  const groups = group(rows, 'g');
  // projects that only have notes still belong in the list
  for (const r of R) if (!groups.some((g) => g.k === repoKey(r))) groups.push({ k: repoKey(r), usd: 0 });
  groups.sort((a, b) => b.usd - a.usd);
  for (const g of groups) {
    const kids = g.k[0] === '~' ? group(rows.filter((r) => r.g === g.k), 'p').sort((a, b) => b.usd - a.usd) : [];
    const hits = kids.filter((k) => q && low(pname(k.k)).includes(q));
    if (q && !low(gname(g.k)).includes(q) && !hits.length) continue;
    out.push(item(g.k, gname(g.k) + (kids.length ? ` (${kids.length})` : ''), g.usd));
    if (hits.length) out.push(...hits.map((k) => item(k.k, pname(k.k), k.usd, true)));
    else if (kids.length && (S.project === g.k || kids.some((k) => k.k === S.project))) {
      const all = S.open.has(g.k);
      out.push(...kids.slice(0, all ? 999 : 6).map((k) => item(k.k, pname(k.k), k.usd, true)));
      if (kids.length > 6) out.push(button('more kid', () => {
        all ? S.open.delete(g.k) : S.open.add(g.k);
        rail();
      }, all ? t.less : `+${kids.length - 6}`));
    }
  }
  const at = $('projects').scrollTop;
  $('projects').replaceChildren(...out);
  $('projects').scrollTop = at;
}

// ------------------------------------------------------------ usage
function kpis(rows) {
  const sp = span();
  const prev = D.rows.filter((r) => match(r) && r.d >= sp.before && r.d < sp.from);
  const change = (a, b) => {
    if (S.day || !S.period || !b) return null;
    const d = (a - b) / b;
    const word = Math.abs(d) < 0.005 ? t.same : (d > 0 ? t.up : t.down)(pct(Math.abs(d)));
    return word;
  };
  const np = sum(rows, (r) => r.np || 0);
  const spark = (f) => {
    const one = S.period === 1;
    const by = new Map();
    for (const r of one ? D.hourlyToday.filter(match) : D.rows.filter((x) => match(x) && x.d >= sp.from)) {
      const k = one ? r.h : r.d;
      by.has(k) ? by.get(k).push(r) : by.set(k, [r]);
    }
    const v = (one ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')) : sp.list).map((k) => f(by.get(k) || []));
    const m = Math.max(1e-9, ...v);
    const g = svg('svg', { viewBox: '0 0 100 30', preserveAspectRatio: 'none', class: 'spark', 'aria-hidden': 'true' });
    g.append(svg('path', { d: curve(v.map((y, i) => [(i / (v.length - 1)) * 100, 28 - (y / m) * 26])), 'vector-effect': 'non-scaling-stroke' }));
    return g;
  };
  const share = (x) => {
    const all = sum(x, tok);
    return all ? sum(x, (r) => r.cr) / all : 0;
  };
  $('kpis').replaceChildren(...['cost', 'tokens', 'calls'].map((k) => {
    const now = sum(rows, val[k]);
    const b = button('kpi', () => {
      S.measure = k;
      save();
      render();
    }, el('span', '', t[k]), el('b', 'num', show[k](now)), spark((x) => sum(x, val[k])), el('small', '', [change(now, sum(prev, val[k])), k === 'cost' && np ? t.unp(int(np)) : ''].filter(Boolean).join(', ')));
    b.lastChild.title = t.vs;
    b.setAttribute('aria-pressed', String(S.measure === k));
    return b;
  }), el('div', 'kpi', el('span', '', t.cache), el('b', 'num', rows.length ? pct(share(rows)) : '–'), spark(share), el('small', '', !S.day && S.period && prev.length && rows.length ? (S.period === 1 ? t.wasDay : t.was)(pct(share(prev))) : '')));
}

const svg = (tag, attrs, text) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
};
/** a line through every point that never overshoots them */
function curve(p, move = 'M') {
  const n = p.length;
  let d = `${move}${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
  if (n < 2) return d;
  const k = [];
  for (let i = 0; i < n - 1; i++) k.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0] || 1e-9));
  const m = p.map((_, i) => (i === 0 || i === n - 1 ? 0 : k[i - 1] * k[i] <= 0 ? 0 : (2 * k[i - 1] * k[i]) / (k[i - 1] + k[i])));
  for (let i = 0; i < n - 1; i++) {
    const dx = (p[i + 1][0] - p[i][0]) / 3;
    d += `C${(p[i][0] + dx).toFixed(1)},${(p[i][1] + m[i] * dx).toFixed(1)} ${(p[i + 1][0] - dx).toFixed(1)},${(p[i + 1][1] - m[i + 1] * dx).toFixed(1)} ${p[i + 1][0].toFixed(1)},${p[i + 1][1].toFixed(1)}`;
  }
  return d;
}

// ------------------------------------------------------------ the same projects as a 3D comb
let comb = null;
let cellInfo = new Map();
const tags = new Map();
async function stage() {
  const on = S.shape === 'comb';
  $('stage').hidden = !on;
  $('chart').hidden = $('legend').hidden = $('split').hidden = on;
  seg('shape', ['flow', 'comb'].map((k) => [k, t.shape[k]]), S.shape, (v) => (S.shape = v));
  if (!on) return;
  $('chart-title').textContent = t.combTitle[S.measure];
  const f = val[S.measure];
  const fmt = show[S.measure];
  const mine = D.rows.filter((r) => !S.agent || r.ag === S.agent);
  // every project is counted over the same days, also when one of them is selected
  const from = S.period ? span().from : '';
  const now = new Map(group(mine.filter((r) => (S.day ? r.d === S.day : r.d >= from)), 'g').map((x) => [x.k, f(x)]));
  const all = sum([...now.values()], (v) => v) || 1;
  const top = Math.max(1e-9, ...now.values());
  cellInfo = new Map();
  const list = [];
  for (const g of group(mine, 'g').filter((x) => now.get(x.k) > 0 || S.project === x.k).sort((a, b) => rank.get(a.k) - rank.get(b.k))) {
    const v = now.get(g.k) || 0;
    const dim = S.project && S.project !== g.k && looseOf(S.project) !== g.k;
    list.push({ id: 'g' + g.k, value: v / top, color: paint(g.k, 'g'), sel: S.project === g.k, dim });
    cellInfo.set('g' + g.k, { name: gname(g.k), v: fmt(v), on: v > 0, dim, tip: [gname(g.k), el('b', 'num', fmt(v)), t.part(pct(v / all))], pick: () => (S.project = S.project === g.k ? '' : g.k) });
  }
  // three.js is only loaded by people who open the comb
  comb ??= import('/ui/comb.js').then((m) => makeComb(m.createComb));
  (await comb)?.set(list, { dark: S.theme === 'dark', bg: getComputedStyle(document.documentElement).getPropertyValue('--sheet').trim() });
}
function makeComb(createComb) {
  const canvas = $('comb');
  try {
    return createComb(canvas, {
      still: matchMedia('(prefers-reduced-motion: reduce)').matches,
      onPick(id) {
        const c = cellInfo.get(id);
        if (!c) return;
        c.pick();
        render();
      },
      onHover(id, e) {
        const c = cellInfo.get(id);
        tip.hidden = !c;
        if (!c) return;
        tip.replaceChildren(...c.tip);
        tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 18) + 'px';
        tip.style.top = Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 14) + 'px';
      },
      onFrame(spots) {
        const seen = new Set();
        const put = [];
        spots.sort((a, b) => a.far - b.far);
        for (const s of spots) {
          const c = cellInfo.get(s.id);
          if (!c || s.r < 15 || put.some((o) => Math.abs(o.x - s.x) < s.r * 1.45 && Math.abs(o.y - s.y) < s.r * 0.9)) continue;
          put.push(s);
          seen.add(s.id);
          let b = tags.get(s.id);
          if (!b) {
            tags.set(s.id, (b = el('div', '', el('span'), el('b', 'num'))));
            $('labels').append(b);
          }
          const text = s.r > 20 ? c.name : '';
          if (b.children[0].textContent !== text) b.children[0].textContent = text;
          if (b.children[1].textContent !== c.v) b.children[1].textContent = c.v;
          b.className = !c.on ? 'off' : c.dim ? 'dim' : '';
          b.style.width = s.r * 1.8 + 'px';
          b.style.fontSize = Math.max(11.5, Math.min(17, s.r * 0.27)) + 'px';
          b.style.transform = `translate(${s.x}px,${s.y}px) translate(-50%,-50%)`;
          b.style.zIndex = Math.round(s.r * 10);
        }
        for (const [k, b] of tags) if (!seen.has(k)) {
          b.remove();
          tags.delete(k);
        }
      },
    });
  } catch (e) {
    console.warn('no WebGL', e);
    S.shape = 'flow';
    queueMicrotask(render);
    return null;
  }
}

function chart() {
  if (S.shape === 'comb') return;
  const one = S.period === 1;
  const f = val[S.measure];
  const fmt = show[S.measure];
  const sp = span();
  const src = one ? D.hourlyToday.filter(match) : D.rows.filter((r) => match(r) && r.d >= sp.from);
  const slot = one ? 'h' : 'd';
  const slots = one ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')) : sp.list;
  $('chart-title').textContent = S.day && !one ? t.only1(day(S.day)) : (one ? t.chartH : t.chart)[S.measure];
  seg('split', ['g', 'f', 'ag'].map((k) => [k, t.by[k]]), S.split, (v) => {
    S.split = v;
    S.hidden.clear();
  });
  const by = S.split;
  const totals = group(src, by).filter((x) => f(x) > 0).sort((a, b) => f(b) - f(a));
  const keep = new Set(totals.slice(0, 8).map((x) => x.k));
  const key = (r) => (keep.has(r[by]) ? r[by] : '~other');
  const series = [...keep];
  if (totals.length > 8) series.push('~other');
  if (by === 'f') series.sort((a, b) => (a === '~other') - (b === '~other') || order(a) - order(b));
  const at = slots.map(() => new Map());
  const index = new Map(slots.map((s, i) => [s, i]));
  for (const r of src) {
    const m = at[index.get(r[slot])];
    if (m && !S.hidden.has(key(r))) m.set(key(r), (m.get(key(r)) || 0) + f(r));
  }
  const all = at.map((m) => sum([...m.values()], (v) => v));
  const max = Math.max(...all, 0);
  const value = (k) => (k === '~other' ? sum(totals.slice(8), f) : f(totals.find((q) => q.k === k)));
  $('legend').replaceChildren(...[...series].sort((a, b) => (a === '~other') - (b === '~other') || value(b) - value(a)).map((k) => {
    const i = el('i');
    i.style.background = paint(k, by);
    const b = button('', () => {
      S.hidden.has(k) ? S.hidden.delete(k) : S.hidden.add(k);
      chart();
    }, i, el('span', '', named(k, by)));
    b.title = fmt(value(k));
    b.setAttribute('aria-pressed', String(!S.hidden.has(k)));
    return b;
  }), S.day && !one ? button('', () => {
    S.day = '';
    render();
  }, el('b', '', t.clear)) : '');
  if (!max) $('chart').replaceChildren(el('p', '', t.none));
  else {
    const W = $('chart').clientWidth;
    const base = $('chart').clientHeight - 28;
    const head = 34;
    const n = slots.length;
    const x = (i) => ((i + 0.5) / n) * W;
    const y = (v) => base - (v / max) * (base - head);
    const g = svg('svg', { viewBox: `0 0 ${W} ${base + 28}`, 'aria-hidden': 'true' });
    const defs = svg('defs', {});
    g.append(defs);
    let under = slots.map(() => 0);
    series.filter((k) => !S.hidden.has(k)).forEach((k, i) => {
      const over = under.map((v, j) => v + (at[j].get(k) || 0));
      const c = paint(k, by);
      const lg = svg('linearGradient', { id: 'g' + i, x1: 0, x2: 0, y1: 0, y2: 1 });
      lg.append(svg('stop', { offset: 0, 'stop-color': c }), svg('stop', { offset: 1, 'stop-color': c, 'stop-opacity': 0.8 }));
      defs.append(lg);
      const line = curve(over.map((v, j) => [x(j), y(v)]));
      const floor = curve(under.map((v, j) => [x(j), y(v)]).reverse(), 'L');
      g.append(svg('path', { d: line + floor + 'Z', fill: `url(#g${i})`, stroke: 'var(--sheet)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
      under = over;
    });
    g.append(svg('line', { x1: 0, x2: W, y1: base, y2: base, stroke: 'var(--line)' }));
    // the highest days say their number, spaced so they never touch
    const said = [];
    [...all.keys()].filter((i) => all[i] > max * 0.3 && all[i] >= (all[i - 1] || 0) && all[i] >= (all[i + 1] || 0)).sort((a, b) => all[b] - all[a]).forEach((i) => {
      if (said.length > 5 || said.some((j) => Math.abs(x(j) - x(i)) < 74)) return;
      said.push(i);
      g.append(svg('text', { x: Math.max(26, Math.min(W - 26, x(i))), y: y(all[i]) - 11, 'text-anchor': 'middle', class: 'peak' }, fmt(all[i])));
    });
    const every = Math.ceil(n / Math.max(3, Math.floor(W / 90)));
    slots.forEach((s, i) => {
      if ((n - 1 - i) % every) return;
      const tx = x(i);
      g.append(svg('text', { x: tx, y: base + 21, 'text-anchor': tx > W - 24 ? 'end' : tx < 24 ? 'start' : 'middle' }, one ? s : s === D.today ? low(t.d1) : day(s)));
    });
    const hit = el('div', 'hit', ...slots.map((s, i) => {
      const b = button('', () => {
        if (one) return;
        S.day = S.day === s ? '' : s;
        render();
      });
      const label = one ? `${s}:00` : day(s);
      b.setAttribute('aria-label', `${label}: ${fmt(all[i])}`);
      b.setAttribute('aria-pressed', String(!one && S.day === s));
      hint(b, () => [label, el('b', 'num', fmt(all[i])), ...[...at[i]].sort((p, q) => q[1] - p[1]).slice(0, 7).map(([k, v]) => line(named(k, by), fmt(v), paint(k, by)))]);
      return b;
    }));
    $('chart').replaceChildren(g, hit);
  }
}

function rhythm() {
  const f = val[S.measure];
  const fmt = show[S.measure];
  const per = new Map(group(D.rows.filter(match), 'd').map((x) => [x.k, f(x)]));
  // columns are weeks starting on Monday, the last one is this week
  const dow = (dparse(D.today).getDay() + 6) % 7;
  const start = back(D.today, dow + 77);
  const cells = Array.from({ length: 84 }, (_, i) => back(start, -i));
  const max = Math.max(1e-9, ...cells.map((d) => per.get(d) || 0));
  const box = el('div', 'weeks');
  for (let r = 0; r < 7; r++) {
    const odd = r % 2 ? 'odd' : '';
    box.append(el('span', '', r % 2 ? '' : dparse(cells[r]).toLocaleDateString(loc(), { weekday: 'short' })));
    for (let w = 0; w < 12; w++) {
      const d = cells[w * 7 + r];
      if (d > D.today) {
        box.append(el('span'));
        continue;
      }
      const v = per.get(d) || 0;
      const b = button('', () => {
        S.day = S.day === d ? '' : d;
        if (S.period === 1 || (S.period && S.day && S.day < span().from)) S.period = 90;
        render();
      });
      if (v) b.style.background = `color-mix(in oklab, var(--hi) ${Math.round(4 + 92 * (v / max))}%, var(--lo))`;
      b.setAttribute('aria-label', `${day(d)}: ${fmt(v)}`);
      b.setAttribute('aria-pressed', String(S.day === d));
      hint(b, () => [day(d), el('b', 'num', fmt(v))]);
      b.className = odd;
      box.append(b);
    }
  }
  $('weeks-title').textContent = t.weeks;
  $('weeks').replaceChildren(box, el('p', 'foot', t.active(cells.filter((d) => per.has(d)).length)));
  facts(per, cells.filter((d) => d <= D.today), fmt);
  $('hours-title').textContent = t.hours;
  const h = Array(24).fill(0);
  const from = span().from;
  const gi = { cost: 5, tokens: 4, calls: 6 }[S.measure];
  for (const g of G) if ((S.day ? g[0] === S.day : g[0] >= from) && match({ ag: g[2], p: g[3], g: looseOf(g[3]) })) h[g[1]] += g[gi];
  const hm = Math.max(1e-9, ...h);
  $('hours').replaceChildren(el('div', 'hours', ...h.map((v, i) => {
    const bar = el('i');
    bar.style.height = (v / hm) * 100 + '%';
    const x = el('div', '', bar);
    hint(x, () => [`${String(i).padStart(2, '0')}:00 – ${String(i + 1).padStart(2, '0')}:00`, el('b', 'num', fmt(v))]);
    return x;
  })), el('div', 'axis', ...['00', '06', '12', '18', '24'].map((x) => el('span', '', x))));
}

/** the models that cost the most; a click opens them in the chart and the table */
function models(rows) {
  const f = val[S.measure];
  const list = group(rows, 'f').filter((m) => f(m) > 0).sort((a, b) => f(b) - f(a));
  const top = list[0] ? f(list[0]) : 1;
  $('models-title').textContent = t.tab.f;
  $('models').replaceChildren(...list.slice(0, 5).map((m) => {
    const bar = el('i');
    bar.style.width = Math.max(1, (f(m) / top) * 100) + '%';
    return button('model', () => {
      S.shape = 'flow';
      S.split = S.tab = 'f';
      S.sort = ['usd', -1];
      S.hidden.clear();
      save();
      render();
    }, el('span', '', m.k), el('b', 'num', show[S.measure](f(m))), bar);
  }));
}
function facts(per, days, fmt) {
  let run = 0;
  let best = 0;
  for (const d of days) best = Math.max(best, (run = per.get(d) > 0 ? run + 1 : 0));
  // a day that has only just begun does not break the row
  let now = 0;
  for (let i = days.length - (per.get(D.today) > 0 ? 1 : 2); i >= 0 && per.get(days[i]) > 0; i--) now++;
  const top = days.reduce((a, d) => ((per.get(d) || 0) > (per.get(a) || 0) ? d : a), D.today);
  const week = sum(days.slice(-7), (d) => per.get(d) || 0);
  const fact = (k, v, fn) => {
    const kids = [el('span', '', t.facts[k]), el('b', 'num', v)];
    return fn ? button('fact', () => {
      fn();
      save();
      render();
    }, ...kids) : el('div', 'fact', ...kids);
  };
  const period = (n) => () => {
    S.period = n;
    S.day = '';
  };
  $('facts').replaceChildren(fact('today', fmt(per.get(D.today) || 0), period(1)), fact('week', fmt(week), period(7)), fact('top', `${day(top)}, ${fmt(per.get(top) || 0)}`, () => {
    S.day = top;
    if (S.period && top < span().from) S.period = 90;
  }), fact('run', t.facts.runV(now, best)));
}

function rowsOfTab() {
  const from = span().from;
  const who = S.tab === 'who';
  const src = who ? D.whoRows.filter((r) => match(r) && (S.day ? r.d === S.day : r.d >= from)) : scope();
  const k = { g: S.project && S.project[0] === '~' ? 'p' : 'g', f: 'f', ag: 'ag', who: 'who', d: 'd' }[S.tab];
  const list = group(src, k);
  const all = sum(list, (x) => x.usd) || 1;
  list.forEach((x) => {
    x.name = k === 'p' ? pname(x.k) : named(x.k, k);
    x.p = x.usd / all;
  });
  const [s, dir] = S.sort;
  return list.sort((a, b) => (s === 'k' ? (S.tab === 'd' ? (a.k < b.k ? -1 : 1) : a.name.localeCompare(b.name, loc())) : a[s] - b[s] || a.c - b.c) * dir);
}
function table() {
  seg('tab', ['g', 'f', 'ag', 'who', 'd', ...(R.length ? ['n'] : [])].map((k) => [k, t.tab[k]]), S.tab, (v) => {
    S.tab = v;
    S.sort = v === 'd' ? ['k', -1] : ['usd', -1];
  });
  $('q').placeholder = t.filter;
  $('q').setAttribute('aria-label', t.filter);
  $('csv').textContent = t.csv;
  $('csv').hidden = $('q').hidden = S.tab === 'n';
  if (S.tab === 'n') return notesTable();
  const list = rowsOfTab().filter((x) => !S.q || low(x.name).includes(low(S.q)));
  const cols = ['k', 'c', 'in', 'out', 'cr', 'cw', 'usd', 'p'];
  const head = el('tr', '', ...cols.map((c) => {
    const on = S.sort[0] === c;
    const th = el('th', '', button('', () => {
      S.sort = [c, on ? -S.sort[1] : c === 'k' ? 1 : -1];
      table();
    }, t.cols[c] + (on ? (S.sort[1] > 0 ? ' ↑' : ' ↓') : '')));
    th.setAttribute('aria-sort', on ? (S.sort[1] > 0 ? 'ascending' : 'descending') : 'none');
    return th;
  }));
  const top = Math.max(1e-9, ...list.map((x) => x.usd));
  const pick = { g: (k) => (S.project = S.project === k ? '' : k), ag: (k) => (S.agent = S.agent === k ? '' : k), d: (k) => (S.day = S.day === k ? '' : k) }[S.tab];
  const body = list.map((x) => {
    const bar = el('i', 'share');
    bar.style.cssText = `width:${(x.usd / top) * 100}%;background:${S.tab === 'f' ? color(x.k) : S.tab === 'ag' ? AG[x.k] || '#8d9298' : S.tab === 'g' ? paint(looseOf(x.k), 'g') : 'var(--hot)'}`;
    const run = () => {
      pick(x.k);
      render();
    };
    const tr = el('tr', pick ? 'go' : '', el('td', '', pick ? button('', (e) => {
      e.stopPropagation();
      run();
    }, x.name) : x.name, bar), ...[int(x.c), short(x.in), short(x.out), short(x.cr), short(x.cw), x.np && x.np === x.c ? '–' : money(x.usd), pct(x.p)].map((v, i) => {
      const td = el('td', '', v);
      td.dataset.l = t.cols[cols[i + 1]];
      return td;
    }));
    if (pick) tr.onclick = run;
    return tr;
  });
  $('table').replaceChildren(list.length ? el('table', '', el('thead', '', head), el('tbody', '', ...body)) : el('p', '', t.none));
  const np = Object.keys(D.unpricedCalls || {});
  $('foot').textContent = [np.length ? t.unpL(np.map(pretty).join(', ')) : '', t.prices(day(D.pricesChecked))].join(' ');
}
$('csv').onclick = () => {
  const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
  const list = rowsOfTab().filter((x) => !S.q || low(x.name).includes(low(S.q)));
  const text = [['name', 'calls', 'input', 'output', 'cache_read', 'cache_write', 'usd', 'share'].join(','), ...list.map((x) => [S.tab === 'd' ? x.k : x.name, x.c, x.in, x.out, x.cr, x.cw, x.usd.toFixed(4), x.p.toFixed(4)].map(q).join(','))].join('\n');
  download(new Blob(['\ufeff' + text], { type: 'text/csv' }), `usage-${S.tab}-${D.today}.csv`);
};
function download(blob, name) {
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ------------------------------------------------------------ project notes
function repoKey(r) {
  const has = (k) => D.rows.find((x) => x.p.toLowerCase() === k.toLowerCase())?.p;
  return (r.usageKey && has(r.usageKey)) || has(r.name) || r.name;
}
const reposHere = () => (S.project ? R.filter((r) => repoKey(r) === S.project) : R);
const plain = (s) => String(s || '').replace(/\*\*|~~|`/g, '').replace(/^\s*[-*] /, '').replace(/^(\S+) — \1$/, '$1');
function openNotes(key, tab) {
  S.project = key;
  S.note = '';
  const r = R.find((x) => repoKey(x) === key);
  S.ntab = tab || (r?.journals.length ? 'journals' : 'docs');
  go('notes');
}
/** what each project has written down, in the same place as the other tables */
function notesTable() {
  const cols = t.ncols;
  const body = reposHere().map((r) => {
    const key = repoKey(r);
    const done = r.plan?.doneTotal || 0;
    const all = done + (r.plan?.openTotal || 0);
    const cell = (n, tab) => (n ? button('', (e) => {
      e.stopPropagation();
      openNotes(key, tab);
    }, int(n)) : '–');
    const tr = el('tr', 'go', ...[button('', () => openNotes(key), r.name), cell(r.docs.length, 'docs'), cell(r.journals.length, 'journals'), cell(r.decisions.length, 'decisions'), cell(r.bugs.length, 'bugs'), all ? `${done}/${all}` : '–', cell(r.status.assumptions?.length, 'plan'), plain(r.status.phase || '')].map((v, i) => {
      const td = el('td', i === 7 ? 'say' : '', v);
      td.dataset.l = cols[i];
      return td;
    }));
    tr.onclick = () => openNotes(key);
    return tr;
  });
  $('table').replaceChildren(body.length ? el('table', '', el('thead', '', el('tr', '', ...cols.map((c, i) => el('th', i === 7 ? 'say' : '', c)))), el('tbody', '', ...body)) : el('p', '', t.nnone));
  $('foot').textContent = '';
}
function noteItems(tab) {
  const out = [];
  for (const r of reposHere()) {
    const add = (x, title, meta) => out.push({ id: `${r.name}:${tab}:${x.id || x.file || title}`, raw: x.raw || '', title: plain(title), meta: [S.project ? '' : r.name, meta].filter(Boolean).join(', '), date: x.date || '' });
    if (tab === 'journals') r.journals.forEach((x) => add(x, x.title && x.title !== x.date ? `${day(x.date || D.today)}: ${x.title}` : day(x.date || D.today), t.ev(x.evidence)));
    if (tab === 'decisions') r.decisions.forEach((x) => add(x, x.title, x.superseded ? t.sup : x.date));
    if (tab === 'bugs') r.bugs.forEach((x) => add(x, x.title, x.guardedBy ? t.guard : t.noguard));
    if (tab === 'docs') r.docs.forEach((x) => add(x, x.title || x.file, x.file));
    if (tab === 'plan') {
      if (r.status.exists) add({ ...r.status, id: 'STATUS.md' }, 'STATUS.md', r.status.assumptions?.length ? t.assume(r.status.assumptions.length) : '');
      Object.entries(r.plan?.docs || {}).forEach(([k, x]) => x.exists && add({ ...x, id: k }, k, t.open(x.counts.open, x.counts.done)));
      (r.plan?.extra || []).forEach((x) => add(x, x.file, t.open(x.counts.open, x.counts.done)));
    }
    if (tab === 'glossary' && r.glossary?.exists) add({ ...r.glossary, id: 'GLOSSARY.md' }, `GLOSSARY.md`, t.terms(r.glossary.terms));
  }
  return tab === 'journals' ? out.sort((a, b) => (a.date < b.date ? 1 : -1)) : out;
}
function inline(s) {
  const out = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|~~([^~]+)~~|\[([^\]]+)\]\((https?:[^)\s]+)\)|\[([^\]]+)\]\([^)]*\)/g;
  let at = 0;
  for (const m of s.matchAll(re)) {
    out.push(s.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) out.push(el('code', '', m[1]));
    else if (m[2]) out.push(el('strong', '', ...inline(m[2])));
    else if (m[3]) out.push(el('del', '', m[3]));
    else if (m[5]) {
      const a = el('a', '', m[4]);
      Object.assign(a, { href: m[5], target: '_blank', rel: 'noreferrer noopener' });
      a.style.color = 'inherit';
      out.push(a);
    } else out.push(m[6]);
  }
  out.push(s.slice(at));
  return out.filter((x) => x !== '');
}
/** Markdown to DOM nodes; text never becomes markup */
function markdown(md) {
  const out = [];
  let list = null;
  let para = null;
  let rows = null;
  let code = null;
  for (const l of String(md).split(/\r?\n/)) {
    if (/^\s*```/.test(l)) {
      if (code) code = null;
      else {
        code = el('code');
        out.push(el('pre', '', code));
      }
      list = para = rows = null;
      continue;
    }
    if (code) {
      code.append(l + '\n');
      continue;
    }
    const s = l.trim();
    let m;
    if (!s) para = rows = list = null;
    else if (s[0] === '|') {
      para = list = null;
      if (/^\|[\s:|-]+$/.test(s)) continue;
      const cells = s.replace(/^\||\|$/g, '').split('|').map((c) => el(rows ? 'td' : 'th', '', ...inline(c.trim())));
      if (!rows) {
        rows = el('tbody');
        out.push(el('div', 'scroll', el('table', '', el('thead', '', el('tr', '', ...cells)), rows)));
      } else rows.append(el('tr', '', ...cells));
    } else if ((m = /^(#{1,6})\s+(.+)/.exec(s))) {
      para = rows = list = null;
      out.push(el('h' + Math.min(3, m[1].length), '', ...inline(m[2])));
    } else if ((m = /^(?:[-*+]|\d+[.)])\s+(.+)/.exec(s))) {
      para = rows = null;
      if (!list) out.push((list = el('ul')));
      const box = /^\[( |x)\]\s+(.*)/i.exec(m[1]);
      list.append(el('li', '', ...(box ? [box[1] === ' ' ? '☐ ' : '☑ ', ...inline(box[2])] : inline(m[1]))));
    } else if (list && /^\s/.test(l)) list.lastChild.append(' ', ...inline(s));
    else if (para) para.append(' ', ...inline(s.replace(/^>\s?/, '')));
    else {
      list = rows = null;
      out.push((para = el('p', '', ...inline(s.replace(/^>\s?/, '')))));
    }
  }
  return out;
}
async function notes() {
  $('nq').placeholder = t.nfind;
  $('nq').setAttribute('aria-label', t.nfind);
  seg('ntab', Object.keys(t.ntab).map((k) => [k, `${t.ntab[k]} ${noteItems(k).length || ''}`.trim()]), S.ntab, (v) => {
    S.ntab = v;
    S.note = '';
  });
  if (!full) {
    $('nlist').replaceChildren(el('p', '', t.loading));
    $('doc').replaceChildren();
    full = 'loading';
    R = (await get('/api/brain')).repos;
    full = true;
    return S.view === 'notes' && notes();
  }
  if (full === 'loading') return;
  const q = low(S.nq);
  const items = noteItems(S.ntab).filter((x) => !q || low(x.title + ' ' + x.meta + ' ' + x.raw).includes(q));
  const cur = items.find((x) => x.id === S.note) || items[0];
  const at = $('nlist').scrollTop;
  $('nlist').replaceChildren(...(items.length ? items.map((x) => {
    const b = button('note', () => {
      S.note = x.id;
      notes();
      $('doc').scrollTop = 0;
    }, el('b', '', x.title), el('span', '', x.meta));
    b.setAttribute('aria-pressed', String(x === cur));
    return b;
  }) : [el('p', '', t.nnone)]));
  $('nlist').scrollTop = at;
  if (notes.shown !== cur?.id + S.lang) $('doc').replaceChildren(...(cur ? markdown(cur.raw) : []));
  notes.shown = cur?.id + S.lang;
}

// ------------------------------------------------------------ search everything
let hits = [];
let at = 0;
function palette() {
  const q = low($('pal-q').value).split(/\s+/).filter(Boolean);
  const pool = [
    { n: t.use, k: t.page, go: () => go('use') }, { n: t.notes, k: t.page, go: () => go('notes') }, { n: t.sum, k: t.page, go: () => (location.href = '/') },
    ...group(D.rows, 'g').sort((a, b) => b.usd - a.usd).map((g) => ({ n: gname(g.k), k: `${t.proj}, ${money(g.usd)}`, go: () => { S.project = g.k; go('use'); } })),
    ...(q.length ? R.flatMap((r) => r.docs.map((d) => ({ n: plain(d.title || d.file), k: r.name, go: () => { S.project = repoKey(r); S.ntab = 'docs'; S.nq = $('nq').value = ''; S.note = `${r.name}:docs:${d.id}`; go('notes'); } }))) : []),
    ...(q.length ? group(D.rows.filter((r) => r.g[0] === '~'), 'p').map((p) => ({ n: pname(p.k), k: `${t.proj}, ${money(p.usd)}`, go: () => { S.project = p.k; go('use'); } })) : []),
  ];
  hits = pool.filter((x) => q.every((w) => low(x.n + ' ' + x.k).includes(w))).slice(0, 60);
  at = Math.min(at, Math.max(0, hits.length - 1));
  $('pal').replaceChildren(...hits.map((x, i) => button(i === at ? 'on' : '', () => {
    $('palette').close();
    x.go();
  }, el('span', '', x.n), el('small', '', x.k))));
  $('pal').children[at]?.scrollIntoView({ block: 'nearest' });
}
function openPalette() {
  $('pal-q').value = '';
  $('pal-q').placeholder = t.pal;
  $('pal-q').setAttribute('aria-label', t.pal);
  at = 0;
  palette();
  if (!$('palette').open) $('palette').showModal();
}
$('pal-q').oninput = () => {
  at = 0;
  palette();
};
$('pal-q').onkeydown = (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length);
    palette();
  } else if (e.key === 'Enter') $('pal').children[at]?.click();
};
$('palette').onclick = (e) => e.target === $('palette') && $('palette').close();
$('jump').onclick = openPalette;
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette();
  } else if (e.key === 'Escape' && !$('palette').open) {
    if (document.body.classList.contains('menu')) document.body.classList.remove('menu');
    else if (D && S.view === 'use' && !e.target.value) reset();
  }
});

// ------------------------------------------------------------ picture to share
$('share').onclick = () => {
  const c = el('canvas');
  c.width = 1200;
  c.height = 630;
  const g = c.getContext('2d');
  const font = (w, s) => (g.font = `${w} ${s}px Archivo, sans-serif`);
  const f = val[S.measure];
  const rows = scope();
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1200, 630);
  g.fillStyle = '#0d0d0d';
  font(600, 28);
  const period = S.day ? day(S.day) : S.period === 1 ? t.d1 : S.period ? t.days(S.period) : t.whole;
  g.fillText([S.project ? gname(S.project) : t.all, period].join(', '), 56, 78, 700);
  font(850, 150);
  g.letterSpacing = '-7px';
  g.fillText(show[S.measure](sum(rows, f)), 48, 218, 700);
  g.letterSpacing = '0px';
  group(rows, 'f').sort((a, b) => f(b) - f(a)).filter((m) => f(m) > 0).slice(0, 5).forEach((m, i) => {
    const y = 72 + i * 38;
    g.fillStyle = color(m.k);
    g.beginPath();
    g.roundRect(770, y - 17, 20, 20, 5);
    g.fill();
    g.fillStyle = '#0d0d0d';
    font(500, 23);
    g.fillText(m.k, 804, y);
    font(700, 23);
    g.textAlign = 'right';
    g.fillText(show[S.measure](f(m)), 1144, y);
    g.textAlign = 'left';
  });
  const days = span().list.slice(-60);
  const table = days.map((d) => group(D.rows.filter((r) => match(r) && r.d === d), 'f').sort((a, b) => order(a.k) - order(b.k)));
  const max = Math.max(1e-9, ...table.map((x) => sum(x, f)));
  const w = 1088 / days.length;
  table.forEach((x, i) => {
    let y = 566;
    for (const m of x) {
      const h = (f(m) / max) * 270;
      if (h < 0.5) continue;
      g.fillStyle = color(m.k);
      g.fillRect(56 + i * w, y - h, Math.max(1, Math.min(w - 4, 90)), Math.max(1, h - 1.5));
      y -= h;
    }
  });
  g.fillStyle = '#595c61';
  font(500, 20);
  g.fillText(`${day(days[0])} – ${day(days.at(-1))}`, 56, 602);
  c.toBlob((b) => download(b, `usage-${D.today}.png`));
};

// ------------------------------------------------------------ page
function go(v) {
  S.view = v;
  history.replaceState(null, '', v === 'notes' ? '?view=notes' : location.pathname);
  document.body.classList.remove('menu');
  scrollTo(0, 0);
  render();
}
function render() {
  t = T[S.lang];
  tip.hidden = true;
  document.documentElement.lang = S.lang;
  document.documentElement.dataset.theme = S.theme;
  $('menu').textContent = t.menu;
  $('jump').replaceChildren(t.jump, el('kbd', '', 'Ctrl K'));
  $('share').textContent = t.share;
  rail();
  const use = S.view === 'use';
  $('use').hidden = !use;
  $('notes').hidden = use;
  $('share').hidden = !use;
  $('name').textContent = S.project ? pname(gname(S.project)) : t.all;
  document.body.classList.toggle('reading', !use);
  document.title = use ? `${t.use}, ${money(sum(D.rows.filter((r) => r.d === D.today), (r) => r.usd))}` : t.notes;
  if (!use) {
    $('about').textContent = t.notes;
    return void notes();
  }
  seg('period', [[1, t.d1], [7, t.days(7)], [30, t.days(30)], [90, t.days(90)], [0, t.whole]], S.period, (v) => {
    S.period = v;
    S.day = '';
  });
  const from = span().from;
  const f = val[S.measure];
  const ags = new Map(group(D.rows.filter((r) => inProject(r) && (S.day ? r.d === S.day : r.d >= from)), 'ag').map((a) => [a.k, f(a)]));
  seg('agent', [['', t.every], ...[...new Set(D.rows.map((r) => r.ag))].sort((a, b) => (ags.get(b) || 0) - (ags.get(a) || 0)).map((a) => [a, el('span', '', a, ags.get(a) ? el('b', 'num', show[S.measure](ags.get(a))) : null)])], S.agent, (v) => (S.agent = v));
  $('reset').hidden = !(S.project || S.agent || S.day);
  $('reset').textContent = t.reset;
  const mine = D.rows.filter(match);
  $('about').textContent = mine.length ? t.about(int(sum(mine, (r) => r.c)), day(first())) : t.none;
  const rows = scope();
  kpis(rows);
  stage();
  chart();
  rhythm();
  table();
  models(rows);
}
function reset() {
  S.project = S.agent = S.day = '';
  render();
}
$('reset').onclick = reset;
const get = async (u) => (await fetch(u)).json();
async function load(firstTime) {
  const [a, g] = await Promise.all([get('/api/data'), get('/api/grid')]);
  D = { ...a.payload, pricesChecked: a.summary.pricesLastVerified };
  for (const x of [...D.rows, ...D.hourlyToday, ...D.whoRows]) {
    x.g = looseOf(x.p);
    if (x.m) x.f = fam(x.m);
  }
  rank = new Map(group(D.rows, 'g').sort((x, y) => y.usd - x.usd).map((x, i) => [x.k, i]));
  G = g.rows;
  if (firstTime) R = (await get('/api/brain?lite=1')).repos;
  if (firstTime || S.view === 'use') render();
}
$('pq').oninput = () => {
  S.pq = $('pq').value;
  rail();
};
$('q').oninput = () => {
  S.q = $('q').value;
  table();
};
$('nq').oninput = () => {
  S.nq = $('nq').value;
  notes();
};
$('menu').onclick = (e) => {
  e.stopPropagation();
  document.body.classList.toggle('menu');
};
document.querySelector('main').addEventListener('click', () => document.body.classList.remove('menu'));
$('theme').onclick = () => {
  S.theme = S.theme === 'dark' ? 'honey' : 'dark';
  save();
  render();
};
$('lang').onclick = () => {
  S.lang = S.lang === 'tr' ? 'en' : 'tr';
  save();
  render();
};
let rs = 0;
addEventListener('resize', () => {
  clearTimeout(rs);
  rs = setTimeout(() => D && S.view === 'use' && chart(), 150);
});
document.documentElement.dataset.theme = S.theme;
async function start() {
  try {
    if (!(await get('/api/health')).ready) {
      $('about').textContent = t.reading;
      return void setTimeout(start, 800);
    }
    await load(true);
  } catch (e) {
    console.error(e);
    $('about').textContent = t.err;
    return void setTimeout(start, 3000);
  }
  let timer = 0;
  new EventSource('/events').addEventListener('delta', () => {
    // never redraw under the pointer while something is being read
    timer ||= setTimeout(function run() {
      timer = 0;
      if (tip.hidden && !$('palette').open) load(false).catch(() => {});
      else timer = setTimeout(run, 2000);
    }, 6000);
  });
}
start();
