// Model names and colours shared by the summary and the detail page. Warm = Claude, blue = Gemini.
export const NAMES = { 'antigravity-unknown': 'Antigravity ?' };
// effort levels and routing names are one model for the reader
export const fam = (m) => (/^gemini-(4-)?hydrogen|^gemini-4-hydrogen/.test(m) ? 'Gemini 4 Hydrogen' : /neon/.test(m) ? 'Gemini 4 Neon' : /helium/.test(m) ? 'Gemini Helium' : pretty(m.replace(/^(claude-.+?)-(?:thinking|low|medium|high|xhigh|max)$/, '$1')));
export const COLORS = [[/Opus 5\.6/, '#c81e0a'], [/Opus 5\.5/, '#ff4d1c'], [/Opus/, '#ff9a76'], [/Sonnet 5\.6/, '#ff9200'], [/Sonnet/, '#ffbe1a'], [/Fable/, '#ff6fa8'], [/Haiku/, '#ffe08a'], [/Neon/, '#1747ff'], [/Hydrogen/, '#2d9cff'], [/Helium/, '#7fd0ff'], [/Gemini/, '#0b2a8f']];
export const color = (f) => (COLORS.find(([x]) => x.test(f)) || [0, '#8d9298'])[1];
export const order = (f) => (COLORS.findIndex(([x]) => x.test(f)) + 99) % 99;
export const pretty = (m) => NAMES[m] || m.replace(/(\d)-(\d)(?=-|$)/g, '$1.$2').split('-').map((w) => (/^(claude|gemini|opus|sonnet|haiku|fable|neon|hydrogen|carbon|argon|helium|flash|pro|lite)$/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
