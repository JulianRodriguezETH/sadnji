// Every Claude and Codex account on this computer. Each one is a folder: the usual
// .claude and .codex, or others next to them (.claude-work, .codex-b). Only the
// name of the account is read. Keys and tokens are never opened.
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const KEY = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME' };
const SIGNS = { claude: ['.claude.json', '.credentials.json', 'projects', 'settings.json'], codex: ['auth.json', 'config.toml', 'sessions'] };
const there = (p) => stat(p).then(() => true, () => false);
const who = async (file) => { try { return String(JSON.parse(await readFile(file, 'utf8')).oauthAccount?.emailAddress ?? '').slice(0, 80); } catch { return ''; } };

/** All accounts of one agent: [{ id, name, dir, user }]. The usual one comes first and has no dir. */
export async function accounts(agent, env = process.env, home = os.homedir()) {
  const names = (await readdir(home).catch(() => [])).filter((n) => new RegExp(`^\\.${agent}[-_][A-Za-z0-9][A-Za-z0-9_-]{0,30}$`).test(n)).sort(); const out = [{ id: 'default', name: 'main', dir: null, user: agent === 'claude' ? await who(path.join(home, '.claude.json')) : '' }];
  const add = async (id, name, dir) => { if (!out.some((a) => a.dir === dir)) out.push({ id, name, dir, user: agent === 'claude' ? await who(path.join(dir, '.claude.json')) : '' }); };
  const own = env[KEY[agent]]; if (own && path.resolve(own) !== path.join(home, `.${agent}`)) await add(path.basename(own), path.basename(own).replace(/^\.?(claude|codex)[-_]?/, '') || 'shell', path.resolve(own));
  for (const n of names) { const dir = path.join(home, n); for (const s of SIGNS[agent]) if (await there(path.join(dir, s))) { await add(n, n.slice(agent.length + 2), dir); break; } } return out;
}
/** The environment that makes a CLI use the chosen account. */
export function as(env, agent, dir) { const e = { ...env }; if (dir) e[KEY[agent]] = dir; else delete e[KEY[agent]]; return e; }

/** A new, empty place for one more account. The CLI itself asks to sign in. */
export async function create(agent, name, home = os.homedir()) { if (!Object.hasOwn(KEY, agent) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,20}$/.test(name)) throw new Error('Use letters, numbers or dashes.'); const dir = path.join(home, `.${agent}-${name}`); await mkdir(dir, { recursive: true }); return dir; }
