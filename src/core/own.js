// A Warlock of your own, made from nothing on this Mac: Fedora's official image, run by vfkit (the small program Podman
// and OpenShift Local use), with your user and your password, and Warlock's own installer inside. No UTM and no steps by hand.
// sadnji talks to it through a channel between the Mac and the machine, not through the network.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, readFile, rename, rm, statfs } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { toRaw } from './qcow2.js';

export const PARTS = {
  runner: { url: 'https://github.com/crc-org/vfkit/releases/download/v0.6.4/vfkit', sum: '0ed83fc8ca7aa708598835480dba1362406aa7cd1dab3b27464eb76327d9652d', file: 'vfkit-0.6.4', bytes: 66_431_936 },
  fedora: { url: 'https://download.fedoraproject.org/pub/fedora/linux/releases/45/Cloud/aarch64/images/Fedora-Cloud-Base-Generic-45-1.4.aarch64.qcow2', sum: '1632acc8bc14d45b6c9596a0acc71b070d3748d1abdcf1a519be5c983bb0286c', file: 'fedora-45-1.4.qcow2', bytes: 596_700_000 },
};
const NAME = /^[a-z][a-z0-9-]{0,29}$/; const USER = /^[a-z_][a-z0-9_-]{0,30}$/; const TAKEN = new Set(['root', 'bin', 'daemon', 'adm', 'lp', 'sync', 'shutdown', 'halt', 'mail', 'operator', 'games', 'ftp', 'nobody', 'dbus', 'fedora', 'wheel', 'sshd', 'polkitd', 'umbral', 'wazuh', 'suricata', 'clamupdate', 'systemd']);
const GB = 1024 ** 3; const DISK = 60 * GB; const ROOM = 25 * GB;
export const goodUser = (s) => { if (typeof s !== 'string' || !USER.test(s) || TAKEN.has(s)) throw new Error('That user name will not do. Use lowercase letters and numbers, like ana.'); return s; };
export const goodMachine = (s) => { if (typeof s !== 'string' || !NAME.test(s) || s.endsWith('-')) throw new Error('Name the machine with lowercase letters, numbers and dashes.'); return s; };
export const goodPassword = (s) => { if (typeof s !== 'string' || s.length < 8) throw new Error('The password needs at least 8 characters.'); if (s.length > 128 || /[\u0000-\u001f\u007f]/.test(s)) throw new Error('That password has something a keyboard cannot type.'); return s; };
/** A user name out of the one of the Mac. */
export const suggest = (s) => { const u = String(s).normalize('NFD').toLowerCase().replace(/[^a-z0-9_-]/g, '').replace(/^[^a-z_]+/, '').slice(0, 31); return USER.test(u) && !TAKEN.has(u) ? u : 'me'; };
/** A third of the memory of the Mac, between 3 and 8 GB. Only what is in use is really taken. */
export const memoryFor = (total) => Math.round(Math.min(8, Math.max(3, total / GB / 3))) * 1024;

/** What the new machine reads the first time it turns on. No password goes in it. */
export const userData = (user, key) => `#cloud-config
users:
  - name: ${user}
    groups: [wheel]
    shell: /bin/bash
    lock_passwd: true
    sudo: "ALL=(ALL) NOPASSWD:ALL"
    ssh_authorized_keys: ["${key}"]
disable_root: true
ssh_pwauth: false
growpart: {mode: auto, devices: ["/"]}
`;
export const runArgs = (d, { cpus, memory, mac }) => ['--cpus', String(cpus), '--memory', String(memory), '--bootloader', `efi,variable-store=${d}/efi,create`, '--device', `virtio-blk,path=${d}/disk.raw`, '--cloud-init', `${d}/user-data,${d}/meta-data`, '--device', `virtio-net,nat,mac=${mac}`, '--device', `virtio-vsock,port=22,socketURL=${d}/ssh.sock,connect`, '--device', 'virtio-rng', '--device', 'virtio-balloon', '--device', `virtio-serial,logFilePath=${d}/console.log`, '--restful-uri', `unix://${d}/vm.sock`];

/** Runs inside the machine. Warlock's installer goes on by itself even if the Mac app is closed; this only looks at it. */
export const SETUP = String.raw`
main() {
op=$1; d=$HOME/.sadnji; mkdir -p "$d"; case $op in
unpack) sudo cloud-init status --wait >/dev/null 2>&1; rm -rf "$d/warlock"; mkdir -p "$d/warlock"; tar -xzf - -C "$d/warlock" --strip-components=1 <&9 ;;
password) IFS= read -r pw <&9; printf '%s:%s\n' "$(id -un)" "$pw" | sudo chpasswd ;;
begin) [ -e "$d/code" ] && [ "$(cat "$d/code")" = 0 ] && exit 0; pgrep -f "[s]etup.sh --idioma" >/dev/null && exit 0; rm -f "$d/code"; sudo loginctl enable-linger "$(id -un)"
  setsid nohup bash -c 'cd ~/.sadnji/warlock && sudo ./setup.sh --idioma en; echo $? > ~/.sadnji/code' >"$d/setup.log" 2>&1 </dev/null 9<&- & ;;
look) echo "code $(cat "$d/code" 2>/dev/null)"; pgrep -f "[s]etup.sh --idioma" >/dev/null && echo running; grep -a '^==> ' "$d/setup.log" 2>/dev/null | tail -1; if [ -e "$d/code" ]; then tail -c 600 "$d/setup.log"; fi ;;
end) # what sadnji needs, and the door used for the installation is closed: from here on sudo asks for the password
  sudo dnf -y -q --setopt=install_weak_deps=False install tigervnc-server ansible-core ansible-collection-containers-podman nmap-ncat >"$d/end.log" 2>&1 || { tail -2 "$d/end.log" >&2; exit 3; }
  sudo systemctl set-default multi-user.target >/dev/null 2>&1; [ "$(getenforce)" = Enforcing ] || { echo "SELinux is not enforcing." >&2; exit 3; }
  [ -z "$2" ] || sudo timedatectl set-timezone "$2" || true
  # sadnji comes in through the channel of the machine, so SSH does not need to listen on the network
  if systemctl is-active -q sshd-vsock.socket; then sudo systemctl disable --now sshd.service >/dev/null 2>&1; sudo firewall-cmd -q --permanent --zone=warlock --remove-service=ssh; sudo firewall-cmd -q --reload; fi
  # Fedora's image brings half of the sound, which fails each time it is asked for. There is no sound card here, so it is not asked for
  [ -e /usr/lib/systemd/user/pipewire.service ] || { sudo systemctl --global disable pipewire-pulse.socket; systemctl --user stop pipewire-pulse.socket; } >/dev/null 2>&1
  # a program that does not want to close holds the machine 15 seconds when it turns off, not 45
  for k in system user; do sudo mkdir -p /etc/systemd/$k.conf.d; printf '[Manager]\nDefaultTimeoutStopSec=15s\n' | sudo tee /etc/systemd/$k.conf.d/60-sadnji.conf >/dev/null; done
  sudo touch /etc/cloud/cloud-init.disabled; rm -rf "$d/warlock"; sudo rm -f /etc/sudoers.d/90-cloud-init-users ;;
esac
}
main "$@" 9<&0 </dev/null
`;

/** The time zone of the Mac, so the clock of the machine says the same. */
export const zone = (z = Intl.DateTimeFormat().resolvedOptions().timeZone) => (/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(z ?? '') ? z : 'UTC');

const newMac = (name) => `52:54:00:${createHash('sha256').update(`${name}${Date.now()}${Math.random()}`).digest('hex').slice(0, 6).match(/../g).join(':')}`;

export class Own {
  /** `enter(d, user, args, input)` runs something inside; `root` holds every machine, one folder each. */
  constructor({ root, bundle, enter, parts = PARTS, disk = DISK, room = ROOM }) { Object.assign(this, { root, bundle, enter, parts, disk, room }); this.busy = null; }
  /** Whether this Mac can make one: it needs the installer of Warlock, and Fedora's image is for Apple chips. */
  get can() { return !!this.bundle && existsSync(this.bundle); }
  dir(name) { return path.join(this.root, goodMachine(name)); }
  read(name) { try { return JSON.parse(readFileSync(path.join(this.dir(name), 'machine.json'), 'utf8')); } catch { return null; } }
  save(name, more) { const m = { ...this.read(name), ...more }; writeFileSync(path.join(this.dir(name), 'machine.json'), JSON.stringify(m, null, 2), { mode: 0o600 }); return m; }
  list() { if (!existsSync(this.root)) return []; return readdirSync(this.root).filter((n) => NAME.test(n)).map((n) => [n, this.read(n)]).filter(([, m]) => m).map(([n, m]) => ({ id: `own:${n}`, name: n, own: true, user: m.user, ready: m.step === 'ready', status: this.alive(n) ? 'started' : 'stopped' })); }
  /** What a copy or a download left when sadnji was closed in the middle: a folder without its settings, which nothing uses. */
  async tidy() { if (existsSync(this.root)) for (const n of readdirSync(this.root)) if (NAME.test(n) && !this.busy && !existsSync(path.join(this.root, n, 'machine.json')) && existsSync(path.join(this.root, n, 'disk.raw'))) await rm(path.join(this.root, n), { recursive: true, force: true }); }
  alive(name) { try { const pid = Number(readFileSync(path.join(this.dir(name), 'pid'), 'utf8')); if (!(pid > 1)) return false; process.kill(pid, 0); return existsSync(path.join(this.dir(name), 'vm.sock')); } catch { return false; } }
  ask(name, state) {
    return new Promise((ok, no) => { const r = http.request({ socketPath: path.join(this.dir(name), 'vm.sock'), path: '/vm/state', method: state ? 'POST' : 'GET', timeout: 5000, headers: state ? { 'Content-Type': 'application/json' } : {} }, (a) => { let t = ''; a.on('data', (d) => { t += d; }); a.on('end', () => (a.statusCode < 300 ? ok(t) : no(new Error(t || 'The machine did not answer.')))); }); r.on('error', no); r.on('timeout', () => r.destroy(new Error('The machine did not answer.'))); r.end(state ? JSON.stringify({ state }) : undefined); });
  }
  async start(name) {
    if (this.alive(name)) return; const d = this.dir(name); const m = this.read(name); await rm(path.join(d, 'vm.sock'), { force: true }); await rm(path.join(d, 'ssh.sock'), { force: true }); const log = openSync(path.join(d, 'vfkit.log'), 'w', 0o600);
    const p = spawn(path.join(this.root, '.parts', this.parts.runner.file), runArgs(d, m), { detached: true, stdio: ['ignore', log, log] }); closeSync(log); const died = new Promise((r) => { p.on('exit', r); p.on('error', r); }); p.unref(); if (p.pid) writeFileSync(path.join(d, 'pid'), String(p.pid));
    for (let i = 0; i < 100; i++) { if (this.alive(name)) return; if (await Promise.race([died.then(() => true), new Promise((r) => { setTimeout(r, 100, false); })])) break; } throw new Error(`The machine did not turn on. ${this.why(d)}`.trim());
  }
  why(d) { try { return readFileSync(path.join(d, 'vfkit.log'), 'utf8').trim().split('\n').at(-1).replace(/^time="[^"]*" level=\w+ msg=/, '').slice(0, 200); } catch { return ''; } }
  async stop(name, hard = false) { if (!this.alive(name)) return; await this.ask(name, hard ? 'HardStop' : 'Stop'); }
  async remove(name) { const d = this.dir(name); if (this.busy?.name === name) throw new Error(`${name} is still being made.`); if (this.alive(name)) { await this.ask(name, 'HardStop').catch(() => {}); for (let i = 0; i < 80 && this.alive(name); i++) await new Promise((r) => { setTimeout(r, 100); }); if (this.alive(name)) throw new Error(`${name} did not turn off.`); } await rm(d, { recursive: true, force: true }); }

  /** Downloads a part once and checks its fingerprint. What does not match is thrown away. */
  async part(p, tell) {
    const dir = path.join(this.root, '.parts'); mkdirSync(dir, { recursive: true, mode: 0o700 }); const f = path.join(dir, p.file); const sum = async (x) => { const h = createHash('sha256'); for await (const c of createReadStream(x)) h.update(c); return h.digest('hex'); }; if (existsSync(f) && await sum(f) === p.sum) return f;
    const tmp = `${f}.part`; const r = await fetch(p.url, { redirect: 'follow' }).catch(() => null); if (!r?.ok) throw new Error('The download did not start. Is there internet?'); const all = Number(r.headers.get('content-length')) || p.bytes; let got = 0; const h = createHash('sha256'); const w = createWriteStream(tmp, { mode: 0o600 });
    try { for await (const c of Readable.fromWeb(r.body)) { got += c.length; h.update(c); if (!w.write(c)) await new Promise((ok) => { w.once('drain', ok); }); tell(got / all); } await new Promise((ok, no) => { w.end((e) => (e ? no(e) : ok())); }); } catch { w.destroy(); await rm(tmp, { force: true }); throw new Error('The download was cut. Go on when there is internet again.'); }
    if (h.digest('hex') !== p.sum) { await rm(tmp, { force: true }); throw new Error('What was downloaded is not what it should be, so it was thrown away.'); } await rename(tmp, f); return f;
  }
  /** Makes a machine, or goes on with one that was left halfway. Each step is written down when it ends. */
  async make({ name, user, password, key }, tell = () => {}) {
    goodMachine(name); if (this.busy) throw new Error(`${this.busy.name} is still being made.`); if (!this.can) throw new Error('This copy of sadnji does not bring Warlock.'); const old = this.read(name); if (old?.step === 'ready') throw new Error(`There is already a machine called ${name}.`); const isNew = !old; if (isNew) { goodUser(user); goodPassword(password); } const d = this.dir(name);
    const step = (text, part = null) => { this.busy = { name, step: text, part }; tell(this.busy); }; step('Starting');
    try {
      if (isNew) { mkdirSync(this.root, { recursive: true, mode: 0o700 }); const s = await statfs(this.root); if (s.bavail * s.bsize < this.room) throw new Error(`There is not enough room: it needs ${Math.round(this.room / GB)} GB free.`); }
      const was = { step: old?.step ?? 'new' }; step('Downloading the runner', 0); const runner = await this.part(this.parts.runner, (n) => step('Downloading the runner', n)); await chmod(runner, 0o700);
      if (was.step === 'new') {
        step('Downloading Fedora', 0); const img = await this.part(this.parts.fedora, (n) => step('Downloading Fedora', n)); step('Making the disk', 0); mkdirSync(d, { recursive: true, mode: 0o700 }); await toRaw(img, path.join(d, 'disk.raw'), this.disk, (n) => step('Making the disk', n));
        writeFileSync(path.join(d, 'user-data'), userData(user, key), { mode: 0o600 }); writeFileSync(path.join(d, 'meta-data'), `instance-id: sadnji-${name}-${Date.now()}\nlocal-hostname: ${name}\n`, { mode: 0o600 }); 
        this.save(name, { user, mac: newMac(name), cpus: Math.min(4, Math.max(2, os.cpus().length - 2)), memory: memoryFor(os.totalmem()), step: 'disk' }); was.step = 'disk';
      }
      const who = this.read(name).user; const inside = (args, input, timeout) => this.enter(name, who, args, input, timeout); step('Turning it on'); await this.start(name); await this.wait(name, () => inside(['true'], '', 15_000));
      if (was.step === 'disk') { if (!password) throw Object.assign(new Error('Type the password for your user again.'), { password: true }); goodPassword(password); step('Your user and your password'); await inside(['password'], `${password}\n`); step('Sending Warlock'); await inside(['unpack'], await readFile(this.bundle), 300_000); this.save(name, { step: 'sent' }); was.step = 'sent'; }
      if (was.step === 'sent') {
        step('Installing Warlock', 0); await inside(['begin'], ''); let quiet = 0;
        for (;;) { let t; try { t = await inside(['look'], ''); quiet = 0; } catch (e) { if (++quiet > 40) throw e; await new Promise((r) => { setTimeout(r, 5000); }); continue; } const code = t.match(/^code (\d+)/)?.[1]; const at = t.match(/^==> (\d+)\/(\d+) (.+)$/m); if (at) step(at[3], (at[1] - 1) / at[2]); if (code === '0') break; if (code) throw new Error(`Warlock could not be installed. ${t.trim().split('\n').at(-1).slice(0, 200)}`); if (!/^running$/m.test(t) && ++this.idle > 3) { this.idle = 0; await inside(['begin'], ''); } await new Promise((r) => { setTimeout(r, this.pace ?? 4000); }); }
        this.save(name, { step: 'installed' }); was.step = 'installed';
      }
      step('The last touches'); await inside(['end', zone()], '', 600_000); await rm(path.join(d, 'user-data'), { force: true }); writeFileSync(path.join(d, 'user-data'), '#cloud-config\n{}\n', { mode: 0o600 }); this.save(name, { step: 'ready' }); step('Ready', 1);
    } finally { this.busy = null; }
  }
  /** Brings a machine from UTM: a copy of its disk, run from here on without UTM. The one in UTM is only read, and if the copy does not start it is thrown away. */
  async bring({ name, user, disk, bytes, mac }, tell = () => {}) {
    goodMachine(name); if (this.busy) throw new Error(`${this.busy.name} is still being made.`); if (this.read(name)) throw new Error(`There is already a machine called ${name}.`); const d = this.dir(name); const step = (text, part = null) => { this.busy = { name, step: text, part, brought: true }; tell(this.busy); }; step('Starting');
    try {
      mkdirSync(this.root, { recursive: true, mode: 0o700 }); const s = await statfs(this.root); const need = bytes + Math.min(5 * GB, this.room); if (s.bavail * s.bsize < need) throw new Error(`There is not enough room: it needs ${Math.ceil(need / GB)} GB free.`);
      step('Downloading the runner', 0); await chmod(await this.part(this.parts.runner, (n) => step('Downloading the runner', n)), 0o700);
      step('Copying its disk', 0); await rm(d, { recursive: true, force: true }); mkdirSync(d, { mode: 0o700 }); const raw = path.join(d, 'disk.raw'); const h = Buffer.alloc(4); const f = openSync(disk, 'r'); readSync(f, h, 0, 4, 0); closeSync(f); if (h.toString('latin1') === 'QFI\xfb') await toRaw(disk, raw, 0, (n) => step('Copying its disk', n)); else await copyFile(disk, raw, constants.COPYFILE_FICLONE); await chmod(raw, 0o600);
      writeFileSync(path.join(d, 'user-data'), '#cloud-config\n{}\n', { mode: 0o600 }); writeFileSync(path.join(d, 'meta-data'), `instance-id: sadnji-${name}\n`, { mode: 0o600 }); this.save(name, { user, mac: mac ?? newMac(name), cpus: Math.min(4, Math.max(2, os.cpus().length - 2)), memory: memoryFor(os.totalmem()), from: 'utm', step: 'ready' });
      step('Turning it on'); await this.start(name); await this.wait(name, () => this.enter(name, user, ['true'], '', 15_000).catch((e) => { if (!/Permission denied/.test(e.all ?? '')) throw e; })); step('Ready', 1);
    } catch (e) { if (this.alive(name)) { await this.ask(name, 'HardStop').catch(() => {}); for (let i = 0; i < 80 && this.alive(name); i++) await new Promise((r) => { setTimeout(r, 100); }); } await rm(d, { recursive: true, force: true }); throw new Error(`${e.message} It is still in UTM, as it was.`, { cause: e }); } finally { this.busy = null; }
  }
  idle = 0;
  async wait(name, f) { for (let i = 0; i < 90; i++) { try { await f(); return; } catch (e) { if (!this.alive(name)) throw new Error(`The machine turned off by itself. ${this.why(this.dir(name))}`.trim()); if (i === 89) throw new Error('The machine is on, but it does not answer.', { cause: e }); } await new Promise((r) => { setTimeout(r, this.pace ?? 2000); }); } }
}
