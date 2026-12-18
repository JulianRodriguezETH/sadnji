// Reads a PDF with what the Mac already has, so nothing needs to be installed.
import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const READ = `ObjC.import('PDFKit'); ObjC.import('AppKit');
function run(a) {
  const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])); if (d.isNil() || d.isLocked) return '0';
  const n = Number(d.pageCount); const t = d.string.isNil() ? '' : d.string.js.trim(); if (t) $(t).writeToFileAtomicallyEncodingError(a[1] + '/text.txt', true, 4, null);
  const max = t.length > n * 200 ? 1 : 5;
  for (let i = 0; i < Math.min(n, max); i++) {
    const p = d.pageAtIndex(i); const b = p.boundsForBox(1); const turned = Number(p.rotation) % 180 !== 0; const w = turned ? b.size.height : b.size.width; const h = turned ? b.size.width : b.size.height; const k = 1400 / Math.max(w, h);
    const m = p.thumbnailOfSizeForBox($.NSMakeSize(w * k, h * k), 1); $.NSBitmapImageRep.imageRepWithData(m.TIFFRepresentation).representationUsingTypeProperties(4, $.NSDictionary.dictionary).writeToFileAtomically(a[1] + '/page-' + (i + 1) + '.png', true);
  }
  return String(n);
}`;

export async function pdf(file, dir, run = execFile) {
  const out = await new Promise((ok, no) => { run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', READ, file, dir], { timeout: 25_000 }, (e, o) => (e ? no(e) : ok(String(o).trim()))); });
  const count = Number(out); if (!count) return null; const pages = (await readdir(dir)).filter((x) => /^page-\d\.png$/.test(x)).sort().map((x) => path.join(dir, x)); const words = path.join(dir, 'text.txt');
  return { count, pages, words: await stat(words).then(() => words, () => undefined) };
}
