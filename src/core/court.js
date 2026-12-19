// When no mix passes every test, the tests themselves disagree. Both agents rule on
// each point without knowing who wrote it, and the ruling decides which tests count.
import { around } from './clash.js';

const CLASS = { TASK: 3, PROJECT: 2, SENSE: 1 };
export const idOf = (p) => `${p.judge}|${p.file}|${p.name}`;

/** The clashes as one flat list. Only tests we can read by name can be ruled on. */
export const points = (clash) => clash.flatMap((x) => x.fails.map((f) => ({ judge: x.judge, who: x.who, name: f.name, file: f.file, code: f.code }))).map((p) => ({ ...p, id: idOf(p) }));

/** Reads "POINT 2: DROP | TASK | why". The last word on each point counts. */
export function votes(text, n) {
  const out = []; for (const m of String(text).matchAll(/^\W*POINT\s+(\d+)\W*?:\W*(KEEP|DROP)\W*\|\W*(TASK|PROJECT|SENSE)\W*\|\s*(.+)$/gim)) { const i = Number(m[1]) - 1; if (i >= 0 && i < n) out[i] = { keep: m[2].toUpperCase() === 'KEEP', on: m[3].toLowerCase(), why: m[4].replace(/[*_`]+$/g, '').trim().slice(0, 240) }; }
  return out;
}

/** Adds up the votes. What the task says weighs more than what the project does, and that more than taste. keep is null on a tie. */
export function decide(pts, ballots, forced = {}) {
  return pts.map((p, i) => {
    if (Object.hasOwn(forced, p.id)) return { ...p, keep: !!forced[p.id], why: 'Your decision.', by: 'you' };
    const v = ballots.map((b) => b[i]).filter(Boolean); const sum = v.reduce((s, x) => s + (x.keep ? 1 : -1) * CLASS[x.on.toUpperCase()], 0); if (!v.length || !sum) return { ...p, keep: null, why: '', by: 'mix' };
    const keep = sum > 0; const best = v.filter((x) => x.keep === keep).sort((a, b) => CLASS[b.on.toUpperCase()] - CLASS[a.on.toUpperCase()])[0]; return { ...p, keep, why: plain(best.why, pts), on: best.on, by: v.length > 1 && v.every((x) => x.keep === keep) ? 'both' : 'one' };
  });
}

/** "It clashes with point 3" means nothing to whoever reads it later, so the number becomes the name of the test. */
const plain = (why, pts) => why.replace(/\b(?:points?|puntos?)\s+#?\d+(?:(?:\s*,\s*|\s+)(?:(?:and|y|e|or|o)\s+)?#?\d+)*/gi, (m) => m.replace(/^\D+/, '').replace(/#?(\d+)/g, (x, n) => (pts[n - 1] ? `"${pts[n - 1].name}"` : x)));

/** What a project learns: one line per test, with what it checks. A name that won and lost keeps the winner, and what nobody voted on is left out. */
export function lessons(ruled) {
  const told = ruled.filter((p) => p.by !== 'mix'); const won = new Set(ruled.filter((p) => p.keep).map((p) => p.name));
  return told.filter((p) => p.keep || !won.has(p.name)).map((p) => { const line = String(p.code ?? '').split('\n').find((l) => /\b(assert|expect)|\.(Error|Fatal)/.test(l))?.trim().replace(/^(?:test|it)\(.*?=>\s*/, '') ?? ''; return `${p.keep ? 'Yes' : 'No'}: ${p.name}. ${p.why}`.slice(0, 240) + (line ? ` [${line.slice(0, 120)}]` : ''); });
}
const about = (l) => l.replace(/^(Yes|No): /, '').split('. ')[0];
/** New decisions take the place of older ones about the same test. */
export const learn = (old, fresh) => { const now = new Set(fresh.map(about)); return [...old.filter((l) => !now.has(about(l))), ...fresh].slice(-30); };

/** The names of the tests a file holds. */
export const names = (text) => [...String(text).matchAll(/\b(?:test|it)(?:\.\w+)?\(\s*(['"`])((?:\\.|(?!\1).)+)\1|^\s*(?:async )?def (test_\w+)|^func (Test\w+)/gm)].map((m) => (m[2] ?? m[3] ?? m[4]).replace(/\\(.)/g, '$1'));

/** The file without one test, or null when its limits are not clear. */
export function without(text, name) {
  const last = name.split(/ > |::/).pop().replace(/\[.*\]$/, ''); const lines = text.split('\n'); const hits = lines.flatMap((l, i) => (names(l).includes(last) ? [i] : [])); if (hits.length !== 1) return null; let at = hits[0];
  const pad = lines[at].match(/^\s*/)[0]; const py = /^\s*(async )?def /.test(lines[at]); let end = at + 1;
  if (py) { while (end < lines.length && (!lines[end].trim() || lines[end].match(/^\s*/)[0].length > pad.length)) end++; while (at > 0 && lines[at - 1].startsWith(`${pad}@`)) at--; }
  else if (!/[)}];?\s*$/.test(lines[at]) || /[{(]\s*$/.test(lines[at])) { while (end < lines.length && !(lines[end].startsWith(`${pad}}`) || lines[end].startsWith(`${pad})`))) { if (lines[end].trim() && lines[end].match(/^\s*/)[0].length <= pad.length) return null; end++; } if (end >= lines.length) return null; end++; }
  return [...lines.slice(0, at), ...lines.slice(end)].join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Where the second version of a test file goes when both agents used the same name. null: this kind of file cannot have two. */
export function beside(file) { const m = file.match(/^(.*?)((?:[._-](?:test|spec))?\.(?:[mc]?[jt]sx?))$/); if (m && m[1] && !m[1].endsWith('/')) return `${m[1]}.2${m[2]}`; const p = file.match(/^(.*\/)?(test_\w+|\w+_test)\.py$/); if (p) return `${p[1] ?? ''}${p[2].startsWith('test_') ? `${p[2]}_2` : `test_2_${p[2]}`}.py`; return null; }

const flat = (s) => s.replace(/\s+/g, ' ').trim();
/** Which tests that had to stay are gone or were changed. */
export function touched(before, after, pts) {
  const dropped = new Set(pts.filter((p) => p.keep === false).map((p) => p.name.split(/ > |::/).pop())); const now = new Set(after.flatMap(names)); const all = after.join('\n');
  const gone = [...new Set(before.flatMap(names))].filter((n) => !dropped.has(n) && !now.has(n));
  const changed = pts.filter((p) => p.keep !== false && p.code && !flat(all).includes(flat(p.code))).map((p) => p.name); return [...new Set([...gone, ...changed])];
}
export { around };
