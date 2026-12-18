// What the user drops or pastes. Claude and Codex get a copy: they can look at it
// and even write on it, and the original stays as it was.
import { copyFile, mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX = 30 * 1024 * 1024;
const SEEN = /\.(png|jpe?g|gif|webp)$/i; // what both models can look at
const TURN = /\.(heic|heif|tiff?)$/i; // photos that need to be turned into one of those first

/** A name that is safe as a file, as an argument and inside a message. */
export const tidy = (n) => { const b = String(n ?? '').split(/[\\/]/).pop().normalize('NFC').replace(/[^\p{L}\p{N}._ -]+/gu, '-').replace(/\s+/g, ' ').replace(/^[.\s-]+/, '').slice(-80).trim(); return b || 'file'; };

let n = 0;
/** from: { path } for a file of this computer, { name, bytes } for something pasted. */
export async function take(from, { dir, root, turn, pdf }) {
  const at = path.join(dir, `${Date.now().toString(36)}${(++n).toString(36)}`); let src = null; let name; let size;
  if (from.path) {
    const s = await stat(from.path).catch(() => null); if (!s) throw new Error('That file is no longer there.'); if (s.isDirectory()) throw new Error('That is a folder. Drop the files you want them to see.'); if (!s.isFile()) throw new Error('That is not a file.');
    src = await realpath(from.path); name = tidy(from.path); size = s.size;
  } else { name = tidy(from.name); size = from.bytes?.byteLength ?? 0; }
  if (!size) throw new Error(`${name} is empty.`); if (size > MAX) throw new Error(`${name} is too big. The limit is 30 MB.`);
  await mkdir(at, { recursive: true, mode: 0o700 }); let file = path.join(at, name); if (src) await copyFile(src, file); else await writeFile(file, Buffer.from(from.bytes));
  if (TURN.test(name) && turn) { const to = file.replace(TURN, '.jpg'); if (await turn(file, to)) { file = to; name = path.basename(to); } }
  const rel = src && root ? path.relative(await realpath(root), src) : ''; const inside = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : null;
  const paper = pdf && /\.pdf$/i.test(name) ? await pdf(file, at).catch(() => null) : null; // not every model can open a PDF, so its text and pages go along
  return { ...paper, path: file, dir, name, size, image: SEEN.test(name), inside, original: src };
}
