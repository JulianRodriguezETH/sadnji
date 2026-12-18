// The little this app reads from GitHub. No account, no token, nothing sent but
// the name of the repository or the words being searched.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://api.github.com'; export const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export class GitHub {
  constructor(file, get = fetch) { this.file = file; this.get = get; }
  async ask(url, accept = 'application/vnd.github+json') {
    const r = await this.get(`${API}${url}`, { headers: { accept, 'user-agent': 'sadnjiqnd' }, signal: AbortSignal.timeout(8000) }).catch(() => { throw new Error('Could not reach GitHub. Check your connection.'); });
    if (r.status === 403 || r.status === 429) throw new Error('GitHub asks to wait a while before more requests.'); if (r.status === 404) throw new Error('GitHub has no public project with that name.'); if (!r.ok) throw new Error('GitHub did not answer.'); return r;
  }
  static small = (j) => ({ repo: j.full_name, name: j.name, does: String(j.description ?? '').slice(0, 160), stars: j.stargazers_count, license: j.license?.spdx_id === 'NOASSERTION' ? '' : j.license?.spdx_id ?? '', pushed: j.pushed_at, archived: !!j.archived });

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

  /** The README, without badges and markup, cut to what an agent needs to get started. */
  async readme(repo) {
    if (!REPO.test(repo)) throw new Error('Bad project name'); const t = await (await this.ask(`/repos/${repo}/readme`, 'application/vnd.github.raw+json')).text(); return trim(t);
  }
}
export function trim(t, max = 6000) {
  t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/<\/?[a-z][^>]*>/gi, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > max ? `${t.slice(0, max)}\n[README cut here]` : t;
}
/** The first real paragraph of a README: what the project says it is. */
export const intro = (t) => (t.split(/\n\s*\n/).map((p) => p.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim()).find((p) => p.length > 70 && !/^(#|[-+|=]|\d+\.|```|<)/.test(p)) ?? '').slice(0, 420);
