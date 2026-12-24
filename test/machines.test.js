import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { DISTROS, goodName, guess, isWarlock, Machines, readIp, readList, readPods } from '../src/core/machines.js';
import { DESKTOP, PODS } from '../src/core/machine.sh.js';

const fake = new URL('./fake/', import.meta.url).pathname; const skip = process.platform === 'win32'; const dir = mkdtempSync(path.join(os.tmpdir(), 'mach-')); const vm = path.join(dir, 'vm'); let m;
before(() => { mkdirSync(path.join(vm, 'home/.ssh'), { recursive: true }); writeFileSync(path.join(vm, 'status'), 'stopped\n'); writeFileSync(path.join(vm, 'log'), ''); process.env.FAKE_VM = vm; process.env.FAKE_SLOW = '0'; m = new Machines({ home: path.join(dir, 'mac'), dir: path.join(dir, 'known'), utm: path.join(fake, 'utmctl'), ssh: path.join(fake, 'ssh') }); });
after(() => rmSync(dir, { recursive: true, force: true })); const log = () => readFileSync(path.join(vm, 'log'), 'utf8');

test('reads what UTM says', () => {
  const l = readList('UUID                                 Status   Name\n6D6ABA3D-C928-4D61-99AA-0CEDACA5FC4F started  warlock-fedora\nAAAAAAAA-1111-2222-3333-444444444444 stopped  My Windows 11\n'); assert.deepEqual(l.map((x) => [x.name, x.status]), [['warlock-fedora', 'started'], ['My Windows 11', 'stopped']]);
  assert.deepEqual([...l, { name: 'warlock-fedora copia 22-dic' }, { name: 'Warlock 2' }].filter(isWarlock).map((x) => x.name), ['warlock-fedora', 'Warlock 2'], 'only Warlock, and never a backup'); assert.equal(guess(l.slice(0, 1)), l[0].id); assert.equal(guess(l), null, 'with two, the person chooses');
  assert.equal(readIp('10.88.0.1\n127.0.0.1\nfe80::1\n192.168.64.5\n'), '192.168.64.5'); assert.equal(readIp(''), null);
});
test('names that could be read as something else are turned down', () => { for (const bad of ['', 'A', '-rf', 'a b', 'a;ls', 'a$(id)', '../x', 'a-', 'a\n', 'x'.repeat(31), null, ['a']]) assert.throws(() => goodName(bad), undefined, String(bad)); assert.equal(goodName('bank-api'), 'bank-api'); });
test('reads the pods and what they use', () => {
  const s = readPods('{"mem":[1008,7941],"pods":[{"Name":"b","Status":"Running","Labels":{"sadnji.distro":"redhat"}},{"Name":"a","Status":"Exited","Labels":{"sadnji.distro":"__proto__"}},{"Name":"<img>","Status":"Running"}],"stats":[{"name":"b-dev","mem_usage":"11.4MB / 8.3GB"}]}'); assert.deepEqual(s, { mem: { used: 1008, all: 7941 }, pods: [{ name: 'a', distro: 'fedora', on: false, mem: null }, { name: 'b', distro: 'redhat', on: true, mem: 11400000 }] });
});
test('the scripts are valid, and nothing from outside is written into them', { skip }, () => { for (const s of [PODS, DESKTOP]) { execFileSync('bash', ['-n'], { input: s }); assert.doesNotMatch(s, /undefined|\[object|PLAYBOOK/); assert.doesNotMatch(s, /bin\/warlock-hoja/, 'Warlock would take the script for its roadmap'); } });

test('off, starting, locked and ready', { skip }, async () => {
  assert.equal((await new Machines({ home: dir, dir, utm: null }).state()).stage, 'none'); let s = await m.state(); assert.equal(s.stage, 'off'); assert.equal(s.on.name, 'warlock-fedora'); await assert.rejects(m.pod('stop', 'a'), /off/);
  await m.power(true); s = await m.state(); assert.equal(s.stage, 'locked', 'there is no key yet'); const [bin, args] = await m.unlock(); assert.ok(existsSync(m.key)); assert.ok(!args.includes('IdentitiesOnly=yes'), 'here the password is what counts'); assert.equal((await m.state()).stage, 'locked');
  execFileSync(bin, args, { input: 'letmein\n' }); execFileSync(bin, args, { input: 'letmein\n' }); assert.equal(readFileSync(path.join(vm, 'home/.ssh/authorized_keys'), 'utf8').trim().split('\n').length, 1, 'the key goes in once'); s = await m.state(); assert.equal(s.stage, 'ready'); assert.deepEqual(s.pods, []); assert.ok(s.mem.all > 0);
});
test('a pod is made, stopped, started and removed', { skip }, async () => {
  const from = Date.now();   const steps = []; await m.make({ name: 'bank-api', distro: 'warlock' }, (x) => steps.push(x.step)); assert.deepEqual(steps, ['Getting Warlock', 'Making the pod', 'Preparing it with Ansible', 'Ready']); assert.equal(m.making, null); assert.ok(Date.now() - from < 10_000, 'what Podman leaves running does not hold it');
  assert.match(log(), new RegExp(`podman run -d --init --pod bank-api --name bank-api-dev .*${DISTROS.warlock.image.replaceAll('.', '\\.')} sleep infinity`)); assert.match(log(), /ansible-playbook -i bank-api-dev, -c containers\.podman\.podman -e distro=warlock/); assert.match(readFileSync(path.join(vm, 'prepare.yml'), 'utf8'), /^- hosts: all\n {2}gather_facts: false/);
  let s = await m.state(); assert.deepEqual(s.pods, [{ name: 'bank-api', distro: 'warlock', on: true, mem: 11400000 }]); await m.pod('stop', 'bank-api'); s = await m.state(); assert.equal(s.pods[0].on, false); await m.pod('start', 'bank-api'); assert.equal((await m.state()).pods[0].on, true);
  await assert.rejects(m.make({ name: 'bank-api', distro: 'fedora' }), /already a pod/); await assert.rejects(m.make({ name: 'ok', distro: 'windows' }), /Bad input/); await assert.rejects(m.pod('rm -rf', 'bank-api'), /Bad input/); assert.equal((await m.state()).pods.length, 1);
  await assert.rejects(m.make({ name: 'angry', distro: 'fedora' }), /Ansible could not prepare it\. No package matches tmux/); assert.equal((await m.state()).pods.length, 1, 'what could not be made leaves nothing behind'); await m.pod('remove', 'bank-api'); assert.deepEqual((await m.state()).pods, []); assert.match(log(), /volume rm bank-api-work/);
});
test('only machines that exist, and real user names', { skip }, async () => { assert.deepEqual((await m.list()).map((x) => x.name), ['warlock-fedora']); await assert.rejects(m.use('AAAAAAAA-1111-2222-3333-444444444444'), /gone/, 'another system is not for Machine'); await assert.rejects(m.use('CCCCCCCC-1111-2222-3333-444444444444'), /gone/); await assert.rejects(m.use('6D6ABA3D-C928-4D61-99AA-0CEDACA5FC4F', '-oProxyCommand=x'), /user name/); await assert.rejects(m.terminal('a;id')); const [, a] = await m.terminal('bank-api'); assert.match(a.at(-1), /exec podman exec -it .* bank-api-dev /); });
test('when macOS does not let it look in UTM, it says so', { skip }, async () => { writeFileSync(path.join(vm, 'shut'), ''); const x = new Machines({ home: path.join(dir, 'shut'), dir: path.join(dir, 'k3'), utm: path.join(fake, 'utmctl') }); let s = await x.state(); assert.equal(s.stage, 'none'); assert.equal(s.shut, true); rmSync(path.join(vm, 'shut')); s = await x.state(); assert.equal(s.shut, false); assert.equal(s.on.name, 'warlock-fedora'); });
test('one Warlock, with pods inside', { skip }, async () => {
  const home = path.join(dir, 'one'); mkdirSync(path.join(home, '.sadnji/warlock'), { recursive: true }); writeFileSync(path.join(home, '.sadnji/warlock/machine.json'), JSON.stringify({ name: 'warlock', user: 'ana', step: 'ready' })); const one = new Machines({ home, dir: path.join(dir, 'k1'), utm: null });
  assert.equal((await one.list()).length, 1); await assert.rejects(one.forge({ name: 'second', user: 'ana', password: 'a long one' }), /already have warlock/); assert.ok(!existsSync(path.join(home, '.sadnji/second')));
  const two = new Machines({ home, dir: path.join(dir, 'k2'), utm: null }); two.list = async () => [{ id: 'a', name: 'warlock-fedora', status: 'stopped' }, { id: 'b', name: 'warlock-umbral', status: 'started' }]; two.chosen = { id: 'a' }; two.own.list = () => []; await assert.rejects(two.power(true), /warlock-umbral is on/);
});
