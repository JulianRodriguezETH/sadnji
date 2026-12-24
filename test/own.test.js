import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Machines } from '../src/core/machines.js';
import { goodMachine, goodPassword, goodUser, memoryFor, runArgs, SETUP, suggest, userData, zone } from '../src/core/own.js';
import { toRaw } from '../src/core/qcow2.js';

const fake = new URL('./fake/', import.meta.url).pathname; const skip = process.platform === 'win32'; // the scripts are for the machine, a Linux: the bash of a Mac is from 2007 and crashes with them
const old = skip || (/version [123]\./.test(execFileSync('bash', ['--version']).toString()) && 'it needs a newer bash'); const dir = mkdtempSync(path.join(os.tmpdir(), 'o-')); const vm = path.join(dir, 'vm'); const home = path.join(dir, 'mac'); let web; let m; const read = (f) => readFileSync(path.join(vm, f), 'utf8'); const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex'); const KEEP = { ...process.env };
/** The disk that both images hold: empty, but for two places. */
const DISK = Buffer.alloc(1 << 20); Buffer.from('warlock '.repeat(400)).copy(DISK, 5000, 0, 3000); for (let i = 0; i < 9000; i++) DISK[700000 + i] = (i * 7 + Math.floor(i / 9)) % 256;

before(async () => {
  if (skip) return; mkdirSync(path.join(vm, 'home'), { recursive: true }); mkdirSync(home); writeFileSync(path.join(vm, 'log'), ''); process.env.FAKE_VM = vm; const w = path.join(dir, 'warlock-src'); mkdirSync(w);
  writeFileSync(path.join(w, 'setup.sh'), '#!/bin/bash\necho "==> 1/2 Desktop"; echo "$*" > "$FAKE_VM/setup-args"; sleep 1.2; echo "==> 2/2 Security"; [ -e "$FAKE_VM/angry" ] && { echo "no space left"; exit 4; }; sleep 0.6\n', { mode: 0o755 }); execFileSync('tar', ['-czf', path.join(dir, 'warlock.tgz'), '-C', dir, 'warlock-src']);
  web = http.createServer((q, r) => { const f = q.url === '/vfkit' ? 'vfkit' : 'zstd.qcow2'; if (process.env.FAKE_CUT && q.url !== '/vfkit') { r.writeHead(200, { 'content-length': 99999 }); r.write('x'); setTimeout(() => r.destroy(), 50); return; } r.end(process.env.FAKE_BAD ? 'something else' : readFileSync(path.join(fake, f))); }); await new Promise((ok) => { web.listen(0, '127.0.0.1', ok); }); const at = `http://127.0.0.1:${web.address().port}`;
  m = new Machines({ home, dir: path.join(dir, 'known'), utm: null, ssh: path.join(fake, 'ssh'), own: { bundle: path.join(dir, 'warlock.tgz'), disk: 4 << 20, room: 1, parts: { runner: { url: `${at}/vfkit`, sum: sum(path.join(fake, 'vfkit')), file: 'vfkit', bytes: 1 }, fedora: { url: `${at}/fedora`, sum: sum(path.join(fake, 'zstd.qcow2')), file: 'fedora.qcow2', bytes: 1 } } } }); m.own.pace = 100;
});
after(async () => { for (const x of m?.own.list() ?? []) await m.own.remove(x.name).catch(() => {}); web?.close(); process.env = KEEP; rmSync(dir, { recursive: true, force: true }); });

test('an image of Fedora becomes a plain disk, the same byte by byte', async () => { for (const k of ['zlib', 'zstd']) { const to = path.join(dir, `${k}.raw`); await toRaw(path.join(fake, `${k}.qcow2`), to, 4 << 20); const got = readFileSync(to); assert.equal(got.length, 4 << 20); assert.ok(got.subarray(0, 1 << 20).equals(DISK), k); assert.ok(got.subarray(1 << 20).every((x) => x === 0)); } await assert.rejects(toRaw(new URL(import.meta.url).pathname, path.join(dir, 'x.raw')), /not a qcow2/); });
test('names, users and passwords', () => {
  for (const bad of ['', 'Ana', 'root', 'umbral', 'a b', 'a:b', '-a', '9a', 'a\nb', 'x'.repeat(40), null]) assert.throws(() => goodUser(bad), undefined, String(bad)); assert.equal(goodUser('ana_2'), 'ana_2'); for (const bad of ['', '..', 'a/b', '.parts', 'a-']) assert.throws(() => goodMachine(bad)); for (const bad of ['', 'short', 'with\nline!!', 'x'.repeat(200), undefined]) assert.throws(() => goodPassword(bad)); assert.equal(goodPassword('ñandú: 100% "ok"'), 'ñandú: 100% "ok"');
  assert.equal(suggest('Julián Andrés'), 'julianandres'); assert.equal(suggest('root'), 'me'); assert.equal(suggest('123'), 'me'); assert.equal(zone('America/Bogota'), 'America/Bogota'); assert.equal(zone('x; reboot'), 'UTC'); assert.equal(zone(undefined) !== '', true); assert.equal(memoryFor(24 * 1024 ** 3), 8192); assert.equal(memoryFor(8 * 1024 ** 3), 3072);
  const a = runArgs('/h/.sadnji/w', { cpus: 4, memory: 4096, mac: '52:54:00:aa:bb:cc' }).join(' '); assert.match(a, /virtio-vsock,port=22,socketURL=\/h\/\.sadnji\/w\/ssh\.sock,connect/); assert.doesNotMatch(a, /tcp:/, 'nothing listens on the network'); assert.doesNotMatch(userData('ana', 'k'), /passwd: [^t]|chpasswd/); execFileSync('bash', ['-n'], { input: SETUP });
});
test('what is not what it should be is thrown away', { skip }, async () => { process.env.FAKE_BAD = '1'; await assert.rejects(m.forge({ name: 'warlock', user: 'ana', password: 'a long one' }), /thrown away/); delete process.env.FAKE_BAD; assert.deepEqual(m.own.list(), []); assert.ok(!existsSync(path.join(home, '.sadnji/.parts/vfkit'))); });
test('a cut download leaves nothing halfway, and a wrong user is said before anything', { skip }, async () => { process.env.FAKE_CUT = '1'; await assert.rejects(m.forge({ name: 'warlock', user: 'ana', password: 'a long one' }), /was cut/); delete process.env.FAKE_CUT; assert.deepEqual(m.own.list(), []); await assert.rejects(m.forge({ name: 'warlock', user: 'root', password: 'a long one' }), /user name/); await assert.rejects(m.forge({ name: 'warlock', user: 'ana', password: 'short' }), /8 characters/); assert.equal(m.own.busy, null); });
test('a Warlock from nothing: stopped halfway, gone on with, and ready', { skip: old, timeout: 60_000 }, async () => {
  writeFileSync(path.join(vm, 'angry'), ''); const steps = new Set(); const pw = 'ñandú: 100% "ok" $x'; await assert.rejects(m.forge({ name: 'warlock', user: 'ana', password: pw }, (s) => steps.add(s.step)), /could not be installed\. no space left/); let s = await m.state(); assert.equal(s.stage, 'halfway'); assert.equal(s.needs, false, 'the password is already in'); assert.equal(read('password'), `${os.userInfo().username}:${pw}\n`); rmSync(path.join(vm, 'angry'));
  await m.forge({ name: 'warlock' }, (x) => steps.add(x.step)); assert.deepEqual([...steps], ['Starting', 'Downloading the runner', 'Downloading Fedora', 'Making the disk', 'Turning it on', 'Your user and your password', 'Sending Warlock', 'Installing Warlock', 'Desktop', 'Security', 'The last touches', 'Ready']); assert.equal(read('setup-args').trim(), '--idioma en');
  s = await m.state(); assert.equal(s.stage, 'ready'); assert.equal(s.user, 'ana'); assert.deepEqual([s.on.name, s.on.own, s.on.status], ['warlock', true, 'started']); assert.match(read('closed'), /cloud-init\.disabled[\s\S]*90-cloud-init-users/, 'the door of the installation is closed'); assert.match(read('log'), /ana@sadnji-warlock/); assert.match(read('log'), /disable --now sshd\.service[\s\S]*--remove-service=ssh/, 'nothing listens on the network'); assert.match(read('log'), /ProxyCommand=\/usr\/bin\/nc -U '.*\/ssh\.sock'/);
  const d = path.join(home, '.sadnji/warlock'); assert.ok(statSync(path.join(d, 'disk.raw')).size === 4 << 20); assert.equal(statSync(d).mode & 0o77, 0); execFileSync('sh', ['-c', `! grep -rqa '100% "ok"' "${home}"`]); await assert.rejects(m.forge({ name: 'warlock', user: 'ana', password: pw }), /already a machine/);
});
test('it turns off, on, comes back when it hangs, and is removed', { skip: old, timeout: 30_000 }, async () => {
  await m.power(false); for (let i = 0; i < 50 && m.own.alive('warlock'); i++) await new Promise((r) => { setTimeout(r, 50); }); assert.equal((await m.state()).stage, 'off'); assert.match(read('log'), /state \{"state":"Stop"\}/); process.env.FAKE_BROKEN = '1'; await assert.rejects(m.power(true), /did not turn on\. "?no virtualization here/); delete process.env.FAKE_BROKEN; await m.power(true); assert.equal((await m.state()).stage, 'ready'); await m.again(); assert.equal((await m.state()).stage, 'ready'); assert.match(read('log'), /HardStop/);
  await assert.rejects(m.forget('../mac'), /Name the machine/); await assert.rejects(m.forget('other'), /gone/); await m.forget('warlock'); assert.ok(!existsSync(path.join(home, '.sadnji/warlock'))); assert.equal((await m.state()).stage, 'none');
});
