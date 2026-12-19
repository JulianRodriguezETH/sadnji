import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { appendFile, mkdir, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function git(cwd, ...args) {
  return new Promise((ok, no) => {
    execFile('git', args, { cwd, maxBuffer: 64 << 20, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } }, (e, out, err) =>
      (e ? no(new Error((err || e.message).trim())) : ok(out)));
  });
}

export async function inspect(cwd) {
  let root;
  try { root = (await git(cwd, 'rev-parse', '--show-toplevel')).trim(); } catch (e) {
    const why = await readdir(cwd).then(() => '', (x) => x.code); if (why === 'EPERM' || why === 'EACCES') return { ok: false, error: process.platform === 'darwin' ? 'Your Mac is not letting sadnji read that folder. Allow it in System Settings, Privacy & Security, Files and Folders.' : 'sadnji is not allowed to read that folder.' }; if (why) return { ok: false, error: 'That folder is gone.' };
    if (/ENOENT/.test(e.message)) return { ok: false, error: `Git is not installed.${process.platform === 'darwin' ? ' Type xcode-select --install in a terminal, then open sadnji again.' : ' Get it at git-scm.com.'}` }; if (!/not a git repository/.test(e.message)) return { ok: false, error: e.message.replace(/^fatal: /, '').split('\n')[0] };
    return { ok: false, fresh: true, error: 'This folder has no history yet.' };
  }
  // A repository further up, such as one left in the home folder by accident, is not this project's: opening it would take in everything there.
  const here = await realpath(cwd).catch(() => cwd); const up = await realpath(root).catch(() => root);
  if (up !== here && (wide(up) || !(await git(here, 'ls-files', '.').catch(() => '')).trim())) return { ok: false, fresh: true, error: 'This folder has no history yet.' };
  if (wide(up)) return { ok: false, error: WIDE };
  let head;
  try { head = (await git(root, 'rev-parse', 'HEAD')).trim(); } catch {
    return { ok: false, fresh: true, error: 'This folder has no history yet.' };
  }
  const dirty = (await git(root, 'status', '--porcelain')).split('\n').filter(Boolean).length;
  const branch = (await git(root, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
  return { ok: true, root, head, dirty, branch };
}

const WIDE = 'That folder holds much more than one project. Choose the folder of the project.';
const wide = (dir) => { let h = os.homedir(); try { h = realpathSync(h); } catch { /* as it is */ } return dir === path.parse(dir).root || h === dir || h.startsWith(dir + path.sep) || ['Desktop', 'Documents', 'Downloads', 'Library', 'Applications'].some((x) => path.join(h, x) === dir); };
const SKIP = ['node_modules', '.venv', 'venv', '__pycache__', '.DS_Store', 'Thumbs.db', '.env', '.env.*', '!.env.example', '*.pem', '*.key', '*.p12', 'id_rsa*', 'id_ed25519*']; // what installs again by itself, and what is secret
const HEAVY = 50 << 20;

/** What is in a folder that has no history yet, without reading any file. */
async function survey(root) {
  const heavy = []; let files = 0; const walk = async (dir) => { for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) { if (files > 50_000) return; const p = path.join(dir, e.name); if (e.isDirectory()) { if (!['.git', ...SKIP].includes(e.name)) await walk(p); } else if (e.isFile()) { files++; if ((await stat(p).catch(() => ({ size: 0 }))).size > HEAVY) heavy.push(path.relative(root, p).split(path.sep).join('/')); } } };
  await walk(root); return { files, heavy };
}

/** Keeps secrets and what installs again by itself out of every commit made here. It is a note for this computer, not a change in the project. */
export async function leaveOut(root, heavy = []) {
  const file = path.resolve(root, (await git(root, 'rev-parse', '--git-path', 'info/exclude')).trim()); const mark = '# left out by sadnji'; const had = await readFile(file, 'utf8').catch(() => ''); if (had.includes(mark)) return;
  await mkdir(path.dirname(file), { recursive: true }); await appendFile(file, `\n${mark}\n${[...SKIP, ...heavy.map((f) => `/${f.replace(/[\\*?[\]!# ]/g, '\\$&')}`)].join('\n')}\n`);
}

/** Who signs the commits, when this computer has no name for git yet. */
export const signer = async (root) => ((await git(root, 'config', 'user.email').catch(() => '')).trim() ? [] : ['-c', 'user.name=sadnji', '-c', 'user.email=sadnji@localhost']);

/** Gives a folder its first commit, so agents have a point to start from and to go back to. Adds nothing to the folder itself but .git. */
export async function begin(dir) {
  const root = await realpath(dir); if (wide(root)) throw new Error(WIDE); const { files, heavy } = await survey(root); if (files > 50_000) throw new Error('That folder has more than 50,000 files. Choose the folder of one project.');
  await git(root, 'init', '-q', ...(await stat(path.join(root, '.git')).then(() => [], () => ['-b', 'main']))); await leaveOut(root, heavy);
  await git(root, 'add', '-A'); await git(root, ...await signer(root), 'commit', '-q', '--allow-empty', '--no-verify', '-m', 'First commit'); return { files, heavy };
}

/** An isolated copy of the repo. The user's own folder is never touched. */
export async function addTree(root, head, dir) {
  await mkdir(path.dirname(dir), { recursive: true });
  await git(root, 'worktree', 'add', '--detach', dir, head);
}

export async function diff(dir, head) {
  await git(dir, 'add', '-A');
  const text = await git(dir, 'diff', '--cached', '--no-color', '--no-ext-diff', head);
  const files = (await git(dir, 'diff', '--cached', '--numstat', '--no-ext-diff', head)).split('\n').filter(Boolean).map((l) => {
    const [a, d, ...f] = l.split('\t');
    return { file: f.join('\t'), add: Number(a) || 0, del: Number(d) || 0 };
  });
  return { text, files, add: files.reduce((s, f) => s + f.add, 0), del: files.reduce((s, f) => s + f.del, 0) };
}

/** Names the staged state, so a later diff can start from it. Creates no commit. */
export const writeTree = async (dir) => (await git(dir, 'write-tree')).trim();

/** Saves a lane as a new branch. Merging it stays in the user's hands. */
export async function keep(root, dir, head, branch, message) {
  await git(dir, 'switch', '-c', branch);
  await git(dir, 'add', '-A');
  const staged = (await git(dir, 'diff', '--cached', '--name-only')).trim();
  if (staged) await git(dir, 'commit', '-m', message);
  else if ((await git(dir, 'rev-parse', 'HEAD')).trim() === head) throw new Error('There is nothing to keep.');
  await removeTree(root, dir);
  return branch;
}

export async function removeTree(root, dir) {
  // Only copies are ever deleted. A copy has a .git file that points to the project; a real project has a .git folder.
  const real = async (p) => realpath(p).catch(() => path.resolve(p)); if (await real(dir) === await real(root) || (await stat(path.join(dir, '.git')).catch(() => null))?.isDirectory()) throw new Error('That is a project, not a copy. It was not deleted.');
  try { await git(root, 'worktree', 'remove', '--force', dir); } catch {
    await rm(dir, { recursive: true, force: true });
    await git(root, 'worktree', 'prune').catch(() => {});
  }
}
