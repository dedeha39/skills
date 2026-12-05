#!/usr/bin/env node
/**
 * Project Brain + AI Usage Unified Command Center ("Obsidian Telemetry Atelier")
 * Builds a self-contained, zero-dependency local HTML dashboard combining Project Brain
 * memory (`docs/journal/`, `docs/decisions/`, `docs/bugs/`, `docs/plan/`, `GLOSSARY.md`)
 * with real Claude Code + Antigravity token & API-equivalent spend telemetry.
 *
 * Usage:
 *   node project-brain-board.js [repoPath1] [repoPath2 ...] [--out <output.html>] [--no-usage]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

function parseArgs(argv) {
  const repos = [];
  let out = 'project-brain-board.html';
  let noUsage = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') {
      if (i + 1 < argv.length) out = argv[++i];
    } else if (a === '--no-usage') {
      noUsage = true;
    } else if (!a.startsWith('-')) {
      repos.push(path.resolve(a));
    }
  }
  if (repos.length === 0) repos.push(process.cwd());
  return { repos, out: path.resolve(out), noUsage };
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
  const phaseM = raw.match(/\*\*(?:Phase|Last completed milestone|Immediate next step):\*\*\s*(.+)/i);
  const baseM = raw.match(/\*\*Baseline:\*\*\s*(.+)/i);

  let assumptionsText = '';
  const headingAssump = raw.match(/(?:^|\r?\n)##+\s+Assumptions to verify\s*\r?\n([\s\S]*?)(?:\r?\n##+\s|\r?\n<!--|$)/i);
  if (headingAssump) {
    assumptionsText = headingAssump[1];
  } else {
    const inlineAssump = raw.match(/\*\*Assumptions to verify:\*\*\s*([\s\S]*?)(?:\r?\n-\s+\*\*|\r?\n##|\r?\n<!--|$)/i);
    if (inlineAssump) assumptionsText = inlineAssump[1];
  }

  const assumptions = assumptionsText
    ? assumptionsText
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-*]\s*/, '').trim())
        .filter((l) => l && !/^<.*>$/.test(l) && !/^none$/i.test(l))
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
    } else if (/^-\s+\*\*P\d+\s*[—-]/i.test(t)) {
      open++;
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

function scanRepos(repoDirs) {
  return (repoDirs || []).map(scanRepo);
}

async function loadUsageData() {
  const candidates = [
    path.join(__dirname, 'usage-report.mjs'),
    path.join(__dirname, '..', 'scripts', 'usage-report.mjs'),
    path.join(os.homedir(), 'claude-usage', 'usage-report.mjs'),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const mod = await import(pathToFileURL(candidate).href);
      if (typeof mod.collectUsage === 'function') {
        const res = await mod.collectUsage();
        return {
          summary: res.summary,
          stats: res.stats,
          today: res.payload.today,
          since7: res.payload.since7,
          unpriced: res.payload.unpriced || [],
          rows: res.payload.rows || [],
          whoRows: res.payload.whoRows || [],
        };
      }
    } catch {
      // Fallback to next candidate if import fails
    }
  }
  return null;
}

const CSS = `
:root{
  color-scheme:dark;
  --bg:#08090c;--bg2:#0d1017;--panel:#0e1016;--card:linear-gradient(180deg,#12151e,#0c0e14);
  --line:#1d212e;--line2:#2b3144;--text:#f2efe9;--muted:#97958e;--faint:#616472;
  --track:#151822;--segOn:#1e2332;--ok:#38d39f;--okbg:rgba(56,211,159,.12);
  --amber:#e8a849;--amberbg:rgba(232,168,73,.13);--blue:#5b8cff;--bluebg:rgba(91,140,255,.13);
  --bad:#ff6b5b;--badbg:rgba(255,107,91,.13);--empty:#161923;--accent:#e8a849;
  --glow:radial-gradient(65% 50% at 88% 0%,rgba(232,168,73,.09),transparent 65%),radial-gradient(50% 40% at 15% 100%,rgba(56,211,159,.06),transparent 65%);
  --shadow:inset 0 1px 0 rgba(255,255,255,.04),0 18px 40px rgba(0,0,0,.38);
}
:root[data-theme=light]{
  color-scheme:light;
  --bg:#f4f1ea;--bg2:#ebe6dc;--panel:#fbf9f4;--card:#fffdf9;
  --line:#e3ddd0;--line2:#cfc7b7;--text:#1b1a17;--muted:#68645b;--faint:#999284;
  --track:#efeae0;--segOn:#fffdf9;--ok:#147a55;--okbg:#e3f5ed;
  --amber:#b46b08;--amberbg:#fcf0dc;--blue:#2855c9;--bluebg:#e8effd;
  --bad:#b93827;--badbg:#fde9e6;--empty:#e6e0d4;--accent:#b46b08;
  --glow:radial-gradient(65% 50% at 88% 0%,rgba(180,107,8,.06),transparent 65%),radial-gradient(50% 40% at 15% 100%,rgba(20,122,85,.04),transparent 65%);
  --shadow:0 2px 6px rgba(27,26,23,.05);
}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{
  background:var(--bg);background-image:var(--glow);background-attachment:fixed;
  color:var(--text);font:13.5px/1.55 "Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
  -webkit-font-smoothing:antialiased;
}
.mono{font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.app{display:grid;grid-template-columns:276px minmax(0,1fr);min-height:100vh}
.side{
  border-right:1px solid var(--line);background:var(--panel);
  padding:20px 14px;display:flex;flex-direction:column;gap:6px;
  position:sticky;top:0;height:100vh;overflow-y:auto;
}
.brand{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 10px 14px;border-bottom:1px solid var(--line);margin-bottom:6px}
.brand-l{display:flex;align-items:center;gap:10px;font-weight:700;font-size:14.5px;letter-spacing:-.01em}
.brand-mark{width:10px;height:10px;border-radius:3px;background:var(--amber);box-shadow:0 0 14px var(--amber)}
.live-pill{display:inline-flex;align-items:center;gap:6px;padding:2px 8px;border-radius:999px;font:600 10.5px "JetBrains Mono",monospace;letter-spacing:.04em}
.live-pill.on{background:var(--okbg);color:var(--ok)}
.live-pill.off{background:var(--track);color:var(--muted)}
.live-dot{width:6px;height:6px;border-radius:50%;background:currentColor;animation:pulse 1.8s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
.side-label{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--faint);padding:8px 10px 3px}
.nav-btn{
  display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;
  border:1px solid transparent;background:transparent;color:var(--muted);font:inherit;
  padding:8px 10px;border-radius:10px;cursor:pointer;text-align:left;transition:background .12s,border-color .12s,color .12s;
}
.nav-btn:hover{background:var(--track);color:var(--text)}
.nav-btn.on{background:var(--track);border-color:var(--line2);color:var(--text)}
.nav-left{display:flex;align-items:center;gap:8px;min-width:0}
.nav-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--c)}
.cost-tag{font-size:11px;padding:1px 6px;border-radius:6px;background:var(--bg2);color:var(--muted);flex:none}
.nav-btn.on .cost-tag{color:var(--amber)}
.side-links{display:flex;flex-direction:column;gap:4px;margin-top:8px;padding-top:10px;border-top:1px solid var(--line)}
.side-link{
  display:flex;align-items:center;justify-content:space-between;text-decoration:none;
  color:var(--muted);font-size:12px;padding:6px 10px;border-radius:8px;border:1px solid var(--line);background:var(--bg2);
}
.side-link:hover{color:var(--text);border-color:var(--line2)}
.side-foot{margin-top:auto;border-top:1px solid var(--line);padding:12px 6px 0;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--faint)}
.btn{border:1px solid var(--line2);background:var(--track);color:var(--text);font:inherit;font-size:12px;padding:6px 11px;border-radius:9px;cursor:pointer}
.btn:hover{border-color:var(--faint)}
main{padding:22px 28px 56px;max-width:1420px;width:100%;margin:0 auto;min-width:0}
.telem{
  display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;
  background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:10px 16px;margin-bottom:18px;
}
.telem-metrics{display:flex;align-items:center;gap:18px;flex-wrap:wrap;font-size:12.5px}
.tm{display:flex;align-items:baseline;gap:6px}.tm-l{color:var(--faint);font-size:11.5px;text-transform:uppercase;letter-spacing:.05em}.tm-v{font-weight:700}
.tm-v.amber{color:var(--amber)}.tm-v.ok{color:var(--ok)}.tm-v.blue{color:var(--blue)}
.ratio{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--muted)}
.ratio-bar{width:110px;height:7px;border-radius:999px;overflow:hidden;background:var(--track);display:flex}
.ratio-cc{background:var(--ok)}.ratio-agy{background:var(--blue)}
.top{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-bottom:16px}
h1{margin:0;font-size:24px;font-weight:700;letter-spacing:-.02em}
.sub{color:var(--muted);font-size:12.5px;margin-top:3px}
.search{width:290px;max-width:100%;border:1px solid var(--line2);background:var(--panel);color:var(--text);border-radius:10px;padding:8px 12px;font:inherit;font-size:13px}
.search:focus{outline:none;border-color:var(--amber)}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
.tab{border:1px solid var(--line);background:var(--panel);color:var(--muted);font:inherit;font-size:12.5px;padding:7px 13px;border-radius:10px;cursor:pointer}
.tab:hover{color:var(--text)}
.tab.on{background:var(--track);color:var(--text);border-color:var(--amber)}
.kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-bottom:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow)}
.kpi{padding:15px 17px;position:relative;overflow:hidden}
.kpi::after{content:"";position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--k)}
.kpi-l{font-size:11.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.kpi-v{font-size:26px;font-weight:700;margin-top:4px;line-height:1.15}
.kpi-n{font-size:11.5px;color:var(--faint);margin-top:4px}
.grid2{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:14px;align-items:start}
.grid-eq{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start;margin-bottom:14px}
.panel{padding:18px 20px}
.panel-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap}
.panel h2{margin:0;font-size:14.5px;font-weight:650}
.seg{display:inline-flex;background:var(--bg2);border:1px solid var(--line);border-radius:9px;padding:2px;gap:2px}
.seg button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:11.5px;padding:4px 9px;border-radius:7px;cursor:pointer}
.seg button.on{background:var(--segOn);color:var(--text)}
.list{display:flex;flex-direction:column;gap:8px}
.row{border:1px solid var(--line);background:var(--panel);border-radius:12px;padding:11px 14px;cursor:pointer;text-align:left;width:100%;color:inherit;font:inherit}
.row:hover,.row.on{border-color:var(--amber)}
.row-top{display:flex;justify-content:space-between;gap:10px;align-items:center}
.pill{display:inline-flex;align-items:center;font-size:11px;padding:2px 8px;border-radius:999px;background:var(--track);color:var(--muted);white-space:nowrap}
.pill.ok{background:var(--okbg);color:var(--ok)}.pill.warn{background:var(--amberbg);color:var(--amber)}.pill.bad{background:var(--badbg);color:var(--bad)}.pill.blue{background:var(--bluebg);color:var(--blue)}
.reader{padding:20px 22px;overflow-x:auto;max-height:74vh;overflow-y:auto}
.reader h1,.reader h2,.reader h3{margin:14px 0 6px}.reader h1{font-size:19px}.reader h2{font-size:15.5px}.reader h3{font-size:13.5px}
.reader p,.reader li{font-size:13px}.reader code{font-family:"JetBrains Mono",monospace;font-size:11.5px;background:var(--track);padding:1px 5px;border-radius:5px}
.reader pre{background:var(--track);padding:12px;border-radius:10px;overflow-x:auto;font-size:12px}
.reader table,.tbl{width:100%;border-collapse:collapse;font-size:12.5px}
.reader th,.reader td,.tbl th,.tbl td{border-bottom:1px solid var(--line);padding:7px 9px;text-align:left}
.tbl th{color:var(--faint);font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em}
.tbl td.num,.tbl th.num{text-align:right;font-family:"JetBrains Mono",monospace;font-variant-numeric:tabular-nums}
.repo-card{border:1px solid var(--line);background:var(--panel);border-radius:12px;padding:12px 14px;margin-bottom:9px}
.repo-card:last-child{margin-bottom:0}
.repo-meta{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:11.5px;color:var(--muted)}
.svg-box{position:relative}.tip{position:fixed;pointer-events:none;background:#050608;color:#f2efe9;border:1px solid var(--line2);border-radius:8px;padding:6px 9px;font:11.5px "JetBrains Mono",monospace;z-index:99;display:none;box-shadow:0 8px 24px rgba(0,0,0,.45)}
.split-bar{height:10px;border-radius:999px;background:var(--track);overflow:hidden;display:flex;margin:10px 0}
.caveat{margin-top:12px;font-size:11.5px;color:var(--faint)}
@media(max-width:1180px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.grid2,.grid-eq{grid-template-columns:1fr}}
@media(max-width:860px){.app{grid-template-columns:1fr}.side{position:static;height:auto}}
`;

const CLIENT_JS = `(function(){
var D=JSON.parse(document.getElementById('brain-data').textContent);
var IS_LIVE=document.body.getAttribute('data-live')==='1';
var PALETTE=['#e8a849','#38d39f','#5b8cff','#ff6b5b','#2fd4c0','#ff8a3d'];
var state={
  repo:D.repos&&D.repos.length>1?'__all__':(D.repos&&D.repos[0]?D.repos[0].name:'__all__'),
  tab:'overview',
  q:'',
  selectedId:'',
  agent:'ALL',
  range:'ALL'
};

function el(t,c,txt){var e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e;}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function fmtUsd(v){
  var n=Number(v||0);
  if(n>=1000)return '$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  if(n>=10)return '$'+n.toFixed(2);
  if(n>=0.01)return '$'+n.toFixed(2);
  return '$'+n.toFixed(4);
}
function fmtNum(v){return Number(v||0).toLocaleString('en-US');}
function fmtTok(v){
  var n=Number(v||0);
  if(n>=1e9)return (n/1e9).toFixed(2)+'B';
  if(n>=1e6)return (n/1e6).toFixed(2)+'M';
  if(n>=1e3)return (n/1e3).toFixed(1)+'K';
  return String(n);
}

function mdToHtml(md){
  if(!md)return '<p class="sub">No content recorded yet.</p>';
  var lines=String(md).split(/\\r?\\n/),out=[],inCode=false,inList=false,inTable=false;
  function close(){if(inList){out.push('</ul>');inList=false;}if(inTable){out.push('</tbody></table>');inTable=false;}}
  function inline(s){
    var h=esc(s);
    h=h.replace(/\\x60([^\\x60]+)\\x60/g,'<code>$1</code>');
    h=h.replace(/\\*\\*([^*]+)\\*\\*/g,'<strong>$1</strong>');
    h=h.replace(/~~([^~]+)~~/g,'<del>$1</del>');
    return h;
  }
  for(var i=0;i<lines.length;i++){
    var l=lines[i];
    if(l.trim().indexOf('\\x60\\x60\\x60')===0){close();if(!inCode){out.push('<pre><code>');inCode=true;}else{out.push('</code></pre>');inCode=false;}continue;}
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

function scopedRepos(){
  if(!D.repos)return [];
  return state.repo==='__all__'?D.repos:D.repos.filter(function(r){return r.name===state.repo;});
}
function allItems(key){
  var list=[];
  scopedRepos().forEach(function(r){
    (r[key]||[]).forEach(function(item){list.push(Object.assign({_repo:r.name},item));});
  });
  return list;
}

function usageRowsForProject(repoName, rowsOverride){
  var rows=(rowsOverride||(D.usage&&D.usage.rows)||[]);
  if(repoName==='__all__')return rows;
  var target=String(repoName).toLowerCase();
  return rows.filter(function(r){return String(r.p||'').toLowerCase()===target;});
}

function filterUsageRows(rows){
  var u=D.usage;
  if(!u)return [];
  var minDay='';
  if(state.range==='7D'){minDay=u.since7||'';}
  else if(state.range==='30D'){
    var dt=new Date(u.today||D.generatedAt.slice(0,10));
    dt.setDate(dt.getDate()-29);
    minDay=dt.toISOString().slice(0,10);
  }
  return rows.filter(function(r){
    if(state.agent==='CC'&&r.ag!=='Claude Code')return false;
    if(state.agent==='AGY'&&r.ag!=='Antigravity')return false;
    if(minDay&&r.d<minDay)return false;
    return true;
  });
}

function sumRows(rows){
  var s={calls:0,usd:0,inTok:0,outTok:0,cr:0,cw:0,ccUsd:0,agyUsd:0};
  rows.forEach(function(r){
    s.calls+=r.c||0;
    s.usd+=r.usd||0;
    s.inTok+=r.in||0;
    s.outTok+=r.out||0;
    s.cr+=r.cr||0;
    s.cw+=r.cw||0;
    if(r.ag==='Claude Code')s.ccUsd+=r.usd||0;
    else s.agyUsd+=r.usd||0;
  });
  return s;
}

var tipEl=null;
function showTip(ev,html){
  if(!tipEl){tipEl=el('div','tip');document.body.appendChild(tipEl);}
  tipEl.innerHTML=html;
  tipEl.style.display='block';
  tipEl.style.left=Math.min(window.innerWidth-260,ev.clientX+12)+'px';
  tipEl.style.top=Math.max(10,ev.clientY-36)+'px';
}
function hideTip(){if(tipEl)tipEl.style.display='none';}

function renderSidebar(){
  var box=document.getElementById('repos');box.textContent='';
  var repos=D.repos||[];
  var opts=(repos.length>1?[{name:'__all__',label:'All projects'}]:[]).concat(repos.map(function(r){return {name:r.name,label:r.name};}));
  opts.forEach(function(o,idx){
    var b=el('button','nav-btn'+(state.repo===o.name?' on':''));b.type='button';
    var left=el('span','nav-left');
    if(o.name!=='__all__'){
      var d=el('span','dot');d.style.setProperty('--c',PALETTE[idx%PALETTE.length]);
      left.append(d);
    }
    left.append(el('span','nav-name',o.label));
    var tagTxt='—';
    if(D.usage){
      var s=sumRows(usageRowsForProject(o.name));
      tagTxt=s.calls>0?fmtUsd(s.usd):'—';
    }
    b.append(left,el('span','cost-tag mono',tagTxt));
    b.onclick=function(){state.repo=o.name;state.selectedId='';render();};
    box.append(b);
  });

  var lp=document.getElementById('live-pill');
  if(lp){
    lp.className='live-pill '+(IS_LIVE?'on':'off');
    lp.innerHTML=IS_LIVE?'<span class="live-dot"></span>LIVE SSE':'SNAPSHOT';
  }
  var links=document.getElementById('side-links');
  if(links){
    links.style.display=IS_LIVE?'flex':'none';
  }
}

function renderTelemetryBar(){
  var bar=document.getElementById('telem');
  if(!D.usage){
    bar.innerHTML='<div class="telem-metrics"><span class="sub">Usage collector unavailable or run with <code>--no-usage</code>. Showing Project Brain memory only.</span></div>';
    return;
  }
  var scoped=usageRowsForProject(state.repo);
  var tot=sumRows(scoped);
  var todayRows=scoped.filter(function(r){return r.d===D.usage.today;});
  var weekRows=scoped.filter(function(r){return r.d>=D.usage.since7;});
  var tToday=sumRows(todayRows);
  var tWeek=sumRows(weekRows);
  var ccPct=tot.usd>0?Math.round((tot.ccUsd/tot.usd)*100):0;
  var agyPct=tot.usd>0?(100-ccPct):0;
  bar.innerHTML=''
    +'<div class="telem-metrics">'
    +'<div class="tm"><span class="tm-l">Today</span><span class="tm-v mono ok">'+fmtUsd(tToday.usd)+'</span><span class="sub">('+fmtNum(tToday.calls)+' calls)</span></div>'
    +'<div class="tm"><span class="tm-l">7 Days</span><span class="tm-v mono amber">'+fmtUsd(tWeek.usd)+'</span></div>'
    +'<div class="tm"><span class="tm-l">Tracked Scope</span><span class="tm-v mono amber">'+fmtUsd(tot.usd)+'</span><span class="sub">('+fmtNum(tot.calls)+' calls)</span></div>'
    +(state.repo!=='__all__'&&D.usage.summary?'<div class="tm"><span class="tm-l">All Machine Total</span><span class="tm-v mono">'+fmtUsd(D.usage.summary.combined.total)+'</span></div>':'')
    +'</div>'
    +'<div class="ratio"><span>Claude '+ccPct+'%</span><div class="ratio-bar"><div class="ratio-cc" style="width:'+ccPct+'%"></div><div class="ratio-agy" style="width:'+agyPct+'%"></div></div><span>AGY '+agyPct+'%</span></div>';
}

function renderKpis(){
  var rs=scopedRepos(),journals=allItems('journals'),decisions=allItems('decisions'),bugs=allItems('bugs');
  var assumptions=rs.reduce(function(a,r){return a+r.status.assumptions.length;},0);
  var activeAdrs=decisions.filter(function(d){return !d.superseded;}).length;
  var scoped=D.usage?sumRows(usageRowsForProject(state.repo)):null;
  var cacheHit=0;
  if(scoped&&(scoped.inTok+scoped.cr+scoped.cw)>0){
    cacheHit=Math.round((scoped.cr/(scoped.inTok+scoped.cr+scoped.cw))*100);
  }
  var cards=[
    ['AI Spend (API Eq.)',scoped?fmtUsd(scoped.usd):'N/A',scoped?fmtNum(scoped.calls)+' API calls':'usage disabled','var(--amber)'],
    ['Cache Hit Ratio',scoped?cacheHit+'%':'N/A',scoped?fmtTok(scoped.cr)+' cached reads':'no token telemetry','var(--ok)'],
    ['Daily Journals',String(journals.length),rs.length+' repo(s) tracked','var(--blue)'],
    ['Decisions (ADR)',String(decisions.length),activeAdrs+' active / '+(decisions.length-activeAdrs)+' superseded','var(--blue)'],
    ['Open Assumptions',String(assumptions),bugs.length+' bug postmortem(s)',assumptions?'var(--bad)':'var(--ok)']
  ];
  var wrap=document.getElementById('kpis');wrap.textContent='';
  cards.forEach(function(c){
    var k=el('div','card kpi');k.style.setProperty('--k',c[3]);
    k.append(el('div','kpi-l',c[0]),el('div','kpi-v mono',c[1]),el('div','kpi-n',c[2]));
    wrap.append(k);
  });
}

function renderTabs(){
  var tabs=[
    ['overview','Command'],
    ['usage','AI Usage & Cost'],
    ['journals','Journals'],
    ['decisions','Decisions (ADR)'],
    ['bugs','Bugs'],
    ['plan','Plan & Glossary']
  ];
  var box=document.getElementById('tabs');box.textContent='';
  tabs.forEach(function(t){
    var b=el('button','tab'+(state.tab===t[0]?' on':''),t[1]);b.type='button';
    b.onclick=function(){state.tab=t[0];state.selectedId='';renderBody();renderTabs();};
    box.append(b);
  });
}

function renderSpendBars(container, rows, daysCount){
  var map={};
  rows.forEach(function(r){
    if(!map[r.d])map[r.d]={cc:0,agy:0,calls:0};
    if(r.ag==='Claude Code')map[r.d].cc+=r.usd||0;
    else map[r.d].agy+=r.usd||0;
    map[r.d].calls+=r.c||0;
  });
  var days=Object.keys(map).sort();
  if(daysCount>0&&days.length>daysCount)days=days.slice(-daysCount);
  if(!days.length){
    container.append(el('div','sub','No usage logs recorded in this scope yet.'));
    return;
  }
  var maxV=Math.max.apply(null,days.map(function(d){return map[d].cc+map[d].agy;}))||1;
  var NS='http://www.w3.org/2000/svg';
  var W=640,H=168,padL=36,padR=10,padT=10,padB=24,plotW=W-padL-padR,plotH=H-padT-padB;
  var svg=document.createElementNS(NS,'svg');
  svg.setAttribute('viewBox','0 0 '+W+' '+H);
  svg.style.width='100%';svg.style.height='auto';svg.style.display='block';
  var step=plotW/days.length,bw=Math.max(4,Math.min(26,step*0.66));

  [0,0.5,1].forEach(function(frac){
    var y=padT+plotH*(1-frac);
    var ln=document.createElementNS(NS,'line');
    ln.setAttribute('x1',String(padL));ln.setAttribute('x2',String(W-padR));
    ln.setAttribute('y1',String(y));ln.setAttribute('y2',String(y));
    ln.setAttribute('stroke','var(--line)');ln.setAttribute('stroke-dasharray','2 3');
    svg.appendChild(ln);
    var tx=document.createElementNS(NS,'text');
    tx.setAttribute('x','2');tx.setAttribute('y',String(y+3));
    tx.setAttribute('fill','var(--faint)');tx.setAttribute('font-size','9.5');tx.setAttribute('font-family','JetBrains Mono, monospace');
    tx.textContent='$'+(maxV*frac).toFixed(maxV*frac>=10?0:1);
    svg.appendChild(tx);
  });

  days.forEach(function(d,i){
    var row=map[d],tot=row.cc+row.agy;
    var x=padL+i*step+(step-bw)/2;
    var hTot=(tot/maxV)*plotH,hCc=(row.cc/maxV)*plotH,hAgy=(row.agy/maxV)*plotH;
    var yBase=padT+plotH;
    var g=document.createElementNS(NS,'g');
    if(hCc>0){
      var r1=document.createElementNS(NS,'rect');
      r1.setAttribute('x',String(x));r1.setAttribute('y',String(yBase-hCc));
      r1.setAttribute('width',String(bw));r1.setAttribute('height',String(Math.max(1,hCc)));
      r1.setAttribute('rx','2');r1.setAttribute('fill','var(--ok)');
      g.appendChild(r1);
    }
    if(hAgy>0){
      var r2=document.createElementNS(NS,'rect');
      r2.setAttribute('x',String(x));r2.setAttribute('y',String(yBase-hCc-hAgy));
      r2.setAttribute('width',String(bw));r2.setAttribute('height',String(Math.max(1,hAgy)));
      r2.setAttribute('rx','2');r2.setAttribute('fill','var(--blue)');
      g.appendChild(r2);
    }
    var hit=document.createElementNS(NS,'rect');
    hit.setAttribute('x',String(padL+i*step));hit.setAttribute('y',String(padT));
    hit.setAttribute('width',String(step));hit.setAttribute('height',String(plotH));
    hit.setAttribute('fill','transparent');
    hit.addEventListener('mousemove',function(ev){
      showTip(ev,'<strong>'+d+'</strong><br>Total: '+fmtUsd(tot)+' ('+fmtNum(row.calls)+' calls)<br>Claude: '+fmtUsd(row.cc)+' | AGY: '+fmtUsd(row.agy));
    });
    hit.addEventListener('mouseleave',hideTip);
    g.appendChild(hit);
    svg.appendChild(g);

    if(days.length<=16||i===0||i===days.length-1||i%Math.ceil(days.length/6)===0){
      var lbl=document.createElementNS(NS,'text');
      lbl.setAttribute('x',String(x+bw/2));lbl.setAttribute('y',String(H-6));
      lbl.setAttribute('text-anchor','middle');lbl.setAttribute('fill','var(--faint)');
      lbl.setAttribute('font-size','9.5');lbl.setAttribute('font-family','JetBrains Mono, monospace');
      lbl.textContent=d.slice(5);
      svg.appendChild(lbl);
    }
  });
  container.append(svg);
}

function renderCombinedHeatmap(container){
  var jMap={},uMap={};
  allItems('journals').forEach(function(j){jMap[j.date]=(jMap[j.date]||0)+1;});
  usageRowsForProject(state.repo).forEach(function(r){uMap[r.d]=(uMap[r.d]||0)+(r.usd||0);});
  var now=new Date(D.generatedAt),dayMs=86400000,NS='http://www.w3.org/2000/svg';
  var svg=document.createElementNS(NS,'svg');
  svg.setAttribute('viewBox','0 0 244 136');
  svg.style.width='100%';svg.style.height='auto';svg.style.display='block';
  for(var i=83;i>=0;i--){
    var d=new Date(now.getTime()-i*dayMs);
    var key=d.toISOString().slice(0,10);
    var col=Math.floor((83-i)/7),row=(83-i)%7;
    var r=document.createElementNS(NS,'rect');
    r.setAttribute('x',String(col*20+4));r.setAttribute('y',String(row*18+4));
    r.setAttribute('width','15');r.setAttribute('height','14');r.setAttribute('rx','3.5');
    var jc=jMap[key]||0,uc=uMap[key]||0;
    var fill='var(--empty)';
    if(jc>0&&uc>0)fill='#e8a849';
    else if(jc>0)fill='#38d39f';
    else if(uc>=5)fill='#5b8cff';
    else if(uc>0)fill='rgba(91,140,255,.45)';
    r.setAttribute('fill',fill);
    (function(k,jCnt,uAmt){
      r.addEventListener('mousemove',function(ev){
        showTip(ev,'<strong>'+k+'</strong><br>Journals: '+jCnt+' | AI Spend: '+fmtUsd(uAmt));
      });
      r.addEventListener('mouseleave',hideTip);
    })(key,jc,uc);
    svg.appendChild(r);
  }
  container.append(svg);
  var leg=el('div','repo-meta');
  leg.innerHTML='<span><span class="dot" style="display:inline-block;--c:#e8a849"></span> Journal + AI</span><span><span class="dot" style="display:inline-block;--c:#38d39f"></span> Journal only</span><span><span class="dot" style="display:inline-block;--c:#5b8cff"></span> AI spend only</span>';
  container.append(leg);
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
  if(!filtered.length){list.append(el('div','sub','Nothing matches current filter.'));}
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
  right.innerHTML=active?mdToHtml(active.raw):'<p class="sub">Select a record to inspect its Markdown source.</p>';
  g.append(left,right);
  return g;
}

function renderUsageTab(body){
  if(!D.usage){
    var p=el('div','card panel');
    p.append(el('h2','','AI Usage & Cost'),el('p','sub','Usage collector data is not present in this snapshot. Generate without --no-usage or open http://localhost:3847.'));
    body.append(p);return;
  }
  var topBar=el('div','panel-head');
  var segA=el('div','seg');
  [['ALL','All Agents'],['CC','Claude Code'],['AGY','Antigravity']].forEach(function(x){
    var b=el('button','',x[1]);b.type='button';if(state.agent===x[0])b.className='on';
    b.onclick=function(){state.agent=x[0];renderBody();};
    segA.append(b);
  });
  var segR=el('div','seg');
  [['7D','Last 7d'],['30D','Last 30d'],['ALL','All time']].forEach(function(x){
    var b=el('button','',x[1]);b.type='button';if(state.range===x[0])b.className='on';
    b.onclick=function(){state.range=x[0];renderBody();};
    segR.append(b);
  });
  topBar.append(segA,segR);
  body.append(topBar);

  var rows=filterUsageRows(usageRowsForProject(state.repo));
  var whoRows=filterUsageRows(usageRowsForProject(state.repo,D.usage.whoRows));

  var gTop=el('div','grid2');gTop.style.marginBottom='14px';
  var cChart=el('div','card panel');
  cChart.append(el('h2','','Daily API-Equivalent Spend (Claude Code emerald vs Antigravity cobalt)'));
  renderSpendBars(cChart,rows,0);

  var cSplit=el('div','card panel');
  cSplit.append(el('h2','','Execution Split & Token Mix'));
  var mainUsd=0,subUsd=0,mainCalls=0,subCalls=0;
  whoRows.forEach(function(r){
    if(r.who==='Sub-agents'){subUsd+=r.usd||0;subCalls+=r.c||0;}
    else{mainUsd+=r.usd||0;mainCalls+=r.c||0;}
  });
  var totWho=mainUsd+subUsd;
  var mainPct=totWho>0?Math.round((mainUsd/totWho)*100):100;
  var bar=el('div','split-bar');
  bar.innerHTML='<div style="width:'+mainPct+'%;background:var(--ok)"></div><div style="width:'+(100-mainPct)+'%;background:var(--amber)"></div>';
  var tot=sumRows(rows);
  cSplit.append(
    el('div','sub','Main chat: '+fmtUsd(mainUsd)+' ('+fmtNum(mainCalls)+' calls) · Sub-agents: '+fmtUsd(subUsd)+' ('+fmtNum(subCalls)+' calls)'),
    bar,
    el('div','sub','Input '+fmtTok(tot.inTok)+' · Output '+fmtTok(tot.outTok)+' · Cache Read '+fmtTok(tot.cr)+' · Cache Write '+fmtTok(tot.cw))
  );
  gTop.append(cChart,cSplit);
  body.append(gTop);

  var gTbl=el('div','grid-eq');
  var trackedSet={};(D.repos||[]).forEach(function(r){trackedSet[r.name.toLowerCase()]=true;});

  var allMachineRows=filterUsageRows(D.usage.rows);
  var byProj={};
  allMachineRows.forEach(function(r){
    var k=r.p||'unknown';
    if(!byProj[k])byProj[k]={k:k,calls:0,usd:0,tok:0};
    byProj[k].calls+=r.c||0;byProj[k].usd+=r.usd||0;byProj[k].tok+=(r.in||0)+(r.out||0)+(r.cr||0);
  });
  var projList=Object.values(byProj).sort(function(a,b){return b.usd-a.usd;}).slice(0,15);
  var pCard=el('div','card panel');
  pCard.append(el('h2','','Projects by Spend (Machine-Wide, '+projList.length+' shown)'));
  var pTbl='<table class="tbl"><thead><tr><th>Project</th><th class="num">Calls</th><th class="num">Tokens</th><th class="num">API Eq.</th></tr></thead><tbody>'
    +projList.map(function(p){
      var mark=trackedSet[p.k.toLowerCase()]?' <span class="pill ok">Brain</span>':'';
      return '<tr><td>'+esc(p.k)+mark+'</td><td class="num">'+fmtNum(p.calls)+'</td><td class="num">'+fmtTok(p.tok)+'</td><td class="num">'+fmtUsd(p.usd)+'</td></tr>';
    }).join('')+'</tbody></table>';
  pCard.insertAdjacentHTML('beforeend',pTbl);

  var byModel={};
  rows.forEach(function(r){
    var k=r.m||'unknown';
    if(!byModel[k])byModel[k]={k:k,ag:r.ag,calls:0,usd:0,tok:0};
    byModel[k].calls+=r.c||0;byModel[k].usd+=r.usd||0;byModel[k].tok+=(r.in||0)+(r.out||0)+(r.cr||0);
  });
  var modList=Object.values(byModel).sort(function(a,b){return b.usd-a.usd;});
  var mCard=el('div','card panel');
  mCard.append(el('h2','','Models in Scope ('+modList.length+')'));
  var mTbl='<table class="tbl"><thead><tr><th>Model</th><th class="num">Calls</th><th class="num">Tokens</th><th class="num">API Eq.</th></tr></thead><tbody>'
    +modList.map(function(m){
      return '<tr><td>'+esc(m.k)+'</td><td class="num">'+fmtNum(m.calls)+'</td><td class="num">'+fmtTok(m.tok)+'</td><td class="num">'+fmtUsd(m.usd)+'</td></tr>';
    }).join('')+'</tbody></table>';
  mCard.insertAdjacentHTML('beforeend',mTbl);

  gTbl.append(pCard,mCard);
  body.append(gTbl);
  body.append(el('div','caveat','Note: Dollar figures reflect public API list prices (Claude + Gemini) for workload comparison; on flat subscriptions you pay your plan fee.'));
}

function renderBody(){
  var body=document.getElementById('body');body.textContent='';
  if(state.tab==='overview'){
    var g=el('div','grid2');
    var left=el('div','card panel');
    left.append(el('h2','','Workspace Memory & Spend Matrix'));
    scopedRepos().forEach(function(r){
      var box=el('div','repo-card');
      var top=el('div','row-top');
      var uSum=D.usage?sumRows(usageRowsForProject(r.name)):null;
      var costBadge=uSum&&uSum.calls>0?fmtUsd(uSum.usd)+' · '+fmtNum(uSum.calls)+' calls':'$0.00';
      top.append(el('strong','',r.name),el('span','pill warn mono',costBadge));
      var meta=el('div','repo-meta');
      meta.innerHTML=''
        +'<span class="pill '+(r.status.assumptions.length?'bad':'ok')+'">Assumptions: '+r.status.assumptions.length+'</span>'
        +'<span class="pill blue">Journals: '+r.journals.length+'</span>'
        +'<span class="pill">ADRs: '+r.decisions.length+'</span>'
        +'<span class="pill">'+(r.git.isGit?r.git.commits+' commits (last '+r.git.lastCommit+')':'local workspace')+'</span>';
      box.append(top,meta);
      if(r.status.phase){box.append(el('div','sub',r.status.phase));}
      left.append(box);
    });

    var rightCol=el('div','list');
    var cSpark=el('div','card panel');
    cSpark.append(el('h2','','14-Day Spend Pulse'));
    if(D.usage)renderSpendBars(cSpark,usageRowsForProject(state.repo),14);
    else cSpark.append(el('div','sub','Usage disabled in this snapshot.'));

    var cHeat=el('div','card panel');
    cHeat.append(el('h2','','12-Week Memory & AI Cadence'));
    renderCombinedHeatmap(cHeat);

    rightCol.append(cSpark,cHeat);
    g.append(left,rightCol);
    body.append(g);
    return;
  }
  if(state.tab==='usage'){renderUsageTab(body);return;}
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
        if(d.exists)items.push({_repo:r.name,id:k,raw:d.raw,meta:'open:'+d.counts.open+' done:'+d.counts.done,badge:[d.counts.open+' items',d.counts.open?'warn':'ok']});
      });
      if(r.glossary.exists)items.push({_repo:r.name,id:'GLOSSARY.md',raw:r.glossary.raw,meta:r.glossary.terms+' terms',badge:[r.glossary.terms+' terms','blue']});
    });
    body.append(renderListReader(items,function(x){return x.id;},function(x){return x.meta;},function(x){return x.badge;}));
  }
}

function render(){
  renderSidebar();
  var title=state.repo==='__all__'?'All Repositories':state.repo;
  document.getElementById('title').textContent=title+' — Command Center';
  document.getElementById('sub').textContent='Updated '+String(D.generatedAt||'').slice(0,19).replace('T',' ')+' UTC · Project Brain + AI Usage';
  renderTelemetryBar();
  renderKpis();
  renderTabs();
  renderBody();
}

document.getElementById('q').addEventListener('input',function(e){state.q=e.target.value;if(state.tab!=='overview'&&state.tab!=='usage')renderBody();else{state.tab='journals';renderTabs();renderBody();}});
document.getElementById('theme').addEventListener('click',function(){
  var cur=document.documentElement.getAttribute('data-theme')==='light'?'dark':'light';
  document.documentElement.setAttribute('data-theme',cur);
});

if(IS_LIVE&&typeof EventSource!=='undefined'){
  try{
    var es=new EventSource('/events');
    es.addEventListener('brain',function(ev){
      try{
        var next=JSON.parse(ev.data);
        if(next&&next.repos){D=next;render();}
      }catch{}
    });
  }catch{}
}
render();
})();`;

function buildHtml(payload, { live = false } = {}) {
  const safeJson = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${live ? 'Command Center (LIVE)' : 'Command Center'} — Project Brain + AI Usage</title>
<style>${CSS}</style>
</head>
<body data-live="${live ? '1' : '0'}">
<div class="app">
  <aside class="side">
    <div class="brand">
      <div class="brand-l"><span class="brand-mark"></span>command center</div>
      <span class="live-pill ${live ? 'on' : 'off'}" id="live-pill">${live ? '<span class="live-dot"></span>LIVE SSE' : 'SNAPSHOT'}</span>
    </div>
    <div class="side-label">Repositories</div>
    <nav id="repos"></nav>
    <div class="side-links" id="side-links" style="display:${live ? 'flex' : 'none'}">
      <div class="side-label" style="padding:2px 4px">Telemetry Views</div>
      <a class="side-link" href="/usage"><span>Streamgraph &amp; Heatmap</span><span class="mono">/usage</span></a>
      <a class="side-link" href="/?mini=1"><span>Compact Strip</span><span class="mono">?mini=1</span></a>
    </div>
    <div class="side-foot">
      <span>Zero-dep local viewer</span>
      <button type="button" class="btn" id="theme">Theme</button>
    </div>
  </aside>
  <main>
    <div class="telem" id="telem"></div>
    <div class="top">
      <div><h1 id="title"></h1><div class="sub" id="sub"></div></div>
      <input class="search" id="q" type="search" placeholder="Search journals, ADRs, bugs, plan...">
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
  (async () => {
    const { repos, out, noUsage } = parseArgs(process.argv.slice(2));
    const scannedRepos = scanRepos(repos);
    const usage = noUsage ? null : await loadUsageData();
    const data = { generatedAt: new Date().toISOString(), repos: scannedRepos, usage };
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buildHtml(data, { live: false }), 'utf8');
    console.log(`project-brain-board: scanned ${data.repos.length} repo(s) -> ${out} (usage=${usage ? 'included' : 'disabled'})`);
  })();
}

module.exports = { scanRepo, scanRepos, buildHtml, parseArgs, loadUsageData };
