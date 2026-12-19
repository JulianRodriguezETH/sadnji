// Where Claude or Codex is really working. A terminal opens in one folder, but they can go and work in another,
// and the log each CLI keeps says so: the files they change and the folders their commands run in.
import { existsSync, realpathSync } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
/** The project a path belongs to: the closest folder with a git history, never a hidden or system one. */
export function projectOf(p, home = os.homedir()) {
  const h = real(home); let d = path.resolve(p); while (!existsSync(d) && d !== path.dirname(d)) d = path.dirname(d); d = real(d);
  for (; d.startsWith(h + path.sep); d = path.dirname(d)) if (existsSync(path.join(d, '.git'))) { const rest = path.relative(h, d).split(path.sep); return rest.some((x) => x.startsWith('.')) || rest[0] === 'Library' || (rest.length === 1 && ['Desktop', 'Documents', 'Downloads', 'Applications'].includes(rest[0])) ? null : d; }
  return null;
}
/** The folders a command names, or the one it runs in when it names none. */
export function placesIn(cmd, cwd, home = os.homedir()) {
  const out = []; const text = String(cmd).replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\1\b/g, ''); // what it writes inside a file is not a place
  for (const m of text.matchAll(/(?<![\w:./])(?:"((?:~|\$HOME)?\/[^"\n]+)"|'(\/[^'\n]+)'|((?:~|\$HOME)?\/(?:\\.|[^\s"'`;|&()<>\\])+))/g)) { const p = (m[1] ?? m[2] ?? m[3].replace(/\\(.)/g, '$1')).replace(/^(~|\$HOME)(?=\/)/, home); if (p.startsWith(home + path.sep)) out.push(p); }
  for (const m of text.matchAll(/(?:^|[;&|(]\s*)cd\s+(?:"([^"\n]+)"|'([^'\n]+)'|([^\s;&|"'~$/-][^\s;&|]*))/g)) { const p = m[1] ?? m[2] ?? m[3]; if (p && !/^[~$/]/.test(p)) out.push(path.resolve(cwd, p)); }
  return out.length ? out : [cwd];
}
/** One line of a log, as the paths it worked on. Looking at a file is not working there. */
export function worked(m, at) {
  if (m.cwd) at.cwd = m.cwd; if (m.payload?.cwd) at.cwd = m.payload.cwd;
  if (m.type === 'assistant' && Array.isArray(m.message?.content)) return m.message.content.filter((c) => c?.type === 'tool_use').flatMap(({ name, input: i = {} }) => (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name) ? [i.file_path ?? i.notebook_path].filter((x) => typeof x === 'string').map((x) => [path.resolve(at.cwd, x)]) : name === 'Bash' && typeof i.command === 'string' ? [placesIn(i.command, at.cwd)] : []));
  const p = m.type === 'response_item' ? m.payload : null; if (!p) return [];
  if (p.type === 'custom_tool_call' && /^\*\*\* /m.test(p.input ?? '')) return [...p.input.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((x) => [path.resolve(at.cwd, x[1].trim())]);
  if (p.type !== 'function_call') return []; let a; try { a = JSON.parse(p.arguments); } catch { return []; } const c = a.cmd ?? a.command; if (!c) return []; return [placesIn(Array.isArray(c) ? c.at(-1) : c, path.resolve(at.cwd, a.workdir ?? '.'))];
}

/** Follows one terminal. `root` is the project most of its latest work went to. */
export class Where {
  constructor({ agent, cwd, config, id, home = os.homedir(), since = Date.now() }) { Object.assign(this, { agent, cwd, config, id, home, since, at: { cwd }, last: [], root: null, file: null, from: 0, rest: '' }); }
  /** Its log. Starting a conversation over, with /clear, opens another file, so the newest of this terminal counts. */
  async find() {
    const day = (t) => { const d = new Date(t); return [String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')]; };
    const all = path.join(this.config, 'projects'); const slug = (d) => path.join(all, d.replace(/[^a-zA-Z0-9]/g, '-'));
    const dirs = this.agent === 'claude' ? [...new Set([slug(this.cwd), slug(this.at.cwd)])] : [...new Set([this.since, Date.now()].map((t) => path.join(this.config, 'sessions', ...day(t))))]; let best = null;
    for (const d of dirs) for (const n of await readdir(d).catch(() => [])) {
      if (!n.endsWith('.jsonl')) continue; const f = path.join(d, n); const s = await stat(f).catch(() => null); if (!s || s.mtimeMs < this.since - 1000) continue; const own = this.id && n.includes(this.id);
      if (!own && (s.birthtimeMs < this.since - 1000 || this.others?.(n) || !(await this.here(f)))) continue; if (!best || s.mtimeMs > best.t) best = { f, t: s.mtimeMs };
    }
    if (this.agent === 'claude' && this.id && !(best && best.f.includes(this.id)) && this.file && !existsSync(this.file)) for (const d of await readdir(all).catch(() => [])) { const f = path.join(all, d, `${this.id}.jsonl`); const s = await stat(f).catch(() => null); if (s && (!best || s.mtimeMs > best.t)) best = { f, t: s.mtimeMs }; } // /cd takes the log along to the new folder
    return best?.f ?? null;
  }
  async here(f) { if (this.agent === 'claude') return true; const h = await open(f); try { const b = Buffer.alloc(65536); const { bytesRead } = await h.read(b, 0, b.length, 0); return b.toString('utf8', 0, bytesRead).includes(`"cwd":${JSON.stringify(this.cwd)}`); } finally { await h.close(); } }
  async look() {
    const f = await this.find(); if (!f) { if (this.root && !existsSync(this.root)) this.root = null; return this.root; } if (f !== this.file) { const same = this.file && path.basename(f) === path.basename(this.file); this.file = f; if (!same) { this.rest = ''; const s = await stat(f); this.from = s.birthtimeMs < this.since - 1000 ? s.size : 0; } } // what an old conversation did before does not count
    const h = await open(f); let text = ''; try { const { size } = await h.stat(); if (size < this.from) this.from = 0; const n = Math.min(size - this.from, 8e6); if (n > 0) { const b = Buffer.alloc(n); const { bytesRead } = await h.read(b, 0, n, this.from); this.from += bytesRead; text = b.toString('latin1', 0, bytesRead); } } finally { await h.close(); }
    const lines = (this.rest + text).split('\n'); this.rest = lines.pop(); for (const l of lines) { let m; try { m = JSON.parse(Buffer.from(l, 'latin1').toString('utf8')); } catch { continue; } if (!m || typeof m !== 'object') continue; const was = this.at.cwd; const did = worked(m, this.at); if (this.at.cwd !== was) { const to = projectOf(this.at.cwd, this.home); if (to && to !== projectOf(was, this.home)) { this.last = []; this.root = to; } } for (const ps of did) this.add(ps); }
    if (this.root && !existsSync(this.root)) this.root = null; return this.root;
  }
  add(paths) {
    const r = paths.map((p) => projectOf(p, this.home)).find(Boolean); if (!r) return; this.last = [...this.last, r].slice(-8); const n = (x) => this.last.filter((y) => y === x).length;
    if (r !== this.root && n(r) >= (this.root ? 2 : 1) && n(r) > (this.root ? n(this.root) : 0)) this.root = r; // two projects at a time do not make it jump back and forth
  }
}
