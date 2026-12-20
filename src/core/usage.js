// Reads the logs both CLIs already keep on this computer. Nothing leaves it.
import { createReadStream } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const cache = new Map(); // file -> {key, s, session}

async function walk(dir, out = []) {
  let list;
  try { list = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of list) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) await walk(p, out);
    else if (d.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

const day = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const title = (s) => { const t = String(s ?? '').trim(); return !t || t.startsWith('<') || t.startsWith('#') ? '' : t.replace(/\s+/g, ' ').slice(0, 90); };

// What was read of a log is kept, so a conversation that goes on only costs what was added to it
const fresh = (agent) => ({ agent, id: '', cwd: '', title: '', last: 0, days: {}, models: {}, seen: new Map(), model: 'unknown', total: null, at: 0 });
function count(s, ts, m, t) {
  const k = day(ts);
  s.days[k] = (s.days[k] ?? 0) + t.input + t.output + t.cached;
  const b = (s.models[m] ??= { input: 0, cached: 0, output: 0 });
  for (const f of ['input', 'cached', 'output']) b[f] += t[f];
}
function take(s, m) {
  if (!m || typeof m !== 'object') return;
  const ts = Date.parse(m.timestamp) || 0;
  if (ts > s.last) s.last = ts;
  if (s.agent === 'claude') {
    s.id ||= m.sessionId ?? '';
    s.cwd ||= m.cwd ?? '';
    if (m.type === 'user' && !s.title) { const c = m.message?.content; s.title = title(typeof c === 'string' ? c : c?.find?.((x) => x.type === 'text')?.text); }
    const u = m.type === 'assistant' && m.message?.usage;
    // One reply is logged several times while it streams; the last line has the final count.
    if (u && ts && m.message.model !== '<synthetic>') s.seen.set(`${m.message.id}:${m.requestId}`, [ts, m.message.model, { input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 }]);
    return;
  }
  const p = m.payload ?? {};
  if (m.type === 'session_meta') { s.id ||= p.id ?? ''; s.cwd ||= p.cwd ?? ''; }
  if (m.type === 'turn_context') { s.model = p.model ?? s.model; s.cwd ||= p.cwd ?? ''; }
  if (m.type === 'event_msg' && p.type === 'user_message') s.title ||= title(p.message);
  const now = m.type === 'event_msg' && p.type === 'token_count' && p.info?.total_token_usage;
  if (!now || !ts) return; // running totals, so count the difference
  const d = (k) => Math.max(0, (now[k] ?? 0) - (s.total?.[k] ?? 0));
  const cached = d('cached_input_tokens');
  count(s, ts, s.model, { input: Math.max(0, d('input_tokens') - cached), cached, output: d('output_tokens') });
  s.total = now;
}
async function read(file, agent, s = fresh(agent)) {
  let rest = []; let size = 0; // what has come of a line that has not ended
  const line = (b) => { try { take(s, JSON.parse(b.toString('utf8'))); return true; } catch { return false; } };
  for await (const chunk of createReadStream(file, { start: s.at, highWaterMark: 1 << 18 })) {
    let from = 0;
    for (let i = chunk.indexOf(10); i >= 0; i = chunk.indexOf(10, from)) {
      const part = chunk.subarray(from, i); line(rest.length ? Buffer.concat([...rest, part]) : part); s.at += size + part.length + 1; rest = []; size = 0; from = i + 1;
    }
    if (from < chunk.length) { rest.push(chunk.subarray(from)); size += chunk.length - from; }
  }
  if (size && line(Buffer.concat(rest))) s.at += size; // a last line still being written waits for the next time
  return s;
}
function session({ seen, model, total, at, ...s }) {
  const out = { ...s, days: { ...s.days }, models: structuredClone(s.models) };
  for (const [ts, m, t] of seen.values()) count(out, ts, m ?? 'unknown', t);
  out.tokens = Object.values(out.days).reduce((a, b) => a + b, 0);
  return out;
}

export async function usage({ days = 30, home = os.homedir(), env = process.env } = {}) {
  const since = Date.now() - days * 864e5;
  // Some people keep one folder per account (.claude-work, .claude-home). All of them count.
  const more = (await readdir(home).catch(() => [])).filter((n) => /^\.(claude|codex)([-_]|$)/.test(n)); const dirs = (agent, own) => [...new Set([...(own ? [own] : []), ...more.filter((n) => n.startsWith(`.${agent}`)).map((n) => path.join(home, n))])];
  const roots = [...dirs('claude', env.CLAUDE_CONFIG_DIR).map((d) => ['claude', path.join(d, 'projects'), d]), ...dirs('codex', env.CODEX_HOME).map((d) => ['codex', path.join(d, 'sessions'), d])]; const seen = new Set();
  const sessions = [];
  for (const [agent, root, config] of roots) {
    const real = await realpath(root).catch(() => null); if (!real || seen.has(real)) continue; seen.add(real);
    for (const f of await walk(root)) {
      const st = await stat(f).catch(() => null);
      if (!st || st.mtimeMs < since) continue;
      const key = `${st.mtimeMs}:${st.size}`;
      let hit = cache.get(f);
      if (hit?.key !== key) { const s = await read(f, agent, hit?.s && st.size >= hit.s.at ? hit.s : undefined).catch(() => null); hit = { key, s, session: s && session(s) }; cache.set(f, hit); }
      if (hit.session?.id && hit.session.last >= since) sessions.push({ ...hit.session, config });
    }
  }
  sessions.sort((a, b) => b.last - a.last);
  return { days, sessions };
}
