// Security checks, done by open source scanners the user has installed.
// They only read files. Every tool's report becomes the same short list.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

const win = process.platform === 'win32';
const sev = (s) => { s = String(s ?? '').toUpperCase(); return /CRIT|HIGH|ERROR/.test(s) ? 'high' : /MED|MOD|WARN/.test(s) ? 'medium' : 'low'; };
const score = (n) => { n = Number(n); return !n ? 'medium' : n >= 7 ? 'high' : n >= 4 ? 'medium' : 'low'; };
const line1 = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[a-z)]\.) /)[0].slice(0, 180);

export const SCANNERS = {
  semgrep: {
    looks: 'code', version: ['--version'],
    args: (dir, out, o) => ['scan', '--config', o.semgrepRules ?? 'p/default', '--metrics', 'off', '--quiet', '--json', '--output', out, dir],
    parse: (j) => (j.results ?? []).map((r) => ({ sev: sev(r.extra?.severity), file: r.path, line: r.start?.line, title: line1(r.extra?.message), id: r.check_id?.split('.').pop(), more: r.extra?.lines })),
  },
  gitleaks: {
    looks: 'secrets', version: ['version'],
    args: (dir, out) => ['dir', dir, '--redact', '--no-banner', '--exit-code', '0', '--report-format', 'json', '--report-path', out],
    // Only the rule and the place are read. The secret itself never enters the app.
    parse: (j) => (j ?? []).map((r) => ({ sev: 'high', file: r.File, line: r.StartLine, title: line1(r.Description) || 'Secret in the code', id: r.RuleID })),
  },
  'osv-scanner': {
    looks: 'dependencies', version: ['--version'], ok: [0, 1, 128], // 1 = found something, 128 = no packages
    args: (dir, out) => ['scan', 'source', '-r', '--format', 'json', '--output', out, dir],
    parse: (j) => (j.results ?? []).flatMap((r) => (r.packages ?? []).flatMap((p) => (p.groups ?? []).map((g) => { const v = (p.vulnerabilities ?? []).find((x) => g.ids?.includes(x.id)); return { sev: score(g.max_severity), file: r.source?.path, title: `${p.package?.name} ${p.package?.version}: ${line1(v?.summary) || 'known vulnerability'}`, id: g.ids?.[0] }; }))),
  },
  trivy: {
    looks: 'dependencies and setup', version: ['--version'],
    args: (dir, out) => ['fs', '--scanners', 'vuln,misconfig', '--format', 'json', '--quiet', '--output', out, dir],
    parse: (j) => (j.Results ?? []).flatMap((r) => [...(r.Vulnerabilities ?? []).map((v) => ({ sev: sev(v.Severity), file: r.Target, title: `${v.PkgName} ${v.InstalledVersion}: ${line1(v.Title) || 'known vulnerability'}`, id: v.VulnerabilityID })), ...(r.Misconfigurations ?? []).map((m) => ({ sev: sev(m.Severity), file: r.Target, line: m.CauseMetadata?.StartLine, title: line1(m.Title), id: m.ID }))]),
  },
};

const run = (bin, args, env, timeout) => new Promise((ok) => { execFile(bin, args, { env, timeout, shell: win, windowsHide: true, maxBuffer: 32 << 20 }, (e, out, err) => ok({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, out: String(out), err: String(err || e?.message || '') })); });

export async function installed(env = process.env) {
  const r = await Promise.all(Object.entries(SCANNERS).map(async ([id, s]) => [id, (await run(id, s.version, env, 15_000)).code === 0])); return Object.fromEntries(r);
}

/** Puts one tool's report into the shared shape. Paths become relative to the scanned folder. */
export function tidy(tool, json, dir) {
  return SCANNERS[tool].parse(json).map((f) => {
    let file = String(f.file ?? ''); if (path.isAbsolute(file)) file = path.relative(dir, file); file = file.split(path.sep).join('/').replace(/^\.\//, '');
    // The key leaves the line number out, so moving code around is not a new finding.
    const key = createHash('sha1').update([tool, f.id, file, f.more ?? '', /dependenc/.test(SCANNERS[tool].looks) ? f.title : ''].join('|')).digest('hex').slice(0, 12); return { tool, sev: f.sev, file, line: f.line ?? null, title: f.title, id: f.id ?? '', key };
  });
}

const RANK = { high: 0, medium: 1, low: 2 };
export async function scan(dir, { env = process.env, have, semgrepRules } = {}) {
  have ??= await installed(env); const tools = Object.keys(SCANNERS).filter((t) => have[t]); const tmp = await mkdtemp(path.join(os.tmpdir(), 'scan-')); const failed = {};
  try {
    const lists = await Promise.all(tools.map(async (t) => {
      const s = SCANNERS[t]; const out = path.join(tmp, `${t}.json`); const r = await run(t, s.args(dir, out, { semgrepRules }), env, 600_000);
      if (r.code === 128 && s.ok) return [];
      try { if (!(s.ok ?? [0]).includes(r.code) || !existsSync(out)) throw new Error(); const raw = await readFile(out, 'utf8'); return tidy(t, raw.trim() ? JSON.parse(raw) : null, dir); } catch { failed[t] = r.err.trim().split('\n').pop().slice(0, 200) || 'No report'; return []; }
    }));
    const seen = new Set(); const all = lists.flat().filter((f) => !seen.has(f.key) && seen.add(f.key)).sort((a, b) => RANK[a.sev] - RANK[b.sev]);
    return { ran: tools.filter((t) => !failed[t]), failed, findings: all };
  } finally { await rm(tmp, { recursive: true, force: true }); }
}

/** What the second scan has that the first one did not. */
export function fresh(base, now) { const old = new Set(base.findings.map((f) => f.key)); return now.findings.filter((f) => !old.has(f.key)); }

/** The pentester attacks for real, so the app only points it at this computer. */
export function ownTarget(text) {
  let u; try { u = new URL(String(text)); } catch { throw new Error('Type the address of your app, like http://localhost:3000'); }
  const h = u.hostname.toLowerCase(); const local = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'].includes(h) || /^[a-z0-9.-]+\.(localhost|test)$/.test(h);
  if (!/^https?:$/.test(u.protocol) || !local || u.username || u.password) throw new Error('Only apps running on this computer can be tested from here.');
  if (['localhost', '127.0.0.1', '[::1]'].includes(h)) u.hostname = 'host.docker.internal'; // inside Docker, localhost is the container
  return u.href;
}
