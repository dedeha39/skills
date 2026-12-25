import { createSea } from '/ui/hive.js';

const T = {
  tr: {
    colony: 'Kovan', feed: 'Akış', members: 'Üyeler', classic: 'Klasik görünüm', live: 'canlı', quiet: 'şu an sessiz', st: { running: 'çalışıyor', done: 'bitti', waiting: 'bekliyor', failed: 'hata' }, coord: 'Koordinatör', you: 'Sen',
    plan: (a, b) => `Planın ${a}/${b} adımı bitti`, play: 'Baştan izle', stop: 'Durdur', now: 'Şimdi', need: 'Seni bekliyor', reading: (a, b) => `Kayıtlar okunuyor, ${a} / ${b} MB`, none: 'Bu oturumda alt agent yok', search: 'Mesajlarda ara', every: 'Herkes', more: 'Daha eski mesajlar', nothing: 'Eşleşen mesaj yok',
    own: 'Bu sohbeti ayrı aç', brief: 'Görev', report: 'Son rapor', files: (n) => `Dokunduğu dosyalar (${n})`, tools: 'Araçlar', talk: 'Mesajları', model: 'Model', effort: 'Efor', start: 'Başlangıç', dur: 'Süre', tool: 'Araç', file: 'Dosya', out: 'Çıktı token', tot: 'Toplam token', err: 'Hata', status: 'Durum', name: 'Agent', last: 'Son yaptığı', steps: 'Adımları', off: 'Bağlantı koptu, yeniden deneniyor', dflt: 'varsayılan', close: 'Kapat', noEvents: 'Oturum bulunamadı',
  },
  en: {
    colony: 'Hive', feed: 'Feed', members: 'Members', classic: 'Classic view', live: 'live', quiet: 'quiet now', st: { running: 'running', done: 'done', waiting: 'waiting', failed: 'failed' }, coord: 'Coordinator', you: 'You',
    plan: (a, b) => `${a} of ${b} plan steps done`, play: 'Watch from the start', stop: 'Stop', now: 'Now', need: 'Needs you', reading: (a, b) => `Reading transcripts, ${a} / ${b} MB`, none: 'No subagents in this session', search: 'Search messages', every: 'Everyone', more: 'Older messages', nothing: 'No matching messages',
    own: 'Open this session on its own', brief: 'Brief', report: 'Final report', files: (n) => `Files touched (${n})`, tools: 'Tools', talk: 'Messages', model: 'Model', effort: 'Effort', start: 'Started', dur: 'Duration', tool: 'Tools', file: 'Files', out: 'Output tokens', tot: 'Total tokens', err: 'Errors', status: 'Status', name: 'Agent', last: 'Last action', steps: 'Steps', off: 'Disconnected, retrying', dflt: 'default', close: 'Close', noEvents: 'No session found',
  },
};
const $ = (id) => document.getElementById(id);
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k) => k != null));
  return e;
};
const button = (cls, label, fn) => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
let lang = localStorage.getItem('sea-lang') || (navigator.language.startsWith('tr') ? 'tr' : 'en');
let t = T[lang];
const loc = () => (lang === 'tr' ? 'tr-TR' : 'en-US');
const short = (n) => new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
const when = (ts) => (ts ? new Date(ts).toLocaleString(loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
const span = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  const u = lang === 'tr' ? ['g', 'sa', 'dk'] : ['d', 'h', 'min'];
  return m >= 1440 ? `${Math.floor(m / 1440)} ${u[0]} ${Math.floor((m % 1440) / 60)} ${u[1]}` : m >= 60 ? `${Math.floor(m / 60)} ${u[1]} ${m % 60} ${u[2]}` : `${m} ${u[2]}`;
};
const model = (m) => (m || '').replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/(\d)-(\d)/, '$1.$2').replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
const life = (a) => (a.outcome?.ts || a.lastActTs || a.lastTs || a.startTs) - a.startTs;
const total = (k) => (k ? k.input + k.output + k.cacheRead + k.cacheWrite : 0);
const bucket = (s) => (['running', 'done', 'waiting'].includes(s) ? s : 'failed');

let D = null;
let posts = [];
let agents = new Map();
let view = 'colony';
let pick = null;
let replay = null; // ms timestamp while scrubbing or playing, null = live
let playing = false;
let sort = ['startTs', -1];
let feed = { q: '', who: '', n: 60 };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------ the sea
const labels = $('labels');
const pool = [];
const nameOf = (id) => (id === 'coordinator' ? t.coord : id === 'human' ? t.you : agents.get(id)?.description || id);
let sea = null;
try {
  sea = createSea($('sea'), {
    still,
    onPick: (id) => (id && id !== 'coordinator' ? open(id) : id ? show('feed') : show('colony')),
    onHover() {},
    onFrame(nodes, { w, h, hot, sel }) {
      const boxes = [];
      const panel = $('sheet').hidden ? w : w - $('sheet').offsetWidth;
      const head = document.querySelector('header').getBoundingClientRect();
      const lead = [0, 0, w > 860 ? Math.min(430, w * 0.34) : w, head.bottom];
      let used = 0;
      const rank = (n) => (n === hot || n === sel ? 0 : n.id === 'coordinator' ? 1 : n.status === 'running' ? 2 : 3 - n.sr / 1000);
      for (const n of [...nodes].sort((a, b) => rank(a) - rank(b))) {
        const x = n.sx;
        const y = n.sy + 20;
        const roomy = n.sr > 62;
        if (!roomy && n !== hot && n !== sel && n.id !== 'coordinator' && n.status !== 'running') continue;
        if (used >= 26) break;
        if (x < 60 || x > panel - 60 || y < 100 || y > h - 120) continue;
        const force = n === hot || n === sel;
        if (used && !force && !roomy && used > 8) continue;
        const box = [x - 66, y - 44, x + 66, y + 2];
        const hit = (b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1];
        if (!force && (hit(lead) || boxes.some(hit))) continue;
        boxes.push(box);
        let d = pool[used];
        if (!d) labels.append((pool[used] = d = el('div', '', el('span'), el('small'))));
        used++;
        const main = n.id === 'coordinator';
        const title = nameOf(n.id);
        if (d.firstChild.textContent !== title) d.firstChild.textContent = title;
        const a = agents.get(n.id);
        const sub = main ? model(D?.coord.model) : `${t.st[bucket(n.status)]}${a ? ', ' + model(a.modelObserved || a.model) : ''}`;
        if (d.lastChild.textContent !== sub) d.lastChild.textContent = sub;
        d.className = force ? 'tag' : main || (n.status === 'failed' && roomy) ? 'light' : roomy ? '' : 'tag';
        d.style.transform = `translate(${(x - 66).toFixed(1)}px,${y.toFixed(1)}px) translateY(-100%)`;
        d.hidden = false;
      }
      for (let i = used; i < pool.length; i++) pool[i].hidden = true;
    },
  });
} catch (e) {
  console.warn('WebGL unavailable', e);
}

function statusAt(a, ts) {
  if (ts === null) return a.status;
  if (a.outcome && ts >= a.outcome.ts) return a.outcome.kind;
  return ts > (a.lastActTs || a.lastTs || a.startTs) + 180000 ? 'waiting' : 'running';
}
function colony() {
  if (!D) return;
  const list = [...agents.values()].filter((a) => replay === null || a.startTs <= replay).sort((a, b) => b.startTs - a.startTs);
  const max = Math.max(1, ...list.map((a) => a.tokens?.output || 0));
  sea?.setNodes([{ id: 'coordinator', status: 'coordinator', weight: 1, alive: true }, ...list.map((a) => ({ id: a.id, status: bucket(statusAt(a, replay)), weight: (a.tokens?.output || 0) / max, alive: true }))]);
}

// ------------------------------------------------------------ surface
function head() {
  document.documentElement.lang = lang;
  $('lang').textContent = lang === 'tr' ? 'EN' : 'TR';
  $('classic').textContent = t.classic;
  $('play').textContent = playing ? t.stop : t.play;
  $('tabs').replaceChildren(...['colony', 'feed', 'members'].map((v) => {
    const b = button('', t[v], () => show(v));
    b.setAttribute('aria-pressed', String(view === v));
    return b;
  }));
  if (!D) return;
  const list = [...agents.values()].filter((a) => replay === null || a.startTs <= replay);
  $('title').textContent = D.meta.title;
  document.title = D.meta.title + ' · Swarm';
  $('live').textContent = D.meta.live ? t.live : t.quiet;
  $('live').classList.toggle('on', D.meta.live);
  const doing = D.plan?.items?.find((x) => x.status === 'in_progress');
  $('goal').textContent = doing?.content || D.meta.latestHuman?.text || D.meta.request?.text || '';
  const n = { running: 0, done: 0, waiting: 0, failed: 0 };
  for (const a of list) n[bucket(statusAt(a, replay))]++;
  $('counts').replaceChildren(...(agents.size ? Object.entries(n).filter(([, c]) => c).map(([s, c]) => el('span', '', el('i', 'dot ' + s), el('b', '', String(c)), t.st[s])) : [t.none]));
  const items = D.plan?.items || [];
  $('plan').replaceChildren();
  if (items.length) {
    const done = items.filter((x) => x.status === 'completed').length;
    const i = el('i');
    i.style.width = (done / items.length) * 100 + '%';
    $('plan').append(t.plan(done, items.length), el('div', 't', i));
  }
  const ask = D.asks[D.asks.length - 1];
  const key = ask?.id || '';
  $('ask').hidden = !ask || $('ask').dataset.off === key || view !== 'colony' || replay !== null;
  if (ask) {
    const x = button('x', '×', () => {
      $('ask').dataset.off = key;
      $('ask').hidden = true;
    });
    x.setAttribute('aria-label', t.close);
    $('ask').replaceChildren(x, el('p', '', t.need), el('h2', '', ask.text || ''), ask.recap ? el('p', '', ask.recap) : null, ask.options?.length ? el('p', '', ask.options.map((o) => (typeof o === 'string' ? o : o.label || '')).filter(Boolean).join(' / ')) : '');
  }
}

// ------------------------------------------------------------ sheets
function sheet(wide, ...kids) {
  const s = $('sheet');
  const keep = s.hidden ? 0 : s.scrollTop;
  s.hidden = false;
  s.classList.toggle('wide', wide);
  const x = button('x', '×', () => show('colony'));
  x.setAttribute('aria-label', t.close);
  s.replaceChildren(x, ...kids);
  s.scrollTop = keep;
}
function show(v) {
  if (v !== view || pick) $('sheet').scrollTop = 0;
  view = v;
  pick = null;
  sea?.focus(null, v === 'feed');
  body();
  head();
}
function body() {
  if (pick) return;
  if (view === 'colony') $('sheet').hidden = true;
  else if (view === 'feed') feedSheet();
  else memberSheet();
}
function post(p) {
  const who = (id) => button('who', nameOf(id), () => (agents.has(id) ? open(id) : null));
  const txt = el('div', 'txt cut', p.text || '');
  txt.onclick = () => getSelection().isCollapsed && txt.classList.toggle('cut');
  return el('article', 'post', el('header', '', who(p.from), '→', who(p.to), el('time', '', when(p.ts))), txt);
}
const matching = () => {
  const q = feed.q.toLocaleLowerCase(loc());
  return posts.filter((p) => (replay === null || p.ts <= replay) && (!feed.who || p.from === feed.who || p.to === feed.who) && (!q || (p.text || '').toLocaleLowerCase(loc()).includes(q))).reverse();
};
function feedSheet() {
  const q = el('input');
  Object.assign(q, { type: 'search', id: 'feed-q', placeholder: t.search, value: feed.q });
  q.setAttribute('aria-label', t.search);
  const sel = el('select');
  sel.id = 'feed-who';
  sel.setAttribute('aria-label', t.name);
  sel.append(new Option(t.every, ''), new Option(t.you, 'human'), ...[...agents.values()].sort((a, b) => b.startTs - a.startTs).map((a) => new Option(a.description, a.id)));
  sel.value = feed.who;
  const list = el('div');
  const fill = () => {
    const m = matching();
    list.replaceChildren(...(m.length ? m.slice(0, feed.n).map(post) : [el('p', '', t.nothing)]));
    if (m.length > feed.n) list.append(button('btn', t.more, () => {
      feed.n += 100;
      fill();
    }));
  };
  q.oninput = () => {
    feed.q = q.value;
    fill();
  };
  sel.onchange = () => {
    feed.who = sel.value;
    fill();
  };
  fill();
  sheet(false, el('h2', '', t.feed), el('div', 'tools', q, sel), list);
}
function memberSheet() {
  const cols = [['description', t.name], ['status', t.status], ['modelObserved', t.model], ['effort', t.effort], ['startTs', t.start], ['life', t.dur], ['tools', t.tool], ['filesCount', t.file], ['output', t.out], ['total', t.tot], ['errors', t.err]];
  const get = { life, output: (a) => a.tokens?.output || 0, total: (a) => total(a.tokens), modelObserved: (a) => a.modelObserved || a.model, effort: (a) => a.effort || a.effortObserved };
  const v = (a) => (get[sort[0]] || ((x) => x[sort[0]]))(a) ?? '';
  const list = [...agents.values()].sort((a, b) => (v(a) > v(b) ? 1 : v(a) < v(b) ? -1 : 0) * sort[1]);
  const headRow = el('tr', '', ...cols.map(([k, label]) => {
    const on = sort[0] === k;
    const th = el('th', '', button('', label + (on ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''), () => {
      sort = [k, on ? -sort[1] : k === 'description' ? 1 : -1];
      memberSheet();
    }));
    th.setAttribute('aria-sort', on ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none');
    return th;
  }));
  const rows = list.map((a) => el('tr', '', el('td', '', button('', a.description, () => open(a.id))), el('td', '', el('i', 'dot ' + bucket(a.status)), t.st[bucket(a.status)]), el('td', '', model(get.modelObserved(a)) || '–'), el('td', '', a.effort || (a.effortObserved ? `${t.dflt}, ${a.effortObserved}` : '–')), el('td', '', when(a.startTs)), el('td', '', span(life(a))), el('td', '', String(a.tools)), el('td', '', String(a.filesCount)), el('td', '', short(a.tokens?.output)), el('td', '', short(total(a.tokens))), el('td', '', a.errors ? String(a.errors) : '–')));
  sheet(true, el('h2', '', `${t.members}: ${list.length}`), el('div', 'scroll', el('table', '', el('thead', '', headRow), el('tbody', '', ...rows))));
}
let detail = null;
async function open(id) {
  if (pick !== id) {
    $('sheet').scrollTop = 0;
    detail = null;
  }
  pick = id;
  sea?.focus(id, true);
  const draw = () => {
    const a = agents.get(id);
    if (!a || pick !== id) return;
    const m = (k, x) => el('div', '', el('span', '', k), el('b', '', x));
    const kids = [
      el('h2', '', a.description),
      el('p', '', el('i', 'dot ' + bucket(a.status)), `${t.st[bucket(a.status)]}${a.outcome?.note ? ', ' + a.outcome.note : ''}`),
      el('div', 'meta', m(t.model, model(a.modelObserved || a.model) || '–'), m(t.effort, a.effort || a.effortObserved || t.dflt), m(t.start, when(a.startTs)), m(t.dur, span(life(a))), m(t.out, short(a.tokens?.output)), m(t.tot, short(total(a.tokens)))),
    ];
    if (a.session) kids.push(button('btn', t.own, () => {
      $('session').value = a.session;
      switchTo(a.session);
    }));
    if (a.lastTool || a.lastText) kids.push(el('h3', '', t.last), el('p', 'txt', a.status === 'running' ? a.lastTool || a.lastText : a.lastText || a.lastTool));
    if (a.plan) kids.push(el('h3', '', `${t.steps}: ${a.plan.done}/${a.plan.total}`), el('ul', 'files', ...a.plan.items.map((x) => el('li', '', (x.status === 'completed' ? '✓ ' : x.status === 'in_progress' ? '→ ' : '· ') + x.content))));
    if (detail?.report) kids.push(el('h3', '', t.report), el('div', 'txt', typeof detail.report === 'string' ? detail.report : detail.report.text || ''));
    if (detail?.prompt) kids.push(el('h3', '', t.brief), el('div', 'txt', detail.prompt));
    const tc = Object.entries(a.toolCounts || {}).sort((x, y) => y[1] - x[1]);
    if (tc.length) kids.push(el('h3', '', t.tools), el('p', '', tc.map(([k, n]) => `${k.replace(/^mcp__/, '')} ${n}`).join(', ')));
    if (detail?.files?.length) kids.push(el('h3', '', t.files(detail.files.length)), el('ul', 'files', ...detail.files.map((f) => el('li', '', f.path))));
    const mine = posts.filter((p) => p.from === id || p.to === id).slice(-20).reverse();
    if (mine.length) kids.push(el('h3', '', t.talk), ...mine.map(post));
    sheet(false, ...kids);
  };
  open.draw = draw;
  draw();
  head();
  try {
    const r = await fetch(`/api/agent?s=${encodeURIComponent(D.meta.key)}&id=${encodeURIComponent(id)}`);
    if (r.ok) detail = await r.json();
    draw();
  } catch {
    /* the summary above is still shown */
  }
}

// ------------------------------------------------------------ time
const bounds = () => {
  const starts = [...agents.values()].map((a) => a.startTs).filter(Boolean);
  const a = Math.min(...starts, posts[0]?.ts || Infinity);
  return [Number.isFinite(a) ? a : D.meta.lastTs - 1, Math.max(D.meta.lastTs, posts[posts.length - 1]?.ts || 0)];
};
// Long sessions are mostly idle, so the scrubber runs over events, not wall-clock time.
let events = [];
function timeline() {
  events = [...posts.map((p) => p.ts), ...[...agents.values()].map((a) => a.startTs)].filter(Boolean).sort((a, b) => a - b);
  $('time').setAttribute('aria-label', t.play);
  const c = $('pulse');
  const w = (c.width = c.clientWidth * devicePixelRatio);
  const h = (c.height = c.clientHeight * devicePixelRatio);
  const g = c.getContext('2d');
  const n = Math.max(20, Math.floor(c.clientWidth / 7));
  const bin = Array.from({ length: n }, () => [0, 0]);
  events.forEach((ts, i) => bin[Math.min(n - 1, Math.floor((i / events.length) * n))][0]++);
  const [a, b] = events.length ? [events[0], events[events.length - 1]] : [0, 1];
  // bar height = how fast things were happening at that point
  for (let i = 0; i < n; i++) {
    const from = events[Math.floor((i / n) * events.length)] || a;
    const to = events[Math.min(events.length - 1, Math.floor(((i + 1) / n) * events.length))] || b;
    bin[i][1] = bin[i][0] / Math.max(60000, to - from);
  }
  const m = Math.max(...bin.map((x) => Math.sqrt(x[1])), 1e-9);
  g.fillStyle = '#141008';
  bin.forEach((x, i) => {
    const bh = Math.max(3, (Math.sqrt(x[1]) / m) * h * 0.86);
    g.fillRect((i / n) * w, h - bh, w / n - 2 * devicePixelRatio, bh);
  });
  clock();
}
const clock = () => ($('clock').textContent = replay === null ? t.now : when(replay));
function seek(ts, silent) {
  const before = replay ?? Infinity;
  replay = ts;
  if (!silent && ts !== null) for (const p of posts.filter((x) => x.ts > before && x.ts <= ts).slice(-4)) sea?.send(p.from === 'human' ? 'coordinator' : p.from, p.to);
  colony();
  head();
  clock();
}
$('time').oninput = (e) => {
  playing = false;
  const k = Number(e.target.value) / 1000;
  seek(k >= 1 ? null : events[Math.floor(k * (events.length - 1))]);
};
$('play').onclick = () => {
  playing = !playing;
  if (!playing) {
    $('time').value = 1000;
    seek(null, true);
    return;
  }
  if (view !== 'colony' || pick) show('colony');
  let i = 0;
  const wait = Math.max(45, Math.min(450, 45000 / Math.max(1, events.length)));
  seek(events[0] - 1, true);
  const step = () => {
    if (!playing) return;
    if (i >= events.length) {
      playing = false;
      $('time').value = 1000;
      return seek(null, true);
    }
    seek(events[i]);
    $('time').value = (i / events.length) * 1000;
    i++;
    setTimeout(step, wait);
  };
  step();
};

// ------------------------------------------------------------ data
let es = null;
function connect(key) {
  es?.close();
  D = null;
  posts = [];
  agents = new Map();
  replay = null;
  playing = false;
  es = new EventSource('/events' + (key ? '?s=' + encodeURIComponent(key) : ''));
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'progress') {
      $('goal').textContent = t.reading(Math.round(m.loaded / 1e6), Math.round(m.total / 1e6));
      return;
    }
    if (m.type === 'tick') return;
    const first = !D;
    const fresh = m.postsFrom ? m.posts : [];
    for (const p of m.posts) {
      if (p.from === 'main') p.from = 'coordinator';
      if (p.to === 'main') p.to = 'coordinator';
    }
    posts = m.postsFrom ? [...posts.slice(0, m.postsFrom), ...m.posts] : m.posts;
    D = m;
    agents = new Map(m.agents.map((a) => [a.id, a]));
    if (replay === null) colony();
    head();
    timeline();
    if (first) {
      pickSession(m.meta.key);
      body();
      // greet with the last few real messages
      posts.slice(-6).forEach((p, i) => setTimeout(() => sea?.send(p.from === 'human' ? 'coordinator' : p.from, p.to), 1200 + i * 500));
    } else if (pick) open.draw?.();
    else if (!['feed-q', 'feed-who'].includes(document.activeElement?.id)) body();
    if (replay === null) for (const p of fresh) sea?.send(p.from === 'human' ? 'coordinator' : p.from, p.to);
  };
  es.onerror = () => {
    $('live').textContent = t.off;
    $('live').classList.remove('on');
  };
}
function pickSession(key) {
  const s = $('session');
  if (![...s.options].some((o) => o.value === key)) s.append(new Option(D.meta.title, key));
  s.value = key;
}
async function sessions() {
  const { sessions: list } = await (await fetch('/api/sessions')).json();
  $('session').replaceChildren(...list.map((x) => new Option(`${x.depth ? '\u00a0\u00a0\u00a0'.repeat(x.depth) + '↳ ' : ''}${x.title}${x.agents ? ` (${x.agents})` : ''}`, `${x.project}/${x.id}`)));
  if (D) pickSession(D.meta.key);
}
function switchTo(key) {
  show('colony');
  history.replaceState(null, '', '?s=' + encodeURIComponent(key));
  connect(key);
}
$('session').onchange = (e) => switchTo(e.target.value);
$('lang').onclick = () => {
  lang = lang === 'tr' ? 'en' : 'tr';
  localStorage.setItem('sea-lang', lang);
  t = T[lang];
  head();
  clock();
  if (pick) open.draw();
  else body();
};
addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === 'Escape') show('colony');
  if (e.key === 'ArrowDown' || e.key === 'PageDown') sea?.dive(e.key === 'PageDown' ? -8 : -2);
  if (e.key === 'ArrowUp' || e.key === 'PageUp') sea?.dive(e.key === 'PageUp' ? 8 : 2);
});
addEventListener('resize', () => D && timeline());
head();
connect(new URLSearchParams(location.search).get('s'));
sessions().catch(() => {});
