#!/usr/bin/env node
/**
 * Project Brain Board: builds a self-contained, zero-dependency local HTML dashboard
 * from one or more repositories following the Project Brain layout (`docs/journal/`,
 * `docs/decisions/`, `docs/bugs/`, `docs/plan/`, `docs/spec/`, `GLOSSARY.md`).
 *
 * Usage:
 *   node project-brain-board.js [repoPath1] [repoPath2 ...] [--out <output.html>]
 * Defaults to scanning process.cwd() and writing project-brain-board.html.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function parseArgs(argv) {
  const repos = [];
  let out = 'project-brain-board.html';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') {
      if (i + 1 < argv.length) out = argv[++i];
    } else if (!a.startsWith('-')) {
      repos.push(path.resolve(a));
    }
  }
  if (repos.length === 0) repos.push(process.cwd());
  return { repos, out: path.resolve(out) };
}

function readSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function listMd(dir, excludeSet = new Set()) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md') && !excludeSet.has(e.name))
    .map((e) => e.name)
    .sort();
}

function extractHeading(md, fallback) {
  const m = md.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : fallback;
}

function countEvidence(md) {
  const seen = (md.match(/\bseen\b/gi) || []).length;
  const tested = (md.match(/\btested\b/gi) || []).length;
  const read = (md.match(/\bread\b/gi) || []).length;
  return { seen, tested, read };
}

function parseJournals(repoDir) {
  const dir = path.join(repoDir, 'docs', 'journal');
  const files = listMd(dir, new Set(['0000-00-00-template.md'])).reverse();
  return files.map((name) => {
    const raw = readSafe(path.join(dir, name));
    const date = name.replace(/\.md$/, '');
    const sections = raw.split(/\r?\n##\s+/).slice(1).map((s) => s.split(/\r?\n/)[0].trim());
    return {
      id: date,
      date,
      file: `docs/journal/${name}`,
      title: extractHeading(raw, date),
      sections,
      evidence: countEvidence(raw),
      raw,
    };
  });
}

function parseDecisions(repoDir) {
  const dir = path.join(repoDir, 'docs', 'decisions');
  const files = listMd(dir, new Set(['0000-template.md'])).reverse();
  return files.map((name) => {
    const raw = readSafe(path.join(dir, name));
    const numMatch = name.match(/^(\d{4})/);
    const statusMatch = raw.match(/\*\*Status:\*\*\s*(.+)/i);
    const dateMatch = raw.match(/\*\*Date:\*\*\s*(.+)/i);
    const status = statusMatch ? statusMatch[1].trim() : 'Accepted';
    return {
      id: name.replace(/\.md$/, ''),
      number: numMatch ? numMatch[1] : '----',
      file: `docs/decisions/${name}`,
      title: extractHeading(raw, name),
      status,
      superseded: /superseded/i.test(status),
      date: dateMatch ? dateMatch[1].trim() : '',
      raw,
    };
  });
}

function parseBugs(repoDir) {
  const dir = path.join(repoDir, 'docs', 'bugs');
  const files = listMd(dir, new Set(['0000-template.md'])).reverse();
  return files.map((name) => {
    const raw = readSafe(path.join(dir, name));
    const numMatch = name.match(/^(\d{4})/);
    const guardMatch = raw.match(/\*\*Guarded by:\*\*\s*(.+)/i);
    const fixedMatch = raw.match(/\*\*Fixed:\*\*\s*(.+)/i);
    return {
      id: name.replace(/\.md$/, ''),
      number: numMatch ? numMatch[1] : '----',
      file: `docs/bugs/${name}`,
      title: extractHeading(raw, name),
      guardedBy: guardMatch ? guardMatch[1].trim() : '',
      fixed: fixedMatch ? fixedMatch[1].trim() : '',
      raw,
    };
  });
}

function parseStatus(repoDir) {
  const raw = readSafe(path.join(repoDir, 'docs', 'plan', 'STATUS.md'));
  if (!raw) return { exists: false, phase: '', baseline: '', assumptions: [], raw: '' };
  const phaseM = raw.match(/\*\*Phase:\*\*\s*(.+)/i);
  const baseM = raw.match(/\*\*Baseline:\*\*\s*(.+)/i);
  const assumpBlock = raw.match(/\*\*Assumptions to verify:\*\*\s*([\s\S]*?)(?:\n-\s+\*\*|\n##|\n<!--|$)/i);
  const assumptions = assumpBlock
    ? assumpBlock[1]
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-*]\s*/, '').trim())
        .filter((l) => l && !/^<.*>$/.test(l))
    : [];
  return {
    exists: true,
    phase: phaseM ? phaseM[1].trim() : '',
    baseline: baseM ? baseM[1].trim() : '',
    assumptions,
    raw,
  };
}

function parseTableOrListCounts(md) {
  if (!md) return { open: 0, done: 0 };
  let open = 0;
  let done = 0;
  for (const line of md.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    if (/^\|\s*(?:B|A|R|P|D)\d+\s*\|/i.test(t) && !/<item>|<question>|<e\.g\./i.test(t)) {
      if (/~~/.test(t) || /\|\s*done\s*\|/i.test(t)) done++;
      else open++;
    } else if (/^-\s+\[( |x)\]/i.test(t)) {
      if (/^-\s+\[x\]/i.test(t)) done++;
      else open++;
    }
  }
  return { open, done };
}

function parsePlanDocs(repoDir) {
  const planDir = path.join(repoDir, 'docs', 'plan');
  const names = ['BACKLOG.md', 'owner-actions.md', 'owner-requests.md', 'owner-preferences.md'];
  const docs = {};
  let openTotal = 0;
  let doneTotal = 0;
  for (const name of names) {
    const raw = readSafe(path.join(planDir, name));
    const counts = parseTableOrListCounts(raw);
    openTotal += counts.open;
    doneTotal += counts.done;
    docs[name] = { exists: Boolean(raw), counts, raw, file: `docs/plan/${name}` };
  }
  return { docs, openTotal, doneTotal };
}

function parseGlossary(repoDir) {
  const raw = readSafe(path.join(repoDir, 'GLOSSARY.md'));
  if (!raw) return { exists: false, terms: 0, raw: '' };
  const terms = raw
    .split(/\r?\n/)
    .filter((l) => /^\|\s*[^-|<\s]/.test(l) && !/^\|\s*Term\s*\|/i.test(l)).length;
  return { exists: true, terms, raw };
}

function readGitMeta(repoDir) {
  if (!fs.existsSync(path.join(repoDir, '.git'))) return { isGit: false, commits: 0, lastCommit: '' };
  try {
    const log = execFileSync('git', ['-C', repoDir, 'log', '-n', '30', '--format=%cs|%s'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!log) return { isGit: true, commits: 0, lastCommit: '' };
    const lines = log.split(/\r?\n/);
    return { isGit: true, commits: lines.length, lastCommit: lines[0].split('|')[0] };
  } catch {
    return { isGit: true, commits: 0, lastCommit: '' };
  }
}

function scanRepo(repoDir) {
  const name = path.basename(repoDir.replace(/[\\/]+$/, '')) || 'project';
  const journals = parseJournals(repoDir);
  const decisions = parseDecisions(repoDir);
  const bugs = parseBugs(repoDir);
  const status = parseStatus(repoDir);
  const plan = parsePlanDocs(repoDir);
  const glossary = parseGlossary(repoDir);
  const git = readGitMeta(repoDir);
  return { name, journals, decisions, bugs, status, plan, glossary, git };
}

const CSS = `:root{color-scheme:dark;--bg:#060606;--panel:#0d0d0d;--card:linear-gradient(180deg,#111,#0a0a0a);--line:#1f1f1d;--line2:#2c2c29;--text:#f3f2ee;--muted:#96948c;--faint:#65635c;--track:#151513;--ok:#5fe08a;--okbg:#122217;--warn:#f1c96b;--warnbg:#292211;--bad:#ff6b5b;--badbg:#2a1210;--accent:#7c8cff;--empty:#161614;--shadow:inset 0 1px 0 rgba(255,255,255,.04),0 18px 40px rgba(0,0,0,.35)}
:root[data-theme=light]{color-scheme:light;--bg:#f5f5f3;--panel:#fff;--card:#fff;--line:#e7e5df;--line2:#d5d2ca;--text:#1d1c1a;--muted:#6e6c65;--faint:#9b988f;--track:#efeee9;--ok:#247a36;--okbg:#e6f5e9;--warn:#8f5e00;--warnbg:#fbf1d6;--bad:#b43b1b;--badbg:#fcebe5;--accent:#4353e8;--empty:#e9e7e1;--shadow:0 1px 3px rgba(0,0,0,.06)}
*{box-sizing:border-box}html,body{margin:0}body{background:var(--bg);color:var(--text);font:14px/1.55 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.mono{font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
.app{display:grid;grid-template-columns:250px minmax(0,1fr);min-height:100vh}
.side{border-right:1px solid var(--line);background:var(--panel);padding:22px 14px;display:flex;flex-direction:column;gap:4px;position:sticky;top:0;height:100vh}
.brand{display:flex;align-items:center;gap:10px;padding:0 10px 18px;font-weight:700;font-size:15px}
.brand-dot{width:10px;height:10px;border-radius:3px;background:var(--ok);box-shadow:0 0 12px var(--ok)}
.side-label{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--faint);padding:8px 10px 4px}
.nav-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;border:0;background:transparent;color:var(--muted);font:inherit;padding:8px 10px;border-radius:10px;cursor:pointer;text-align:left}
.nav-btn:hover,.nav-btn.on{background:var(--track);color:var(--text)}
.dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--c)}
.side-foot{margin-top:auto;border-top:1px solid var(--line);padding:12px 10px 0;display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--faint)}
.btn{border:1px solid var(--line2);background:var(--track);color:var(--text);font:inherit;font-size:12px;padding:6px 11px;border-radius:9px;cursor:pointer}
main{padding:26px 30px 56px;max-width:1360px;width:100%;margin:0 auto;min-width:0}
.top{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-bottom:20px}
h1{margin:2px 0 0;font-size:24px;font-weight:700;letter-spacing:-.02em}
.sub{color:var(--muted);font-size:13px;margin-top:2px}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
.tab{border:1px solid var(--line);background:var(--panel);color:var(--muted);font:inherit;font-size:13px;padding:7px 13px;border-radius:10px;cursor:pointer}
.tab.on{background:var(--track);color:var(--text);border-color:var(--line2)}
.kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-bottom:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;box-shadow:var(--shadow)}
.kpi{padding:16px 18px;position:relative;overflow:hidden}
.kpi::after{content:"";position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--k)}
.kpi-l{font-size:12px;color:var(--muted)}.kpi-v{font-size:28px;font-weight:700;margin-top:4px}.kpi-n{font-size:12px;color:var(--faint);margin-top:2px}
.grid2{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:14px;align-items:start}
.panel{padding:18px 20px}
.panel h2{margin:0 0 10px;font-size:15px}
.search{width:260px;max-width:100%;border:1px solid var(--line2);background:var(--track);color:var(--text);border-radius:10px;padding:7px 11px;font:inherit;font-size:13px}
.list{display:flex;flex-direction:column;gap:8px}
.row{border:1px solid var(--line);background:var(--panel);border-radius:12px;padding:11px 14px;cursor:pointer;text-align:left;width:100%;color:inherit;font:inherit}
.row:hover,.row.on{border-color:var(--accent)}
.row-top{display:flex;justify-content:space-between;gap:10px;align-items:center}
.pill{display:inline-flex;align-items:center;font-size:11px;padding:2px 8px;border-radius:999px;background:var(--track);color:var(--muted)}
.pill.ok{background:var(--okbg);color:var(--ok)}.pill.warn{background:var(--warnbg);color:var(--warn)}.pill.bad{background:var(--badbg);color:var(--bad)}
.reader{padding:20px 22px;overflow-x:auto}
.reader h1,.reader h2,.reader h3{margin:14px 0 6px}.reader h1{font-size:20px}.reader h2{font-size:16px}.reader h3{font-size:14px}
.reader p,.reader li{color:var(--text);font-size:13.5px}.reader code{font-family:"JetBrains Mono",monospace;font-size:12px;background:var(--track);padding:1px 5px;border-radius:5px}
.reader pre{background:var(--track);padding:12px;border-radius:10px;overflow-x:auto;font-size:12px}
.reader table{width:100%;border-collapse:collapse;font-size:13px;margin:10px 0}.reader th,.reader td{border:1px solid var(--line);padding:6px 9px;text-align:left}
.heat{width:100%;height:auto;display:block}
@media(max-width:1100px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.grid2{grid-template-columns:1fr}}
@media(max-width:820px){.app{grid-template-columns:1fr}.side{position:static;height:auto}}`;

const CLIENT_JS = `(function(){
var D=JSON.parse(document.getElementById('brain-data').textContent);
var PALETTE=['#5fe08a','#7c8cff','#2fd4c0','#ff8a3d','#ff6fb5','#ffd166'];
var state={repo:D.repos.length>1?'__all__':D.repos[0].name,tab:'overview',q:'',selectedId:''};
function el(t,c,txt){var e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e;}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function mdToHtml(md){
  if(!md)return '<p class="sub">No content recorded yet.</p>';
  var lines=String(md).split(/\\r?\\n/),out=[],inCode=false,inList=false,inTable=false;
  function close(){if(inList){out.push('</ul>');inList=false;}if(inTable){out.push('</tbody></table>');inTable=false;}}
  function inline(s){
    var h=esc(s);
    h=h.replace(/\\\`([^\\\`]+)\\\`/g,'<code>$1</code>');
    h=h.replace(/\\*\\*([^*]+)\\*\\*/g,'<strong>$1</strong>');
    h=h.replace(/~~([^~]+)~~/g,'<del>$1</del>');
    return h;
  }
  for(var i=0;i<lines.length;i++){
    var l=lines[i];
    if(l.trim().startsWith('\`\`\`')){close();if(!inCode){out.push('<pre><code>');inCode=true;}else{out.push('</code></pre>');inCode=false;}continue;}
    if(inCode){out.push(esc(l)+'\\n');continue;}
    if(/^\\|/.test(l.trim())){
      if(inList){out.push('</ul>');inList=false;}
      if(/^\\|\\s*[-:]+/.test(l.trim()))continue;
      var cells=l.trim().slice(1,-1).split('|').map(function(c){return inline(c.trim());});
      if(!inTable){out.push('<table><thead><tr>'+cells.map(function(c){return '<th>'+c+'</th>';}).join('')+'</tr></thead><tbody>');inTable=true;}
      else{out.push('<tr>'+cells.map(function(c){return '<td>'+c+'</td>';}).join('')+'</tr>');}
      continue;
    }
    close();
    var m;
    if((m=l.match(/^(#{1,3})\\s+(.+)$/))){out.push('<h'+m[1].length+'>'+inline(m[2])+'</h'+m[1].length+'>');}
    else if((m=l.match(/^\\s*[-*]\\s+(.+)$/))){if(!inList){out.push('<ul>');inList=true;}out.push('<li>'+inline(m[1])+'</li>');}
    else if(l.trim()===''){/* gap */}
    else{out.push('<p>'+inline(l)+'</p>');}
  }
  if(inCode)out.push('</code></pre>');
  close();
  return out.join('');
}
function scopedRepos(){return state.repo==='__all__'?D.repos:D.repos.filter(function(r){return r.name===state.repo;});}
function allItems(key){
  var list=[];
  scopedRepos().forEach(function(r){
    (r[key]||[]).forEach(function(item){list.push(Object.assign({_repo:r.name},item));});
  });
  return list;
}
function renderSidebar(){
  var box=document.getElementById('repos');box.textContent='';
  var opts=(D.repos.length>1?[{name:'__all__',label:'All projects'}]:[]).concat(D.repos.map(function(r){return {name:r.name,label:r.name};}));
  opts.forEach(function(o,idx){
    var b=el('button','nav-btn'+(state.repo===o.name?' on':''));b.type='button';
    var left=el('span','');left.style.display='flex';left.style.alignItems='center';left.style.gap='8px';
    if(o.name!=='__all__'){var d=el('span','dot');d.style.setProperty('--c',PALETTE[idx%PALETTE.length]);left.append(d);}
    left.append(document.createTextNode(o.label));
    b.append(left,el('span','mono',o.name==='__all__'?String(D.repos.length):''));
    b.onclick=function(){state.repo=o.name;state.selectedId='';render();};
    box.append(b);
  });
}
function renderKpis(){
  var rs=scopedRepos(),journals=allItems('journals'),decisions=allItems('decisions'),bugs=allItems('bugs');
  var assumptions=rs.reduce(function(a,r){return a+r.status.assumptions.length;},0);
  var openItems=rs.reduce(function(a,r){return a+r.plan.openTotal;},0);
  var activeAdrs=decisions.filter(function(d){return !d.superseded;}).length;
  var cards=[
    ['Journals',journals.length,'daily logs','#5fe08a'],
    ['Decisions (ADR)',decisions.length,activeAdrs+' active','#7c8cff'],
    ['Bugs Recorded',bugs.length,'with regression tests','#ff8a3d'],
    ['Open Plan Items',openItems,'backlog & actions','#2fd4c0'],
    ['Open Assumptions',assumptions,assumptions?'verify before building':'zero unverified',assumptions?'#f1c96b':'#5fe08a']
  ];
  var wrap=document.getElementById('kpis');wrap.textContent='';
  cards.forEach(function(c){
    var k=el('div','card kpi');k.style.setProperty('--k',c[3]);
    k.append(el('div','kpi-l',c[0]),el('div','kpi-v mono',String(c[1])),el('div','kpi-n',c[2]));
    wrap.append(k);
  });
}
function renderHeatmap(){
  var svg=document.getElementById('heat');svg.textContent='';
  var counts={};
  allItems('journals').forEach(function(j){counts[j.date]=(counts[j.date]||0)+1;});
  var now=new Date(D.generatedAt);var dayMs=86400000;var NS='http://www.w3.org/2000/svg';
  for(var i=83;i>=0;i--){
    var d=new Date(now.getTime()-i*dayMs);
    var key=d.toISOString().slice(0,10);
    var col=Math.floor((83-i)/7),row=(83-i)%7;
    var r=document.createElementNS(NS,'rect');
    r.setAttribute('x',String(col*18+4));r.setAttribute('y',String(row*18+4));
    r.setAttribute('width','14');r.setAttribute('height','14');r.setAttribute('rx','3');
    var c=counts[key]||0;
    r.setAttribute('fill',c===0?'var(--empty)':c===1?'#2fd4c0':'#5fe08a');
    var t=document.createElementNS(NS,'title');t.textContent=key+': '+c+' journal entry(s)';
    r.appendChild(t);svg.appendChild(r);
  }
  svg.setAttribute('viewBox','0 0 222 132');
}
function renderTabs(){
  var tabs=[
    ['overview','Overview'],
    ['journals','Journals'],
    ['decisions','Decisions (ADR)'],
    ['bugs','Bugs'],
    ['plan','Plan & Assumptions'],
    ['glossary','Glossary']
  ];
  var box=document.getElementById('tabs');box.textContent='';
  tabs.forEach(function(t){
    var b=el('button','tab'+(state.tab===t[0]?' on':''),t[1]);b.type='button';
    b.onclick=function(){state.tab=t[0];state.selectedId='';renderBody();renderTabs();};
    box.append(b);
  });
}
function renderListReader(items,titleOf,metaOf,badgeOf){
  var q=state.q.trim().toLowerCase();
  var filtered=items.filter(function(it){
    if(!q)return true;
    return (titleOf(it)+' '+(it.raw||'')+' '+it._repo).toLowerCase().indexOf(q)>=0;
  });
  var g=el('div','grid2');
  var left=el('div','card panel'),list=el('div','list');
  left.append(el('h2','',filtered.length+' item(s)'));
  if(!filtered.length){list.append(el('div','sub','Nothing matches yet.'));}
  var active=filtered.find(function(x){return (x._repo+':'+x.id)===state.selectedId;})||filtered[0];
  filtered.forEach(function(it){
    var key=it._repo+':'+it.id;
    var b=el('button','row'+(active&&key===(active._repo+':'+active.id)?' on':''));b.type='button';
    var top=el('div','row-top');
    top.append(el('strong','',titleOf(it)),el('span','pill '+badgeOf(it)[1],badgeOf(it)[0]));
    b.append(top,el('div','sub',it._repo+' · '+metaOf(it)));
    b.onclick=function(){state.selectedId=key;renderBody();};
    list.append(b);
  });
  left.append(list);
  var right=el('div','card reader');
  right.innerHTML=active?mdToHtml(active.raw):'<p class="sub">Select an item to read its full Markdown record.</p>';
  g.append(left,right);
  return g;
}
function renderBody(){
  var body=document.getElementById('body');body.textContent='';
  if(state.tab==='overview'){
    var g=el('div','grid2');
    var left=el('div','card panel');
    left.append(el('h2','','Project Snapshot'));
    scopedRepos().forEach(function(r){
      var box=el('div','row');box.style.marginBottom='8px';box.style.cursor='default';
      box.append(el('div','',r.name+' — '+(r.git.isGit?r.git.commits+' commits (last '+r.git.lastCommit+')':'not a git repo')));
      box.append(el('div','sub','Phase: '+(r.status.phase||'Not started in STATUS.md')+' | Open assumptions: '+r.status.assumptions.length));
      left.append(box);
    });
    var right=el('div','card panel');
    right.append(el('h2','','12-Week Journal Activity'));
    var s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.id='heat';s.setAttribute('class','heat');
    right.append(s);
    g.append(left,right);body.append(g);renderHeatmap();
    return;
  }
  if(state.tab==='journals'){
    body.append(renderListReader(allItems('journals'),function(j){return j.date+' — '+j.title;},function(j){return 'seen:'+j.evidence.seen+' tested:'+j.evidence.tested+' read:'+j.evidence.read;},function(j){return [j.sections.length+' sections','ok'];}));
    return;
  }
  if(state.tab==='decisions'){
    body.append(renderListReader(allItems('decisions'),function(d){return d.number+': '+d.title;},function(d){return d.date||'ADR';},function(d){return [d.superseded?'Superseded':'Accepted',d.superseded?'warn':'ok'];}));
    return;
  }
  if(state.tab==='bugs'){
    body.append(renderListReader(allItems('bugs'),function(b){return b.number+': '+b.title;},function(b){return b.fixed||'Recorded';},function(b){return [b.guardedBy?'Guarded':'Needs test',b.guardedBy?'ok':'bad'];}));
    return;
  }
  if(state.tab==='plan'){
    var items=[];
    scopedRepos().forEach(function(r){
      if(r.status.exists)items.push({_repo:r.name,id:'STATUS.md',raw:r.status.raw,meta:'Assumptions: '+r.status.assumptions.length,badge:r.status.assumptions.length?['Verify','warn']:['Clean','ok']});
      Object.keys(r.plan.docs).forEach(function(k){
        var d=r.plan.docs[k];
        if(d.exists)items.push({_repo:r.name,id:k,raw:d.raw,meta:'open:'+d.counts.open+' done:'+d.counts.done,badge:[d.counts.open+' open',d.counts.open?'warn':'ok']});
      });
    });
    body.append(renderListReader(items,function(x){return x.id;},function(x){return x.meta;},function(x){return x.badge;}));
    return;
  }
  if(state.tab==='glossary'){
    var gItems=scopedRepos().filter(function(r){return r.glossary.exists;}).map(function(r){return {_repo:r.name,id:'GLOSSARY.md',raw:r.glossary.raw,terms:r.glossary.terms};});
    body.append(renderListReader(gItems,function(x){return 'GLOSSARY.md';},function(x){return x.terms+' defined terms';},function(x){return [x.terms+' terms','ok'];}));
  }
}
function render(){
  renderSidebar();
  var title=state.repo==='__all__'?'All Projects':state.repo;
  document.getElementById('title').textContent=title+' — Project Brain Board';
  document.getElementById('sub').textContent='Generated '+D.generatedAt.slice(0,16).replace('T',' ')+' · Zero-dependency local viewer';
  renderKpis();renderTabs();renderBody();
}
document.getElementById('q').addEventListener('input',function(e){state.q=e.target.value;renderBody();});
document.getElementById('theme').addEventListener('click',function(){
  var cur=document.documentElement.getAttribute('data-theme')==='light'?'dark':'light';
  document.documentElement.setAttribute('data-theme',cur);
});
render();
})();`;

function buildHtml(payload) {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Project Brain Board</title>
<style>${CSS}</style>
</head>
<body>
<div class="app">
  <aside class="side">
    <div class="brand"><span class="brand-dot"></span>project brain</div>
    <div class="side-label">Repositories</div>
    <nav id="repos"></nav>
    <div class="side-foot">
      <span>Local offline board</span>
      <button type="button" class="btn" id="theme">Theme</button>
    </div>
  </aside>
  <main>
    <div class="top">
      <div><h1 id="title"></h1><div class="sub" id="sub"></div></div>
      <input class="search" id="q" type="search" placeholder="Search journals, ADRs, bugs...">
    </div>
    <section class="kpis" id="kpis"></section>
    <div class="tabs" id="tabs"></div>
    <section id="body"></section>
  </main>
</div>
<script id="brain-data" type="application/json">${safeJson}</script>
<script>${CLIENT_JS}</script>
</body>
</html>`;
}

if (require.main === module) {
  const { repos, out } = parseArgs(process.argv.slice(2));
  const data = { generatedAt: new Date().toISOString(), repos: repos.map(scanRepo) };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buildHtml(data), 'utf8');
  console.log(`project-brain-board: scanned ${data.repos.length} repo(s) -> ${out}`);
}

module.exports = { scanRepo, buildHtml };
