// The way out: the folder is where things get built, GitHub is what counts. It looks at where a project
// stands, runs the tests once more, and pushes. It never forces anything.
import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { git } from './git.js';

const win = process.platform === 'win32';
const run = (bin, args, cwd, env, ms = 120_000) => new Promise((ok) => { execFile(bin, args, { cwd, env: { ...env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }, timeout: ms, maxBuffer: 8 << 20, windowsHide: true, shell: win && bin !== 'git' }, (e, out, err) => ok({ ok: !e, missing: e?.code === 'ENOENT', text: `${out}\n${err}`.trim() })); });
const tell = (t) => {
  if (/non-fast-forward|fetch first|\[rejected\]/i.test(t)) return 'GitHub has changes you do not have here. Ask them to bring those in first, then upload again.';
  if (/permission denied|authentication|could not read username|403|access rights/i.test(t)) return 'GitHub did not let you in. Sign in with "gh auth login" in a terminal, then try again.';
  if (/could not resolve host|unable to access|network/i.test(t)) return 'There is no connection to GitHub right now.'; if (/larger than|exceeds GitHub/i.test(t)) return 'One of the files is too big for GitHub. The limit is 100 MB.';
  return t.split('\n').map((l) => l.replace(/^(remote: |error: |fatal: )/, '').trim()).filter((l) => l && !/^(To |hint:)/.test(l))[0]?.slice(0, 240) ?? 'GitHub did not accept it.';
};

/** { branch, remote, web, ahead } of a project. */
export async function standing(root) {
  const q = (...a) => git(root, ...a).then((x) => x.trim(), () => ''); const branch = await q('rev-parse', '--abbrev-ref', 'HEAD'); const all = (await q('remote')).split('\n').filter(Boolean); const name = all.includes('origin') ? 'origin' : all[0] ?? null; if (!name) return { branch, remote: null, web: null, ahead: 0 };
  const url = await q('remote', 'get-url', name); const m = url.match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/); const base = `${name}/${branch}`; const there = await q('rev-parse', '--verify', '-q', `refs/remotes/${base}`);
  return { branch, remote: name, web: m ? `https://github.com/${m[1]}` : null, ahead: Number(await q('rev-list', '--count', there ? `${base}..HEAD` : 'HEAD')) || 0 };
}

/** The project's own test command, in its own folder. */
export function check(root, cmd, env) {
  return new Promise((ok) => {
    const c = spawn(cmd, [], { cwd: root, env: { ...env, CI: '1' }, shell: true, detached: !win, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; const add = (d) => { out = (out + d).slice(-20_000); }; c.stdout.on('data', add); c.stderr.on('data', add);
    const t = setTimeout(() => { add('\nStopped after 5 minutes'); if (win) spawn('taskkill', ['/pid', String(c.pid), '/T', '/F']); else try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } }, 300_000); const end = (code) => { clearTimeout(t); ok({ pass: code === 0, output: out }); }; c.on('error', (e) => { add(e.message); end(1); }); c.on('close', end);
  });
}

export async function push(root, env) {
  const s = await standing(root); if (!s.remote) throw new Error('This project is not on GitHub yet.'); if (s.branch === 'HEAD') throw new Error('This project is not on a branch right now.');
  const r = await run('git', ['push', '-u', s.remote, s.branch], root, env); if (!r.ok) throw new Error(tell(r.text)); return standing(root);
}

/** A new repository on GitHub, private, with what is in the folder. Uses GitHub's own program, already signed in. */
export async function create(root, env) {
  const name = path.basename(root).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'project'; const s = await standing(root); if (s.remote) throw new Error('This project already has a place online.');
  const r = await run('gh', ['repo', 'create', name, '--private', '--source', '.', '--remote', 'origin', '--push'], root, env); if (r.ok) return standing(root);
  if (r.missing) throw new Error('GitHub\'s program is not installed. Get it at cli.github.com, sign in with "gh auth login", then try again.'); if (/already exists/i.test(r.text)) throw new Error(`You already have a repository called ${name} on GitHub. Rename the folder, or connect it yourself.`); throw new Error(/auth login|not logged/i.test(r.text) ? 'Sign in with "gh auth login" in a terminal, then try again.' : tell(r.text));
}
