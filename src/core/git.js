import { execFile } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

export function git(cwd, ...args) {
  return new Promise((ok, no) => {
    execFile('git', args, { cwd, maxBuffer: 64 << 20, windowsHide: true }, (e, out, err) =>
      (e ? no(new Error((err || e.message).trim())) : ok(out)));
  });
}

export async function inspect(cwd) {
  let root;
  try { root = (await git(cwd, 'rev-parse', '--show-toplevel')).trim(); } catch {
    return { ok: false, error: 'This folder is not a git repository. Run "git init" and make a first commit.' };
  }
  let head;
  try { head = (await git(root, 'rev-parse', 'HEAD')).trim(); } catch {
    return { ok: false, error: 'This repository has no commits yet. Make a first commit.' };
  }
  const dirty = (await git(root, 'status', '--porcelain')).split('\n').filter(Boolean).length;
  const branch = (await git(root, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
  return { ok: true, root, head, dirty, branch };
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
  try { await git(root, 'worktree', 'remove', '--force', dir); } catch {
    await rm(dir, { recursive: true, force: true });
    await git(root, 'worktree', 'prune').catch(() => {});
  }
}
