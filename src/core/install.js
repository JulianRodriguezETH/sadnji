// One click, no questions: installs a project from the shelf. Every command comes
// from tools.js and runs without a shell, so nothing from a page can get in.
import { spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

const win = process.platform === 'win32'; const SKILLS = 'skills@1.11.0';

/** Is this program on the PATH? */
export async function has(bin, env) { for (const d of (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)) for (const e of win ? ['.exe', '.cmd', '.bat', ''] : ['']) { try { await access(path.join(d, bin + e)); return true; } catch { /* next */ } } return false; }

/** Which projects of the shelf are already here. */
export async function present(shelf, env, root) {
  let lock = ''; if (root) lock = await readFile(path.join(root, 'skills-lock.json'), 'utf8').catch(() => ''); let sources = []; try { sources = Object.values(JSON.parse(lock).skills ?? {}).map((s) => String(s.source).toLowerCase()); } catch { /* none yet */ }
  return Object.fromEntries(await Promise.all(shelf.filter((t) => t.get).map(async (t) => [t.id, t.get.skills ? sources.some((s) => s.includes(t.repo.toLowerCase())) : t.mac ? await access(t.mac).then(() => true, () => false) : await has(t.bin, env)])));
}

export async function plan(t, env) {
  const g = t.get ?? {}; const brew = () => has('brew', env); const none = 'Homebrew is needed for this. Get it at brew.sh, then try again.';
  if (g.skills) { if (!(await has('npx', env))) throw new Error('Node is needed for this. Get it at nodejs.org, then try again.'); return [['npx', '--yes', SKILLS, 'add', t.repo, '-p', '-a', 'claude-code', 'codex', '-s', '*', '-y', '--copy', '--audit']]; }
  if (g.npm) { if (!(await has('npm', env))) throw new Error('Node is needed for this. Get it at nodejs.org, then try again.'); return [['npm', 'install', '-g', g.npm]]; }
  if (g.brew) { if (!(await brew())) throw new Error(none); return [['brew', 'install', ...g.brew]]; }
  if (g.pipx) { const ready = await has('pipx', env); if (!ready && !(await brew())) throw new Error(none); return [...(ready ? [] : [['brew', 'install', 'pipx']]), ['pipx', 'install', g.pipx]]; }
  throw new Error('This one has no automatic install. Open it on GitHub.');
}
const clean = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[^\x20-\x7e\u00a0-\u024f]/g, ' ').replace(/\s+/g, ' ').trim();

/** Runs the steps one after another. say(line) gets the last thing each one printed. Returns { done, stop }. */
export function install(t, { env, cwd, say = () => {} }) {
  let child; let stopped = false;
  const step = ([bin, ...args]) => new Promise((ok, no) => {
    child = spawn(bin, args, { cwd, env: { ...env, NONINTERACTIVE: '1', HOMEBREW_NO_ENV_HINTS: '1', HOMEBREW_NO_ASK: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: win, timeout: 20 * 6e4 }); let tail = [];
    const read = (d) => { for (const l of String(d).split(/[\r\n]+/).map(clean)) if (/[a-z0-9]{2}/i.test(l)) { tail = [...tail, l].slice(-8); say(l.slice(0, 160)); } }; child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('error', (e) => no(e)); child.on('close', (code) => (stopped ? no(new Error('Stopped.')) : code === 0 ? ok() : no(new Error(`It did not install. ${tail.findLast((l) => /error|fail|not found|denied/i.test(l)) ?? tail.at(-1) ?? ''}`.trim().slice(0, 300)))));
  });
  const done = plan(t, env).then(async (steps) => { for (const s of steps) { if (stopped) throw new Error('Stopped.'); say(s.slice(0, 2).join(' ')); await step(s); } });
  return { done, stop() { stopped = true; child?.kill(); } };
}

/** The two agents themselves. */
export const AGENTS = { claude: { id: 'claude', name: 'Claude Code', get: { npm: '@anthropic-ai/claude-code' } }, codex: { id: 'codex', name: 'Codex', get: { npm: '@openai/codex' } } };
