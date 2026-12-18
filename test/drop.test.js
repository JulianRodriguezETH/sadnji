import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { take, tidy } from '../src/core/drop.js';
import { command } from '../src/core/adapters.js';
import { together } from '../src/core/prompts.js';
import { pdf } from '../src/core/pdf.js';
import { forShell } from '../src/ui/drop.js';

const box = () => { const d = mkdtempSync(path.join(os.tmpdir(), 'drop-')); const root = path.join(d, 'repo'); mkdirSync(path.join(root, 'img'), { recursive: true }); return { d, root, dir: path.join(d, 'drops') }; };

test('they get a copy, and know when the original is in the project', async () => {
  const { d, root, dir } = box(); const a = path.join(root, 'img', 'Captura de pantalla 1.png'); writeFileSync(a, 'png'); const f = await take({ path: a }, { dir, root });
  assert.equal(f.inside, 'img/Captura de pantalla 1.png'); assert.equal(f.image, true); assert.notEqual(f.path, a); writeFileSync(f.path, 'touched'); assert.equal(readFileSync(a, 'utf8'), 'png');
  const b = path.join(d, 'notes.txt'); writeFileSync(b, 'x'); const g = await take({ path: b }, { dir, root }); assert.equal(g.inside, null); assert.equal(g.image, false);
  const p = await take({ name: 'image.png', bytes: new Uint8Array([1, 2]).buffer }, { dir, root }); assert.equal(readFileSync(p.path).length, 2); assert.equal(p.original, null);
});
test('folders, empty files and odd names', async () => {
  const { root, dir, d } = box(); await assert.rejects(take({ path: root }, { dir }), /folder/); await assert.rejects(take({ name: 'a', bytes: new ArrayBuffer(0) }, { dir }), /empty/); await assert.rejects(take({ path: path.join(d, 'no') }, { dir }), /no longer/);
  assert.equal(tidy('../../etc/passwd'), 'passwd'); assert.equal(tidy('-rf\n$(id),a.png'), 'rf-id-a.png'); assert.equal(tidy('...'), 'file'); assert.equal(tidy('señal.png'), 'señal.png');
  const l = path.join(root, 'l.png'); writeFileSync(path.join(d, 'out.png'), 'x'); symlinkSync(path.join(d, 'out.png'), l); assert.equal((await take({ path: l }, { dir, root })).inside, null);
});
test('phone photos are turned into something both can see', async () => {
  const { d, dir } = box(); const a = path.join(d, 'IMG_1.HEIC'); writeFileSync(a, 'h'); const f = await take({ path: a }, { dir, turn: async (_, to) => { writeFileSync(to, 'j'); return true; } }); assert.equal(f.name, 'IMG_1.jpg'); assert.equal(f.image, true); assert.equal((await take({ path: a }, { dir, turn: async () => false })).image, false);
});
test('each program gets pictures its own way', () => {
  const c = command('claude', { role: 'write', session: 'claude-session-1', dirs: ['/d'], images: ['/d/a.png'] }).args; assert.equal(c[c.indexOf('--add-dir') + 1], '/d'); assert.equal(c[c.indexOf('--add-dir') + 2], '--resume');
  assert.deepEqual(command('codex', { role: 'write', session: 'codex-session-1', images: ['/d/a b.png', '/d/x,y.png'] }).args.slice(-4), ['resume', 'codex-session-1', '--image=/d/a b.png', '-']);
  assert.match(together({ me: 'Claude', other: null, news: [{ who: 'user', text: '', files: [{ path: '/d/a.png', inside: 'img/a.png' }] }] }), /without words[\s\S]*Open it before[\s\S]*- \/d\/a\.png \(a copy of img\/a\.png/);
});
test('a dropped path cannot run anything in a shell', () => { assert.equal(forShell('/a b/$(id);x.png'), '/a\\ b/\\$\\(id\\)\\;x.png'); assert.equal(forShell('/ñ/á.png'), '/ñ/á.png'); assert.equal(forShell('C:\\My Pics\\a.png', true), '"C:\\My Pics\\a.png"'); });
test('a PDF goes with its text and pages', async () => {
  const { d, dir } = box(); const a = path.join(d, 'plan.pdf'); writeFileSync(a, 'p'); const mac = (bin, args, o, done) => { const at = args.at(-1); writeFileSync(path.join(at, 'page-1.png'), 'x'); writeFileSync(path.join(at, 'text.txt'), 'x'); done(null, '12\n'); };
  const f = await take({ path: a }, { dir, pdf: (x, y) => pdf(x, y, mac) }); assert.equal(f.count, 12); assert.equal(f.pages.length, 1); assert.match(together({ me: 'Codex', other: null, news: [{ who: 'user', text: 'x', files: [f] }] }), /plan\.pdf\n  Its text: \S+text\.txt\n  Its first 1 of 12 pages as pictures: \S+page-1\.png/);
  assert.equal((await take({ path: a }, { dir, pdf: async () => { throw new Error('no'); } })).pages, undefined);
});
