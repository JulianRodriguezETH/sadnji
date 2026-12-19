// The little this app reads from GitHub. No account, no token, nothing sent but
// the name of the repository or the words being searched.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://api.github.com'; export const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export class GitHub {
  constructor(file, get = fetch) { this.file = file; this.get = get; }
  async ask(url, accept = 'application/vnd.github+json') {
    const r = await this.get(`${API}${url}`, { headers: { accept, 'user-agent': 'sadnji' }, signal: AbortSignal.timeout(8000) }).catch(() => { throw new Error('Could not reach GitHub. Check your connection.'); });
    if (r.status === 403 || r.status === 429) throw new Error('GitHub asks to wait a while before more requests.'); if (r.status === 404) throw new Error('GitHub has no public project with that name.'); if (!r.ok) throw new Error('GitHub did not answer.'); return r;
  }
  static small = (j) => ({ repo: j.full_name, name: j.name, does: clip(plain(String(j.description ?? '')), 300), stars: j.stargazers_count, license: j.license?.spdx_id === 'NOASSERTION' ? '' : j.license?.spdx_id ?? '', pushed: j.pushed_at, archived: !!j.archived });

  /** Current numbers for the list, at most every ten minutes, plus the projects that are climbing. Keeps nine days of history for the weekly growth. */
  async refresh(repos, now = Date.now()) {
    let db; try { db = JSON.parse(await readFile(this.file, 'utf8')); } catch { db = {}; } db.days ??= {}; db.info ??= {}; db.rising ??= [];
    if (!(now - db.at < 6e5)) {
      const got = new Map(); const take = (j) => { for (const x of j.items ?? []) got.set(x.full_name.toLowerCase(), GitHub.small(x)); return (j.items ?? []).map(GitHub.small); }; const find = (q, n) => this.ask(`/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=${n}`).then((r) => r.json()).then(take);
      for (let i = 0; i < repos.length; i += 12) await find(repos.slice(i, i + 12).map((r) => `repo:${r}`).join(' '), 12).catch(() => {}); // many projects in one request
      const missing = repos.filter((r) => !got.has(r.toLowerCase())); if (missing.length && db.full !== day(now)) { let ok = 0; await Promise.all(missing.map((r) => this.ask(`/repos/${r}`).then((x) => x.json()).then((x) => { got.set(r.toLowerCase(), GitHub.small(x)); ok++; }).catch(() => {}))); if (ok) db.full = day(now); } // renamed ones, once a day
      if (got.size) {
        for (const r of repos) if (got.has(r.toLowerCase())) db.info[r] = got.get(r.toLowerCase());
        const known = new Set(repos.map((r) => r.toLowerCase())); const up = []; for (const [topic, kind] of [['pentesting', 'pentest'], ['claude-code', 'agents']]) { const l = await find(`topic:${topic} archived:false pushed:>${day(now - 90 * 864e5)}`, 12).catch(() => null); if (l) up.push(...l.filter((x) => !known.has(x.repo.toLowerCase()) && x.stars >= 1e4 && !up.some((u) => u.repo === x.repo)).slice(0, 6).map((x) => ({ ...x, in: kind }))); }
        if (up.length) db.rising = up; db.days[day(now)] = Object.fromEntries([...repos.map((r) => [r, db.info[r]?.stars]), ...db.rising.map((x) => [x.repo, x.stars])].filter((x) => x[1])); db.days = Object.fromEntries(Object.keys(db.days).sort().slice(-9).map((k) => [k, db.days[k]])); db.at = now; await mkdir(path.dirname(this.file), { recursive: true }); await writeFile(this.file, JSON.stringify(db));
      }
    }
    const past = Object.keys(db.days).sort().findLast((k) => k <= day(now - 6 * 864e5)); const week = (r, n) => (past && db.days[past][r] ? n - db.days[past][r] : undefined); // a week of history, or no claim
    return { at: db.at ?? null, info: Object.fromEntries(Object.entries(db.info).map(([r, v]) => [r, { ...v, week: week(r, v.stars) }])), rising: db.rising.map((x) => ({ ...x, week: week(x.repo, x.stars) })) };
  }

  async search(words) { const q = String(words).trim().slice(0, 80); if (!q) return []; const j = await (await this.ask(`/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=12`)).json(); return (j.items ?? []).map(GitHub.small); }

  async raw(repo) { if (!REPO.test(repo)) throw new Error('Bad project name'); return (await this.ask(`/repos/${repo}/readme`, 'application/vnd.github.raw+json')).text(); }
  /** The README, without badges and markup, cut to what an agent needs to get started. */
  async readme(repo) { return trim(await this.raw(repo)); }
}
export function trim(t, max = 6000) {
  t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/<\/?[a-z][^>]*>/gi, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > max ? `${t.slice(0, max)}\n[README cut here]` : t;
}
const ASIDE = /install|example|benchmark|roadmap|priorit|feature|module|quick ?start|getting started|usage|download|requirement|sponsor|news|what'?s new|update|changelog|release|contents|language|translat|licen[cs]e|contribut|star history|communit|support|credit|acknowledg|thanks|testimonial|badge|join|follow/i;
const NOTICE = /^(\[!|\W*(benchmark|official channels|news|update|warning|important|caution|deprecated|sponsor|star |join |follow |read this|translations?|languages?|requires|requirements|prerequisites|install|installation|download|quick ?start|table of contents|community|contribut|trendshift|thanks|we are hiring|looking for|note\b|tip\b|v?\d+\.\d+))/i;
const plain = (t) => t.replace(/&(middot|bull);/gi, '·').replace(/&nbsp;|&emsp;|&ensp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&mdash;/gi, '—').replace(/&ndash;/gi, '–').replace(/\\([^\w\s])/g, '$1').replace(/[*`]|(?<![\w/])_+|_+(?![\w/])/g, '').replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200d|\ufe0f|:[a-z_]+:/gu, '').replace(/\s+/g, ' ').trim();
/** Cut at the end of a sentence, or of a word when the first one is too long. */
export const clip = (t, max = 420) => { if (t.length <= max) return t; const c = t.slice(0, max); const end = Math.max(...['. ', '! ', '? ', '。'].map((x) => c.lastIndexOf(x))); return end > max / 4 ? c.slice(0, end + 1) : `${c.slice(0, Math.max(c.lastIndexOf(' '), max - 30))}…`; };
/** A row of links, a language menu, a command or an address: not a sentence about the project. */
function menu(raw, text) {
  const linked = [...raw.matchAll(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g)].reduce((n, m) => n + plain(m[1]).length, 0); if (linked > text.length * 0.5) return true;
  const parts = text.split(/\s*[|·•∙]\s*|\s+[/–—-]\s+/).filter(Boolean); if (parts.length > 3 && text.length / parts.length < 28) return true; if ((text.match(/\[[^\]]*\]/g) ?? []).length > 2) return true;
  return /^(https?:|\$ |git |npm |npx |pip |brew |curl |docker |sh |bash |go |cargo )/i.test(text) || /https?:\/\/|[→↗]/.test(text);
}
/** What a README says the project is: its first real paragraph, past the badges, language menus, notices and install steps. */
export function intro(t) {
  t = t.replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1.*$/gm, '\n\n').replace(/<(pre|table|details|style|picture|svg)\b[\s\S]*?<\/\1>/gi, '\n\n').replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, x) => `\n\n# ${x.replace(/\s+/g, ' ')}\n\n`)
    .replace(/<img\b[^>]*>/gi, '').replace(/!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])/g, '').replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, (_, x) => `[${x.replace(/<[^>]+>/g, '').replace(/[[\]]/g, '').trim()}](u)`).replace(/<\/(p|div|center|li|ul)>|<(p|div|center|li|ul)\b[^>]*>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\[\]\([^)]*\)/g, '').replace(/^(.+)\n[=-]{3,}[ \t]*$/gm, '\n# $1\n').replace(/^(#{1,6} .*)$/gm, '\n$1\n').replace(/^\[[^\]]+\]:.*$/gm, '');
  let aside = false; let short = ''; let heads = 0; // what it is comes early or not at all
  for (const b of t.split(/\n\s*\n/)) {
    const raw = b.trim(); if (!raw) continue; if (/^#/.test(raw)) { aside = ASIDE.test(raw); if (++heads > 4) break; continue; }
    const quote = /^>/.test(raw); const body = raw.replace(/^>[ \t]?/gm, '').trim(); if (/^([-+*] |\d+[.)] |\||=|---)/.test(body)) continue;
    const text = plain(body.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')); if (NOTICE.test(text) || menu(body, text)) continue;
    const wide = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length; const words = (text.match(/\p{L}{2,}/gu) ?? []).length; if (aside || quote) continue;
    if (wide > 24 || (text.length > 70 && words > 9)) return clip(/:$/.test(text) ? text.replace(/[^.!?]*:$/, '').trim() || text : text); if (!short && words > 4) short = text;
  }
  return short;
}
