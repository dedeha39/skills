import { createBlocks } from '/ui/blocks.js';
import { color, fam, order, pretty } from '/ui/models.js';

const T = {
  tr: {
    whatP: (n, c) => `Son ${n} günde ${c ? 'harcadığın' : 'kullandığın'}`, whatA: (c) => `Bugüne kadar ${c ? 'harcadığın' : 'kullandığın'}`, cube: (v, g) => `Her küp ${v}. Her kule ${g === 1 ? 'bir gün' : g + ' gün'}.`, now: (c, k) => `Bugün ${c}, ${k} çağrı.`, api: 'Tutar API liste fiyatıdır, abonelikte planını ödersin.', other: 'Diğer', usedFrom: 'Kullanıldığı günler', limH: 'Aboneliğinde ne kadar kaldı?', live: 'canlı', brain: 'Proje notları', classic: 'Detay', old: 'Klasik', all: 'Hepsi', cost: 'Tutar', tokens: 'Token', calls: 'Çağrı', days: (n) => `${n} gün`, whole: 'Tümü', today: 'bugün',
    sub: (c, t, w) => `Bugün ${c} çağrı ve ${t} token. Son 7 gün ${w}. API liste fiyatı karşılığıdır, abonelikte planını ödersin.`,
    wait: 'Loglar okunuyor, ilk açılışta biraz sürer.', play: 'Günleri oynat', stop: 'Durdur', note: 'Her sıra bir gün, en öndeki bugün. Soldan sağa 00–24 saatleri. Zirve ne kadar yüksekse o saat o kadar yoğun (yükseklik karekökle sıkıştırılmıştır). Kar, en yoğun saatlerdir.',
    limOn: 'Kalan limitleri göster', limWhy: 'Açarsan bu bilgisayardaki Claude Code ve Codex girişin, yalnızca kendi servislerine (api.anthropic.com, chatgpt.com) sorgu için gönderilir.', limOff: 'Limitleri kapat', w5: '5 saatlik', w7: 'Haftalık', left: 'kaldı', reset: 'sıfırlanma', stale: 'eski veri',
    err: { login: 'Giriş geçersiz, Claude Code’u bir kez aç', 'no-login': 'Claude Code girişi bulunamadı', expired: 'Girişin süresi dolmuş, Claude Code’u bir kez aç', network: 'Servise ulaşılamadı' },
    daysH: (d, v) => `En yoğun günün ${d}: ${v}`, noData: 'Bu seçimde kayıt yok', period: 'Seçili dönem', prev: (p) => `önceki döneme göre ${p}`, totalTok: 'Toplam token', cacheS: 'Cache’ten okunan', streak: 'Aralıksız çalışma', dayU: 'gün', longest: (n) => `en uzun ${n} gün`, bestH: 'En yoğun saat', sub2: 'Alt agent payı', ofCC: 'Claude Code tutarında',
    projH: (p, s) => `${p}, tutarın ${s} kadarı`, projL: 'Bir projeye tıkla, kuleler ve bütün sayılar ona göre değişsin.', find: 'Proje ara', clear: 'Filtreyi kaldır', more: (n) => `${n} proje daha göster`, csv: 'CSV indir',
    modH: (m) => `En çok harcayan model ${m}`, model: 'Model', in: 'Girdi', out: 'Çıktı', cr: 'Cache okuma', cw: 'Cache yazma', unp: 'fiyatsız', unpL: (n, l) => `${n} çağrının modeli bilinmediği için tutarı toplamda yok: ${l}.`, prices: (d) => `Fiyat tablosu son kontrol: ${d}.`,
    locH: (n) => `Kendi bilgisayarında ${n} istek çalıştı`, locNone: 'Yerel model kaydı yok', locL: 'Ollama modellerin. Kendi kayıtlarından okunur, ücreti yok.', loaded: 'bellekte', idle: 'Ollama açık, şu an bellekte model yok', off: 'Ollama kapalı', tps: 'Token/sn', hrs: 'Üretim süresi', req: 'İstek', fail: 'Hatalı', last: 'Son', ltok: 'Yerel token', lh: 'saat', fast: 'En hızlı', emb: 'Embedding', perDay: 'Günlük yerel token',
    gap: (d) => `Son yerel kayıt ${d}. Ollama’yı uygulamasından açarsan ya da bir Claude oturumu başlatırsa burada görünür; terminalde elle "ollama serve" yazarsan kayıt tutmaz.`,
    nmod: 'Denenen model', foot: 'Bütün okuma bu bilgisayarda yapılır. Yalnızca token sayıları, model adları, tarih ve proje klasörü adları okunur.', err2: 'Sunucuya ulaşılamıyor',
  },
  en: {
    whatP: (n, c) => `${c ? 'Spent' : 'Used'} in the last ${n} days`, whatA: (c) => `${c ? 'Spent' : 'Used'} so far`, cube: (v, g) => `Each cube is ${v}. Each tower is ${g === 1 ? 'one day' : g + ' days'}.`, now: (c, k) => `Today ${c}, ${k} calls.`, api: 'Cost is the API list price; on a subscription you pay your plan.', other: 'Other', usedFrom: 'Days used', limH: 'How much of your plan is left?', live: 'live', brain: 'Project notes', classic: 'Detail', old: 'Classic', all: 'All', cost: 'Cost', tokens: 'Tokens', calls: 'Calls', days: (n) => `${n} days`, whole: 'All time', today: 'today',
    sub: (c, t, w) => `${c} calls and ${t} tokens today. ${w} over the last 7 days. API list-price equivalent; on a subscription you pay your plan.`,
    wait: 'Reading logs, the first start takes a moment.', play: 'Play the days', stop: 'Stop', note: 'Each ridge is one day, today in front. Left to right is 00–24h. The higher the peak, the busier that hour (square-root scale). Snow marks the busiest hours.',
    limOn: 'Show remaining limits', limWhy: 'If you turn this on, the Claude Code and Codex logins on this computer are sent only to their own services (api.anthropic.com, chatgpt.com) to ask.', limOff: 'Turn limits off', w5: '5-hour', w7: 'Weekly', left: 'left', reset: 'resets', stale: 'old data',
    err: { login: 'Login invalid, open Claude Code once', 'no-login': 'Claude Code login not found', expired: 'Login expired, open Claude Code once', network: 'Service unreachable' },
    daysH: (d, v) => `Your busiest day was ${d}: ${v}`, noData: 'Nothing recorded for this selection', period: 'Selected period', prev: (p) => `${p} vs previous period`, totalTok: 'Total tokens', cacheS: 'Read from cache', streak: 'Current streak', dayU: 'days', longest: (n) => `longest ${n} days`, bestH: 'Busiest hour', sub2: 'Subagent share', ofCC: 'of Claude Code cost',
    projH: (p, s) => `${p} takes ${s} of the cost`, projL: 'Click a project and the towers and every number follow it.', find: 'Find a project', clear: 'Clear filter', more: (n) => `Show ${n} more projects`, csv: 'Download CSV',
    modH: (m) => `${m} costs the most`, model: 'Model', in: 'Input', out: 'Output', cr: 'Cache read', cw: 'Cache write', unp: 'unpriced', unpL: (n, l) => `${n} calls have no known model price and are not in the total: ${l}.`, prices: (d) => `Prices last checked ${d}.`,
    locH: (n) => `Your own computer answered ${n} requests`, locNone: 'No local model records', locL: 'Read from Ollama’s own logs; they cost nothing.', loaded: 'in memory', idle: 'Ollama is up, no model in memory', off: 'Ollama is off', tps: 'Tokens/s', hrs: 'Generation time', req: 'Requests', fail: 'Failed', last: 'Last', ltok: 'Local tokens', lh: 'hours', fast: 'Fastest', emb: 'Embeddings', perDay: 'Local tokens per day',
    gap: (d) => `Last local record ${d}. Ollama shows up here when its app or a Claude session starts it; "ollama serve" typed in a terminal keeps no record.`,
    nmod: 'Models tried', foot: 'Everything is read on this computer: token counts, model names, dates and project folder names only.', err2: 'Server unreachable',
  },
};
const store = JSON.parse(localStorage.getItem('range') || '{}');
const S = { lang: store.lang || (navigator.language.startsWith('tr') ? 'tr' : 'en'), period: store.period ?? 30, measure: store.measure || 'cost', agent: '', project: '', q: '', open: false };
const save = () => localStorage.setItem('range', JSON.stringify({ lang: S.lang, period: S.period, measure: S.measure }));
let t = T[S.lang];
let D = null;
let G = [];
let L = null;
let LIM = null;
const $ = (id) => document.getElementById(id);
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k) => k != null));
  return e;
};
const loc = () => (S.lang === 'tr' ? 'tr-TR' : 'en-US');
const money = (n) => '$' + n.toLocaleString(loc(), n >= 100 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = (n) => Math.round(n).toLocaleString(loc());
const short = (n) => new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (n) => new Intl.NumberFormat(loc(), { style: 'percent', maximumFractionDigits: n < 0.1 ? 1 : 0 }).format(n);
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
const fmt = (n) => (S.measure === 'cost' ? money(n) : short(n));
const match = (r) => (!S.agent || r.ag === S.agent) && (!S.project || r.p === S.project);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

function range() {
  const first = D.rows.reduce((m, r) => (r.d < m ? r.d : m), D.today);
  const n = S.period || Math.round((dparse(D.today) - dparse(first)) / 864e5) + 1;
  return { n, from: back(D.today, n - 1), prev: back(D.today, 2 * n - 1), list: Array.from({ length: n }, (_, i) => back(D.today, i)) };
}
const group = (rows, k) => {
  const g = new Map();
  for (const r of rows) {
    let a = g.get(r[k]);
    if (!a) g.set(r[k], (a = { k: r[k], in: 0, out: 0, cr: 0, cw: 0, c: 0, usd: 0, np: 0 }));
    for (const f of ['in', 'out', 'cr', 'cw', 'c', 'usd']) a[f] += r[f];
    a.np += r.np || 0;
  }
  return [...g.values()];
};

// ------------------------------------------------------------ hero
let towers = [];
let picked = null;
let cubeValue = 1;
let step = 1;
const tip = $('tip');
const rowsLeft = (list, max) => {
  const rest = list.slice(max);
  return [list.slice(0, max), rest];
};
let blocks = null;
try {
  blocks = createBlocks($('blocks'), {
    still,
    onHover(i, c) {
      const w = towers[i];
      if (!w) return void (tip.hidden = true);
      const [first, rest] = rowsLeft(w.models, 5);
      const line = (k, v, bg) => {
        const i = el('i');
        i.style.background = bg;
        return el('div', '', i, el('span', '', k), el('span', 'num', fmt(v)));
      };
      tip.replaceChildren(w.label, el('b', 'num', fmt(w.total)), ...first.map((m) => line(m.k, m.v, color(m.k))), ...(rest.length ? [line(t.other, sum(rest, (m) => m.v), '#8d9298')] : []));
      tip.hidden = false;
      const W = $('blocks').clientWidth;
      const right = c.top[0] + 24 + tip.offsetWidth < W;
      tip.style.left = Math.max(8, right ? c.r + 8 : c.l - tip.offsetWidth - 8) + 'px';
      tip.style.top = Math.max(-60, Math.min($('blocks').clientHeight - tip.offsetHeight - 8, c.top[1] - 20)) + 'px';
    },
    onLayout(cols) {
      const box = $('dates');
      const every = Math.max(1, Math.ceil(76 / Math.max(1, cols[1] ? cols[1].p[0] - cols[0].p[0] : 99)));
      const peak = towers.reduce((b, x, i) => (x.total > towers[b].total ? i : b), 0);
      const want = cols.map((c, i) => [i, (cols.length - 1 - i) % every === 0]).filter((x) => x[1]);
      while (box.children.length < want.length + 1) box.append(el('span'));
      [...box.children].forEach((s, k) => {
        const top = k === want.length;
        s.hidden = !top && !want[k];
        if (s.hidden || !towers.length) return;
        const i = top ? peak : want[k][0];
        const c = cols[i];
        s.className = top ? 'peak' : '';
        s.textContent = top ? fmt(towers[i].total) : towers[i].short;
        const W = $('blocks').clientWidth;
        const hw = s.offsetWidth / 2;
        const x = Math.max(8 + hw, Math.min(W - 8 - hw, (top ? c.top : c.p)[0]));
        s.style.transform = `translate(${(x - hw).toFixed(1)}px,${((top ? c.top[1] - 30 : c.p[1] + 6)).toFixed(1)}px)`;
      });
    },
  });
} catch (e) {
  console.warn('WebGL unavailable', e);
}

function build(animate) {
  const R = range();
  step = innerWidth < 700 ? Math.ceil(R.n / 15) : R.n <= 45 ? 1 : R.n <= 100 ? 3 : Math.ceil(R.n / 32);
  const n = Math.ceil(R.n / step);
  const f = val[S.measure];
  const idx = new Map();
  towers = Array.from({ length: n }, (_, i) => {
    const to = back(D.today, (n - 1 - i) * step);
    const from = back(to, step - 1);
    for (let k = 0; k < step; k++) idx.set(back(to, k), i);
    return { short: to === D.today ? t.today : day(to), label: step === 1 ? day(to) : `${day(from)} – ${day(to)}`, m: new Map(), total: 0 };
  });
  for (const r of D.rows) {
    const x = towers[idx.get(r.d)];
    if (!x || !match(r)) continue;
    x.m.set(r.f, (x.m.get(r.f) || 0) + f(r));
    x.total += f(r);
  }
  const max = Math.max(1e-9, ...towers.map((x) => x.total));
  // about 100 cubes in the tallest tower, rounded to a value people can count with
  const raw = max / (n <= 8 ? 200 : 100);
  const p = 10 ** Math.floor(Math.log10(raw));
  cubeValue = [1, 2, 5, 10].map((k) => k * p).find((k) => k >= raw);
  blocks?.setData(towers.map((x) => {
    x.models = [...x.m].map(([k, v]) => ({ k, v })).filter((m) => m.v > 0).sort((a, b) => b.v - a.v);
    // carry the remainder, so a tower is as tall as its total
    let acc = 0;
    let put = 0;
    return { parts: x.models.slice().sort((a, b) => order(a.k) - order(b.k)).map((m) => {
      acc += m.v / cubeValue;
      const c = Math.round(acc) - put;
      put += c;
      return { key: m.k, color: color(m.k), n: c };
    }) };
  }), animate);
  blocks?.highlight(picked);
}

function seg(id, items, cur, set) {
  $(id).replaceChildren(
    ...items.map(([v, label]) => {
      const b = el('button', '', label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(v === cur));
      b.onclick = () => {
        set(v);
        save();
        render(true);
      };
      return b;
    })
  );
}

function hero() {
  document.documentElement.lang = S.lang;
  document.querySelectorAll('[data-t]').forEach((e) => (e.textContent = t[e.dataset.t]));
  $('lang').textContent = S.lang === 'tr' ? 'EN' : 'TR';
  const R = range();
  const rows = D.rows.filter((r) => r.d >= R.from && match(r));
  const today = D.rows.filter((r) => r.d === D.today && match(r));
  const f = val[S.measure];
  $('what').textContent = (S.period ? t.whatP(S.period, S.measure === 'cost') : t.whatA(S.measure === 'cost')) + (S.project ? `, ${S.project}` : '');
  $('big').textContent = fmt(sum(rows, f));
  const unit = S.measure === 'cost' ? '$' + cubeValue.toLocaleString(loc()) : `${short(cubeValue)} ${(S.measure === 'tokens' ? t.tokens : t.calls).toLocaleLowerCase(loc())}`;
  $('sub').textContent = [t.cube(unit, step), t.now(fmt(sum(today, f)), int(sum(today, (r) => r.c))), S.measure === 'cost' ? t.api : ''].join(' ');
  document.title = `${money(sum(today, (r) => r.usd))} ${t.today}`;
  seg('period', [[7, t.days(7)], [30, t.days(30)], [90, t.days(90)], [0, t.whole]], S.period, (v) => (S.period = v));
  seg('measure', [['cost', t.cost], ['tokens', t.tokens], ['calls', t.calls]], S.measure, (v) => (S.measure = v));
  const ms = group(rows, 'f').filter((m) => f(m) > 0).sort((a, b) => f(b) - f(a)).slice(0, 6);
  if (picked && !ms.some((m) => m.k === picked)) picked = null;
  $('top').replaceChildren(...ms.map((m) => {
    const i = el('i');
    i.style.background = color(m.k);
    const b = el('button', '', i, el('span', '', m.k), el('b', 'num', fmt(f(m))));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(picked === m.k));
    b.onclick = () => {
      picked = picked === m.k ? null : m.k;
      blocks?.highlight(picked);
      hero();
    };
    b.onpointerenter = () => blocks?.highlight(m.k);
    b.onpointerleave = () => blocks?.highlight(picked);
    return el('li', '', b);
  }));
}

function limits() {
  const box = $('limits');
  if (!LIM) return;
  const btn = (label, cls) => {
    const b = el('button', cls, label);
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      LIM = await (await fetch('/api/limits', { method: 'POST', headers: { 'x-usage-report': '1' } })).json();
      limits();
    };
    return b;
  };
  if (!LIM.on) return box.replaceChildren(el('div', 'in', el('h2', '', t.limH), el('p', '', t.limWhy), btn(t.limOn, 'btn')));
  box.replaceChildren(el('div', 'in', el('h2', '', t.limH), el('div', 'lims',
    ...LIM.providers.flatMap((p) => {
      const rows = p.windows.map((w) => {
        const left = 100 - w.used;
        const bar = el('i');
        bar.style.width = left + '%';
        const row = el('div', 'lim' + (left < 20 ? ' low' : ''), el('span', '', `${p.name}, ${w.key === '5h' ? t.w5 : t.w7}${w.model ? ' ' + w.model : ''}`), el('b', 'num', `${Math.round(left)}% ${t.left}`), el('div', 't', bar));
        if (w.resets) row.append(el('small', '', `${t.reset} ${new Date(w.resets).toLocaleString(loc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}${p.stale ? ', ' + t.stale : ''}`));
        return row;
      });
      if (p.error) rows.push(el('small', '', `${p.name}: ${t.err[p.error] || p.error}`));
      return rows;
    })),
    btn(t.limOff, 'btn')
  ));
}

// ------------------------------------------------------------ strata
const floatTip = el('div', 'tip float');
floatTip.hidden = true;
document.body.append(floatTip);
function bars(list, now) {
  const max = Math.max(1e-9, ...list.map((x) => x.v));
  const box = el('div', 'bars');
  for (const x of list) {
    const b = el('button', x.d === now ? 'now' : '', el('i'));
    b.type = 'button';
    b.firstChild.style.height = (x.v / max) * 100 + '%';
    b.setAttribute('aria-label', `${day(x.d)}: ${x.label}`);
    const show = () => {
      floatTip.replaceChildren(el('b', 'num', x.label), day(x.d));
      floatTip.hidden = false;
      const r = b.getBoundingClientRect();
      floatTip.style.left = Math.max(8, Math.min(innerWidth - floatTip.offsetWidth - 8, r.left + r.width / 2 - floatTip.offsetWidth / 2)) + 'px';
      floatTip.style.top = r.bottom - (r.height * x.v) / max - floatTip.offsetHeight - 10 + 'px';
    };
    b.onpointerenter = b.onfocus = show;
    b.onpointerleave = b.onblur = () => (floatTip.hidden = true);
    box.append(b);
  }
  return box;
}
const fact = (label, v, small) => el('div', '', el('span', '', label), el('b', 'num', v), small ? el('small', '', small) : null);
const put = (id, kids) => $(id).replaceChildren(el('div', 'in', ...kids.filter(Boolean)));

function agentBar() {
  const box = el('div', 'seg');
  box.id = 'agent';
  box.style.width = 'fit-content';
  queueMicrotask(() => seg('agent', [['', t.all], ...[...new Set(D.rows.map((r) => r.ag))].map((a) => [a, a])], S.agent, (v) => (S.agent = v)));
  return box;
}
function strata() {
  const R = range();
  const rows = D.rows.filter((r) => r.d >= R.from && match(r));
  const f = val[S.measure];
  // days
  const byDay = new Map(group(rows, 'd').map((x) => [x.k, x]));
  const series = R.list.slice().reverse().map((d) => ({ d, v: byDay.has(d) ? f(byDay.get(d)) : 0 }));
  series.forEach((x) => (x.label = fmt(x.v)));
  const best = series.reduce((a, b) => (b.v > a.v ? b : a), series[0]);
  const total = sum(rows, f);
  const before = sum(D.rows.filter((r) => r.d >= R.prev && r.d < R.from && match(r)), f);
  const read = sum(rows, (r) => r.cr);
  const input = sum(rows, (r) => r.cr + r.in + r.cw);
  const active = new Set(D.rows.filter(match).map((r) => r.d));
  let streak = 0;
  for (let d = active.has(D.today) ? D.today : back(D.today, 1); active.has(d); d = back(d, 1)) streak++;
  let longest = 0;
  for (const d of active) {
    if (active.has(back(d, 1))) continue;
    let n = 1;
    const x = dparse(d);
    for (;;) {
      x.setDate(x.getDate() + 1);
      if (!active.has(dkey(x))) break;
      n++;
    }
    longest = Math.max(longest, n);
  }
  const hours = Array(24).fill(0);
  const gi = { cost: 5, tokens: 4, calls: 6 }[S.measure];
  for (const g of G) if (g[0] >= R.from && (!S.agent || g[2] === S.agent) && (!S.project || g[3] === S.project)) hours[g[1]] += g[gi];
  const bh = hours.indexOf(Math.max(...hours));
  const who = D.whoRows.filter((r) => r.d >= R.from && match(r) && r.ag === 'Claude Code');
  const whoAll = sum(who, (r) => r.usd);
  const agents = sum(who.filter((r) => /agent|sub/i.test(r.who)), (r) => r.usd);
  const delta = before > 0 && S.period ? (total - before) / before : null;
  put('s-days', total || rows.length
    ? [
        el('h2', '', t.daysH(day(best.d), best.label)),
        el('div', 'facts',
          fact(t.period, fmt(total), delta === null ? null : t.prev((delta >= 0 ? '+' : '−') + pct(Math.abs(delta)))),
          fact(t.totalTok, short(sum(rows, tok)), `${int(sum(rows, (r) => r.c))} ${t.calls.toLocaleLowerCase(loc())}`),
          fact(t.cacheS, input ? pct(read / input) : '–'),
          fact(t.bestH, `${String(bh).padStart(2, '0')}:00`),
          fact(t.streak, `${streak} ${t.dayU}`, t.longest(longest)),
          whoAll ? fact(t.sub2, pct(agents / whoAll), t.ofCC) : null
        ),
        agentBar(),
      ]
    : [el('h2', '', t.noData)]);

  // projects (never filtered by the selected project, so another one can be picked)
  const pr = group(D.rows.filter((r) => r.d >= R.from && (!S.agent || r.ag === S.agent)), 'p').sort((a, b) => f(b) - f(a) || b.c - a.c);
  const ptotal = sum(pr, f) || 1;
  const found = pr.filter((x) => x.k.toLocaleLowerCase(loc()).includes(S.q.toLocaleLowerCase(loc())));
  const shown = S.open || S.q ? found : found.slice(0, 12);
  const list = el('div', 'row-list', ...shown.map((x) => {
    const i = el('i');
    i.style.width = (f(x) / (f(pr[0]) || 1)) * 100 + '%';
    const b = el('button', 'prow', el('span', 'nm', x.k), el('span', 'tr', i), el('span', 'v num', fmt(f(x))));
    b.type = 'button';
    b.title = x.k;
    b.setAttribute('aria-pressed', String(S.project === x.k));
    b.onclick = () => {
      S.project = S.project === x.k ? '' : x.k;
      render(true);
    };
    return b;
  }));
  const q = el('input');
  Object.assign(q, { type: 'search', id: 'proj-q', placeholder: t.find, value: S.q });
  q.setAttribute('aria-label', t.find);
  q.oninput = () => {
    S.q = q.value;
    strata();
    const n = $('proj-q');
    n.focus();
    n.setSelectionRange(S.q.length, S.q.length);
  };
  const btn = (label, fn) => {
    const b = el('button', 'btn', label);
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  put('s-projects', [
    el('h2', '', pr.length ? (S.measure === 'cost' ? t.projH(pr[0].k, pct(f(pr[0]) / ptotal)) : `${pr[0].k}: ${pct(f(pr[0]) / ptotal)}`) : t.noData),
    el('p', 'lede', t.projL),
    el('div', 'tools', q, S.project ? btn(`${t.clear}: ${S.project}`, () => { S.project = ''; render(true); }) : null, btn(t.csv, csv)),
    list,
    shown.length < found.length ? el('div', 'tools', btn(t.more(found.length - shown.length), () => { S.open = true; strata(); })) : null,
  ]);

  // models
  const paid = rows.filter((r) => r.ag !== 'Ollama');
  const days = new Map();
  for (const r of paid) {
    const x = days.get(r.f) || [r.d, r.d];
    days.set(r.f, [r.d < x[0] ? r.d : x[0], r.d > x[1] ? r.d : x[1]]);
  }
  const used = (k) => (days.get(k)[0] === days.get(k)[1] ? day(days.get(k)[0]) : days.get(k).map(day).join(' – '));
  const ms = group(paid, 'f').sort((a, b) => b.usd - a.usd || tok(b) - tok(a));
  const ags = group(rows, 'ag').sort((a, b) => f(b) - f(a));
  const AC = { 'Claude Code': '#ff4d1c', Antigravity: '#1747ff', Codex: '#0d0d0d', opencode: '#ffbe1a', Ollama: '#8d9298' };
  const strip = el('div', 'split', ...ags.filter((a) => f(a) > 0).map((a) => {
    const i = el('i');
    i.style.cssText = `flex:${f(a)};background:${AC[a.k] || '#444'}`;
    i.title = `${a.k}: ${fmt(f(a))}`;
    return i;
  }));
  const keys = el('ul', 'keys', ...ags.map((a) => {
    const i = el('i');
    i.style.background = AC[a.k] || '#444';
    return el('li', '', i, `${a.k} `, el('b', 'num', fmt(f(a))));
  }));
  const np = Object.entries(D.unpricedCalls || {});
  put('s-models', ms.length
    ? [
        el('h2', '', t.modH(ms[0].k)), strip, keys,
        table([t.model, t.usedFrom, t.calls, t.in, t.out, t.cr, t.cw, t.cost], ms.map((m) => [m.k, used(m.k), int(m.c), short(m.in), short(m.out), short(m.cr), short(m.cw), m.np === m.c ? t.unp : money(m.usd)])),
        el('p', 'foot', (np.length ? t.unpL(int(sum(np, (x) => x[1])), np.map((x) => pretty(x[0])).join(', ')) + ' ' : '') + t.prices(D.pricesChecked)),
      ]
    : [el('h2', '', t.noData)]);
}
function table(head, body) {
  const tb = el('table', 'stack', el('thead', '', el('tr', '', ...head.map((h) => el('th', '', h)))), el('tbody', '', ...body.map((r) => el('tr', '', ...r.map((c, i) => {
    const td = el('td', '', c);
    td.dataset.l = head[i];
    return td;
  })))));
  return el('div', 'scroll', tb);
}
function csv() {
  const R = range();
  const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
  const out = ['day,agent,project,model,calls,input,output,cache_read,cache_write,usd', ...D.rows.filter((r) => r.d >= R.from && match(r)).map((r) => [r.d, r.ag, r.p, r.m, r.c, r.in, r.out, r.cr, r.cw, r.usd].map(q).join(','))];
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv' }));
  a.download = `usage-${D.today}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function local() {
  if (!L) return;
  const M = L.models;
  const loaded = el('div', 'loaded', ...(L.live.models.length ? L.live.models.map((m) => el('span', '', `${m.name} ${t.loaded}, ${(m.size / 1e9).toFixed(1)} GB`)) : [el('span', 'idle', L.live.up ? t.idle : t.off)]));
  if (!M.length) {
    $('s-local').replaceChildren(el('div', 'in', el('h2', '', t.locNone), loaded, el('p', 'foot', t.foot)));
    return;
  }
  const fast = M.filter((m) => m.out > 1000).sort((a, b) => b.tps - a.tps)[0];
  const lastAt = M.reduce((a, m) => (m.last > a ? m.last : a), '').slice(0, 10);
  const first = Object.keys(L.days).sort()[0];
  const n = Math.round((dparse(lastAt) - dparse(first)) / 864e5) + 1;
  const series = Array.from({ length: n }, (_, i) => back(lastAt, n - 1 - i)).map((d) => ({ d, v: L.days[d] || 0, label: short(L.days[d] || 0) + ' token' }));
  $('s-local').replaceChildren(el('div', 'in',
    el('h2', '', t.locH(int(L.calls))), el('p', 'lede', t.locL), loaded,
    el('div', 'facts',
      fact(t.ltok, short(sum(M, (m) => m.in + m.out)), `${short(sum(M, (m) => m.out))} ${t.out.toLocaleLowerCase(loc())}`),
      fact(t.hrs, `${(sum(M, (m) => m.ms) / 36e5).toLocaleString(loc(), { maximumFractionDigits: 1 })} ${t.lh}`),
      fast ? fact(t.fast, `${Math.round(fast.tps)} token/s`, fast.model) : null,
      fact(t.nmod, int(M.length))),
    el('p', '', t.perDay), bars(series, ''), el('div', 'axis', el('span', '', day(first)), el('span', '', day(lastAt))),
    el('p', 'foot', ''),
    table([t.model, t.req, t.in, t.out, t.tps, t.hrs, t.fail, t.last], M.map((m) => [m.model, int(m.calls), m.in ? short(m.in) : m.emb ? t.emb : '–', m.out ? short(m.out) : '–', m.tps ? Math.round(m.tps) : '–', m.ms ? `${(m.ms / 36e5).toLocaleString(loc(), { maximumFractionDigits: 2 })} ${t.lh}` : '–', int(m.failed), day(m.last.slice(0, 10))])),
    lastAt < back(D.today, 1) ? el('p', 'foot', t.gap(day(lastAt))) : null,
    el('p', 'foot', t.foot)));
}

function render(landToo) {
  t = T[S.lang];
  build(landToo);
  hero();
  limits();
  strata();
  local();
}
$('lang').onclick = () => {
  S.lang = S.lang === 'tr' ? 'en' : 'tr';
  save();
  render(false);
};
const get = async (u) => (await fetch(u)).json();
async function load(first) {
  const [a, g, l] = await Promise.all([get('/api/data'), get('/api/grid'), get('/api/local')]);
  const sig = JSON.stringify(g.rows.length) + sum(g.rows, (r) => r[4]);
  const changed = sig !== load.sig;
  load.sig = sig;
  D = { ...a.payload, pricesChecked: a.summary.pricesLastVerified };
  for (const x of D.rows) x.f = fam(x.m);
  G = g.rows;
  L = l;
  if (first || changed) render(first);
}
document.querySelectorAll('[data-t]').forEach((e) => (e.textContent = t[e.dataset.t]));
async function start() {
  try {
    if (!(await get('/api/health')).ready) {
      $('sub').textContent = t.wait;
      setTimeout(start, 800);
      return;
    }
    await load(true);
    LIM = await get('/api/limits');
    limits();
  } catch {
    $('sub').textContent = t.err2;
    setTimeout(start, 3000);
    return;
  }
  const es = new EventSource('/events');
  let timer = 0;
  es.addEventListener('delta', () => {
    timer ||= setTimeout(() => {
      timer = 0;
      if (document.activeElement?.id !== 'proj-q') load(false).catch(() => {});
    }, 5000);
  });
  es.onerror = () => $('live').classList.add('off');
  es.onopen = () => $('live').classList.remove('off');
  setInterval(async () => {
    LIM = await get('/api/limits').catch(() => LIM);
    limits();
  }, 300000);
}
start();
