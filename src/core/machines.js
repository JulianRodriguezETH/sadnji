// The Linux machine sadnji works with, which is always a Warlock: one made here, or one in UTM. It is found, turned on, entered with a key of its own,
// and asked for its projects. Tools are always called with a list of arguments, never with a line of text.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DESKTOP, PODS } from './machine.sh.js';
import { goodMachine, Own, SETUP, suggest } from './own.js';
import { findInUtm } from './utm.js';

/** Each project picks its Linux. Warlock is Fedora with the tools of the machine it lives in. */
export const DISTROS = {
  warlock: { name: 'Warlock', image: 'registry.fedoraproject.org/fedora:45' }, fedora: { name: 'Fedora', image: 'registry.fedoraproject.org/fedora:45' }, redhat: { name: 'Red Hat', image: 'registry.access.redhat.com/ubi10/ubi:latest' },
  ubuntu: { name: 'Ubuntu', image: 'docker.io/library/ubuntu:24.04' }, debian: { name: 'Debian', image: 'docker.io/library/debian:13' }, alma: { name: 'AlmaLinux', image: 'quay.io/almalinuxorg/almalinux:10' },
};
const NAME = /^[a-z][a-z0-9-]{0,29}$/; const USER = /^[a-z_][a-z0-9_.-]{0,31}$/; const ID = /^([0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}|own:[a-z][a-z0-9-]{0,29})$/i;
export const goodName = (s) => { if (typeof s !== 'string' || !NAME.test(s) || s.endsWith('-')) throw new Error('Use lowercase letters, numbers and dashes, starting with a letter.'); return s; };

/** What `utmctl list` prints. A name can have spaces; the first two columns cannot. */
export const readList = (out) => String(out).split('\n').map((l) => l.match(/^([0-9A-Fa-f-]{36})\s+(\S+)\s+(.+?)\s*$/)).filter(Boolean).map(([, id, status, name]) => ({ id, status, name }));
/** The address to reach it, among the ones of its own containers. */
export const readIp = (out) => String(out).split('\n').map((l) => l.trim()).find((l) => /^\d+\.\d+\.\d+\.\d+$/.test(l) && !/^(127|10\.8[89]|172\.17|169\.254)\./.test(l)) ?? null;
/** Machine is Warlock and nothing else: other machines in UTM are not shown, and backups of a Warlock are left alone. */
export const isWarlock = (m) => /warlock/i.test(m.name) && !/copia|copy|backup|clone/i.test(m.name);
/** The one to use without asking, when there is only one. */
export const guess = (list) => (list.length === 1 ? list[0].id : null);

const amount = (s) => { const m = String(s).match(/^([\d.]+)\s*([kKMG]?)i?B/); return m ? Math.round(m[1] * ({ '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9 })[m[2]]) : null; };
/** The projects, from what Podman says about pods and about what they use. */
export function readPods(text) {
  const t = String(text); const j = JSON.parse(t.slice(t.indexOf('{"mem"'))); // Podman writes its lists over many lines
  const use = new Map((j.stats ?? []).map((s) => [s.name ?? s.Name, amount(s.mem_usage ?? s.MemUsage ?? '')]));
  const pods = (j.pods ?? []).filter((p) => NAME.test(p.Name)).map((p) => ({ name: p.Name, distro: Object.hasOwn(DISTROS, p.Labels?.['sadnji.distro']) ? p.Labels['sadnji.distro'] : 'fedora', on: p.Status === 'Running' || p.Status === 'Degraded', mem: use.get(`${p.Name}-dev`) ?? null }));
  return { mem: Array.isArray(j.mem) ? { used: j.mem[0], all: j.mem[1] } : null, pods: pods.sort((a, b) => a.name.localeCompare(b.name)) };
}

export class Machines {
  constructor({ home = os.homedir(), dir, utm, ssh = '/usr/bin/ssh', keygen = '/usr/bin/ssh-keygen', chosen = {}, own = {}, apple = process.arch === 'arm64' } = {}) {
    Object.assign(this, { home, dir, ssh, keygen, chosen, apple }); this.utm = utm !== undefined ? utm : ['/Applications/UTM.app', path.join(home, 'Applications/UTM.app')].map((d) => path.join(d, 'Contents/MacOS/utmctl')).find((f) => existsSync(f)) ?? null; this.key = path.join(home, '.ssh/sadnji_warlock'); this.making = null; this.find = findInUtm;
    this.own = new Own({ root: path.join(home, '.sadnji'), ...own, enter: (name, user, args, input = '', timeout = 60_000) => this.exec(this.ssh, ['-T', ...this.way({ id: `own:${name}`, name, own: true, user }, { share: false }), 'bash', '-s', '--', ...args], { input: Buffer.concat([Buffer.from(SETUP), Buffer.from(input)]), timeout }) });
  }
  exec(bin, args, { input, line, timeout = 20_000 } = {}) {
    return new Promise((ok, no) => {
      const p = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] }); let out = ''; let err = ''; let rest = ''; const t = setTimeout(() => { p.kill(); no(new Error('It took too long to answer.')); }, timeout);
      p.stdout.on('data', (d) => { out += d; if (line) { rest += d; const l = rest.split('\n'); rest = l.pop(); l.forEach(line); } }); p.stderr.on('data', (d) => { err = (err + d).slice(-4000); }); p.on('error', (e) => { clearTimeout(t); no(e); });
      // ssh leaves a shared connection behind that keeps the error pipe open, so the end is its exit plus the end of what it said
      Promise.all([new Promise((r) => { p.on('exit', r); }), new Promise((r) => { p.stdout.on('end', r); })]).then(async ([code]) => { await new Promise((r) => { setImmediate(r); }); clearTimeout(t); p.stderr.destroy(); if (code === 0) ok(out); else { const e = new Error(err.trim().split('\n').at(-1) || 'It did not work.'); e.code = code; e.all = err; no(e); } }); p.stdin.on('error', () => {}); p.stdin.end(input ?? '');
    });
  }
  /** UTM's list always has a heading. When there is none, macOS did not let sadnji ask, and that has to be said. */
  async inUtm() { this.shut = false; if (!this.utm) return []; let t = ''; try { t = await this.exec(this.utm, ['list'], { timeout: 120_000 }); } catch (e) { if (!/-1743|not (authori[sz]ed|allowed|permitted)/i.test(e.all ?? '')) throw e; } this.shut = !/^UUID/m.test(t); return readList(t).filter(isWarlock); }
  /** With one of our own there is nothing to look for in UTM, and asking would open it. */
  async list() { const mine = this.own.list(); return mine.some((m) => m.ready) ? mine : [...mine, ...await this.inUtm()]; }
  get user() { return this.chosen.user && USER.test(this.chosen.user) ? this.chosen.user : os.userInfo().username; }
  async current() { const mine = this.own.list(); const list = mine.some((m) => m.id === this.chosen.id) ? mine : await this.list(); // UTM is only asked when it is the one in use: asking opens it
    const id = list.some((m) => m.id === this.chosen.id) ? this.chosen.id : guess(list); return { list, on: list.find((m) => m.id === id) ?? null }; }
  async ip(id) { return readIp(await this.exec(this.utm, ['ip-address', id], { timeout: 8000 }).catch(() => '')); }
  /** Where a machine is: its address, or itself when it is one of ours, which is reached without the network. */
  async place(on) { return !on ? null : on.own ? (on.status === 'started' ? on : null) : this.ip(on.id); }
  /** How to get in. The key is only for this, and the first answer of the machine is remembered. */
  way(ip, { ask = false, share = true } = {}) {
    return ['-i', this.key, '-o', 'IdentitiesOnly=yes', '-o', `BatchMode=${ask ? 'no' : 'yes'}`, '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile="${path.join(this.dir, 'known_hosts')}"`, '-o', 'ServerAliveInterval=20',
      ...(share ? ['-o', 'ControlMaster=auto', '-o', `ControlPath="${path.join(this.home, '.ssh/sadnji-%C')}"`, '-o', 'ControlPersist=60'] : ['-o', 'ControlPath=none']), ...(ip.own ? ['-o', `ProxyCommand=/usr/bin/nc -U ${quote(path.join(this.own.dir(ip.name), 'ssh.sock'))}`, '-o', `HostKeyAlias=sadnji-${ip.name}`, `${ip.user}@sadnji-${ip.name}`] : [`${this.user}@${ip}`])];
  }
  async inside(script, args, opt) { const { on } = await this.current(); const ip = await this.place(on); if (!ip) throw new Error('The machine is off.'); return this.exec(this.ssh, ['-T', ...this.way(ip), 'bash', '-s', '--', ...args], { input: script, ...opt }); }
  /** Everything the page shows: whether there is a machine, whether it can be entered, and its projects. */
  async state() {
    if (!this.tidied && !this.own.busy) { this.tidied = true; await this.own.tidy(); } const { list, on } = await this.current(); const forging = this.own.busy; const base = { list, on, user: on?.user ?? this.user, making: this.making, can: this.own.can, me: suggest(os.userInfo().username), apple: this.apple, shut: !!this.shut }; if (forging) return { ...base, stage: 'forging', forging }; if (!on) return { ...base, stage: list.length ? 'choose' : 'none' }; if (on.own && !on.ready) return { ...base, stage: 'halfway', needs: this.own.read(on.name).step === 'disk' };
    if (on.status !== 'started') return { ...base, stage: ['starting', 'resuming'].includes(on.status) ? 'starting' : 'off' }; const ip = await this.place(on); if (!ip) return { ...base, stage: 'starting' };
    if (!existsSync(this.key)) return { ...base, stage: 'locked' };
    try { return { ...base, stage: 'ready', ...readPods(await this.exec(this.ssh, ['-T', ...this.way(ip), 'bash', '-s', '--', 'list'], { input: PODS })) }; } catch (e) { if (/Permission denied/.test(e.all ?? e.message)) return { ...base, stage: 'locked' }; if (e.code === 255 || /too long|refused|timed out|No route/i.test(e.message)) return { ...base, stage: 'starting' }; return { ...base, stage: 'ready', mem: null, pods: [], why: e.message }; }
  }
  async use(id, user) { if (!ID.test(id) || !(await this.list()).some((m) => m.id === id)) throw new Error('That machine is gone.'); if (user !== undefined && !USER.test(user)) throw new Error('That is not a user name.'); this.chosen = { id, user: user ?? this.chosen.user }; return this.chosen; }
  async power(up) { const { list, on } = await this.current(); if (!on) throw new Error('Choose a machine first.'); const other = up && list.find((m) => m.id !== on.id && m.status === 'started'); if (other) throw new Error(`${other.name} is on. Only one Warlock runs at a time, so turn that one off first.`); if (on.own) { await (up ? this.own.start(on.name) : this.own.stop(on.name)); return; } await this.exec(this.utm, up ? ['start', on.id] : ['stop', on.id, '--request'], { timeout: 60_000 }); }
  /** Makes a project. `tell` hears each step. */
  async make({ name, distro }, tell = () => {}) {
    goodName(name); if (!Object.hasOwn(DISTROS, distro)) throw new Error('Bad input'); if (this.making) throw new Error(`${this.making.name} is still being made.`); this.making = { name, distro, step: 'Starting' }; const nice = (t) => t.replace(`Getting ${distro}`, `Getting ${DISTROS[distro].name}`).replace(new RegExp(`^${distro} could`), `${DISTROS[distro].name} could`);
    try { await this.inside(PODS, ['make', name, distro, DISTROS[distro].image], { timeout: 900_000, line: (l) => { if (l.startsWith('@@ ')) { this.making = { name, distro, step: nice(l.slice(3)) }; tell(this.making); } } }); } catch (e) { throw new Error(nice(e.message)); } finally { this.making = null; }
  }
  async pod(op, name) { if (!['start', 'stop', 'remove'].includes(op)) throw new Error('Bad input'); await this.inside(PODS, [op, goodName(name)], { timeout: 60_000 }); }
  async address() { const { on } = await this.current(); const ip = await this.place(on); if (!ip) throw new Error('The machine is off.'); return ip; }
  /** A terminal inside a project: [program, arguments]. Leaving it does not end what runs there. */
  async terminal(name) { goodName(name); const ip = await this.address(); return [this.ssh, ['-tt', ...this.way(ip), `podman pod start ${name} >/dev/null 2>&1; exec podman exec -it -e TERM=xterm-256color -e LANG=C.UTF-8 -w /work ${name}-dev sh -c 'if command -v tmux >/dev/null; then exec tmux -u new -A -s main \\; set status off; elif command -v bash >/dev/null; then exec bash -l; else exec sh -l; fi'`]]; }
  /** The key of sadnji, made the first time it is needed. */
  async pub() {
    await mkdir(path.dirname(this.key), { recursive: true, mode: 0o700 }); await mkdir(this.dir, { recursive: true }); if (!existsSync(this.key)) await this.exec(this.keygen, ['-q', '-t', 'ed25519', '-N', '', '-C', 'sadnji', '-f', this.key]);
    const pub = readFileSync(`${this.key}.pub`, 'utf8').trim(); if (!/^ssh-ed25519 [A-Za-z0-9+/=]+ sadnji[\w .-]*$/.test(pub)) throw new Error('The key of sadnji is not what it should be.'); return pub;
  }
  /** A machine of your own, from nothing. The password goes straight into the machine: it is not kept or written here. */
  async forge({ name, user, password }, tell) { goodMachine(name); const mine = this.own.list().find((m) => m.name !== name); if (mine) throw new Error(`You already have ${mine.name}. One Warlock is enough: each project goes in a pod inside it.`); if ((await this.list()).some((m) => m.name === name && !(m.own && !m.ready))) throw new Error(`There is already a machine called ${name}.`); const key = await this.pub(); this.chosen = { ...this.chosen, id: `own:${name}` }; await this.own.make({ name, user, password, key }, tell); }
  /** Brings the Warlock of UTM here, so UTM is not needed any more. It has to be off while its disk is copied. */
  async bring(id, tell, pick) {
    if (!this.apple) throw new Error('Warlock needs a Mac with an Apple chip.');
    const it = (await this.list()).find((m) => m.id === id && !m.own); if (!it) throw new Error('That machine is gone.'); const mine = this.own.list()[0]; if (mine) throw new Error(`You already have ${mine.name}. One Warlock is enough: each project goes in a pod inside it.`); const name = goodMachine(it.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30)); const from = await this.find(this.home, id, (root) => pick?.(it.name, root));
    if (this.own.busy) throw new Error(`${this.own.busy.name} is still being made.`);
    if (it.status !== 'stopped') { this.own.busy = { name, step: 'Turning it off in UTM', part: null, brought: true }; tell?.(this.own.busy); try { await this.exec(this.utm, ['stop', id, '--request'], { timeout: 60_000 }); let off = false; for (let i = 0; i < 120 && !off; i++) { off = (await this.inUtm()).find((m) => m.id === id)?.status === 'stopped'; if (!off) await new Promise((r) => { setTimeout(r, 1000); }); } if (!off) throw new Error('It did not turn off in UTM. Turn it off there and try again.'); } finally { this.own.busy = null; } }
    await this.own.bring({ ...from, name, user: this.user }, tell); this.chosen = { ...this.chosen, id: `own:${name}` };
    if (!/ (started|starting|paused|pausing|resuming|stopping) /.test(await this.exec(this.utm, ['list']).catch(() => ' started '))) await this.exec('/usr/bin/osascript', ['-e', 'tell application id "com.utmapp.UTM" to quit']).catch(() => {}); // nothing else runs in it
  }
  async forget(name) { goodMachine(name); if (!this.own.list().some((m) => m.name === name)) throw new Error('That machine is gone.'); await this.own.remove(name); if (this.chosen.id === `own:${name}`) this.chosen = { user: this.chosen.user }; }
  /** For one that hangs while it starts, which happens to UTM: off for good, and on again. */
  async again() { const { on } = await this.current(); if (!on) throw new Error('Choose a machine first.'); if (on.own) { await this.own.stop(on.name, true); for (let i = 0; i < 50 && this.own.alive(on.name); i++) await new Promise((r) => { setTimeout(r, 100); }); await this.own.start(on.name); return; } await this.exec(this.utm, ['stop', on.id, '--force'], { timeout: 60_000 }); for (let i = 0; i < 40; i++) { if ((await this.current()).on?.status === 'stopped') break; await new Promise((r) => { setTimeout(r, 500); }); } await this.exec(this.utm, ['start', on.id], { timeout: 60_000 }); }
  /** Lets sadnji in: makes the key if there is none, and the person types their own password in the terminal. */
  async unlock() {
    const ip = await this.address(); const pub = await this.pub();
    return [this.ssh, ['-t', ...this.way(ip, { ask: true, share: false }).filter((x, i, l) => x !== 'IdentitiesOnly=yes' && !(x === '-o' && l[i + 1] === 'IdentitiesOnly=yes')), `umask 077; mkdir -p ~/.ssh; grep -qxF '${pub}' ~/.ssh/authorized_keys 2>/dev/null || echo '${pub}' >> ~/.ssh/authorized_keys; echo; echo 'Done. You can close this window.'`]];
  }
  /** The desktop, as a pipe that speaks VNC. No port is opened, here or there. */
  async desktop(scale) { const ip = await this.address(); const p = spawn(this.ssh, ['-T', ...this.way(ip, { share: false }), 'bash', '-c', quote(DESKTOP), 'sadnji', scale === 2 ? '2' : '1'], { stdio: ['pipe', 'pipe', 'pipe'] }); return p; }
}
const quote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
