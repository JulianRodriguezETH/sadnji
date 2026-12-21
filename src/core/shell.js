// What happens inside a plain shell window. Whoever types `cd project` and then `claude` there is working in that
// folder with that account, and the app shows it. Only three things are read: the folder, whether Claude or Codex is
// running in it, and the one variable that names its account. Nothing else of the environment is kept.
import { execFile } from 'node:child_process';
import { readFile, readlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { KEY } from './accounts.js';
import { projectOf } from './where.js';

/** Runs a program with a list of arguments and gives back what it printed, or '' when it failed. */
export const sh = (cmd, args) => new Promise((done) => { execFile(cmd, args, { timeout: 4000, maxBuffer: 4e6 }, (e, out) => done(e ? '' : String(out))); });

/** Which agent a command line is: the program itself, never a tool that only has its name in an argument. */
export function agentOf(command) {
  const [first = '', second = ''] = String(command).trim().split(/\s+/); const base = path.basename(first);
  if (base === 'claude' || base === 'codex') return base;
  if (/^(node|bun)$/.test(base)) { const m = second.match(/(?:@anthropic-ai\/claude-code|\/claude-code|@openai\/codex|\/codex)\/(?:[\w.-]+\/)*(?:cli|index|codex)(?:\.[cm]?js)?$/); if (m) return /claude/.test(m[0]) ? 'claude' : 'codex'; }
  return null;
}

/** The processes under one pid, closest first, from the table `ps` prints: "pid ppid command". */
export function below(table, pid) {
  const rows = String(table).split('\n').map((l) => l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: +m[1], up: +m[2], command: m[3] }));
  const out = []; let level = [pid]; const seen = new Set(level);
  while (level.length && out.length < 400) { const next = rows.filter((r) => level.includes(r.up) && !seen.has(r.pid)); for (const r of next) seen.add(r.pid); out.push(...next); level = next.map((r) => r.pid); }
  return out;
}

/** The value of one variable at the end of a command line that `ps -E` printed, or from the lines of /proc. */
export function variable(text, name) { const m = String(text).match(new RegExp(`(?:^|[\\s\\0])${name}=([^\\s\\0]+)`)); return m ? m[1] : null; }

const cwdMac = async (pid, run) => { const out = await run('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-Fn', '-p', String(pid)]); return out.split('\n').find((l) => l.startsWith('n'))?.slice(1) ?? null; };

/**
 * For each shell pid: { cwd, agent, config }. `agent` is 'claude', 'codex' or null; `config` is the account folder
 * it was started with, or null when it uses the usual one. One look at the table of processes serves all of them.
 */
export async function scan(pids, { run = sh, platform = process.platform, home = os.homedir() } = {}) {
  const out = new Map(); if (!pids.length || (platform !== 'darwin' && platform !== 'linux')) return out;
  const table = await run('/bin/ps', ['-A', '-o', 'pid=,ppid=,command=']);
  for (const pid of pids) {
    const hit = below(table, pid).map((r) => ({ ...r, agent: agentOf(r.command) })).find((r) => r.agent); const at = hit?.pid ?? pid; let cwd = null; let config = null;
    try {
      if (platform === 'linux') cwd = await readlink(`/proc/${at}/cwd`).catch(() => null); else cwd = await cwdMac(at, run);
      if (hit) { const raw = platform === 'linux' ? await readFile(`/proc/${at}/environ`, 'latin1').catch(() => '') : await run('/bin/ps', ['-E', '-ww', '-p', String(at), '-o', 'command=']); const v = variable(raw, KEY[hit.agent]); if (v && path.isAbsolute(v) && path.resolve(v) !== path.join(home, `.${hit.agent}`)) config = path.resolve(v); }
    } catch { /* it just closed */ }
    out.set(pid, { cwd: cwd && path.isAbsolute(cwd) ? cwd : null, agent: hit?.agent ?? null, config });
  }
  return out;
}

/** One shell window, followed like the ones of Claude and Codex: `root` is the project it is in. */
export class Here {
  constructor({ cwd, pid, home = os.homedir() }) { Object.assign(this, { agent: 'shell', pid, home, start: cwd, at: { cwd }, root: projectOf(cwd, home), live: { agent: null, config: null } }); }
  /** What a look at the processes found. A folder that is not known keeps the last one. */
  apply(info) { if (!info) return; if (info.cwd) { this.at.cwd = info.cwd; this.root = projectOf(info.cwd, this.home); } this.live = { agent: info.agent, config: info.config }; }
  async look() { return this.root; }
}

/** The name of the account an agent runs with: [name, whether to show it]. The usual one only shows when there are more. */
export function label(list, agent, config) {
  const own = config ? list.find((a) => a.dir === config) : list.find((a) => a.dir === null);
  const name = own?.name ?? (config ? path.basename(config).replace(/^\.?(claude|codex)[-_]?/, '') || 'shell' : 'main');
  return { name, show: !!config || list.length > 1 };
}
