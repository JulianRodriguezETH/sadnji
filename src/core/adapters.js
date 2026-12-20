// How to launch each CLI and how to read what it prints.
// The prompt always goes through stdin, never through argv, so nothing the
// user types can be read as a flag or by a shell.

import { named } from './models.js';

const SESSION = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;

/** role: 'write' may edit files in its worktree, 'read' may only look. */
export function command(agent, { role, session, allow, dirs = [], images = [], model, effort, lone } = {}) {
  if (session && !SESSION.test(session)) throw new Error('Bad session id');
  const which = named(model) ? ['--model', model] : [];
  if (agent === 'claude') {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', ...which];
    if (role === 'read') args.push('--tools', 'Read,Grep,Glob', '--strict-mcp-config'); // no MCP servers: fewer tokens, nothing to act with
    else { args.push('--permission-mode', 'acceptEdits'); if (lone) args.push('--strict-mcp-config'); } // nobody is there to allow a connector, and their descriptions cost tokens in every message
    if (role !== 'read' && allow?.length) args.push('--allowedTools', ...allow.map((b) => { if (!/^[a-z][a-z-]{1,30}$/.test(b)) throw new Error('Bad tool'); return `Bash(${b}:*)`; }));
    for (const d of dirs) args.push('--add-dir', d); // the copies of what the user dropped
    if (session) args.push('--resume', session);
    return { bin: 'claude', args };
  }
  if (agent === 'codex') {
    const args = ['exec', '--json', '--sandbox', role === 'read' ? 'read-only' : 'workspace-write', ...which, ...(['low', 'medium', 'high'].includes(effort) ? ['-c', `model_reasoning_effort="${effort}"`] : [])];
    if (session) args.push('resume', session);
    for (const i of images) { if (!i.includes(',')) args.push(`--image=${i}`); } // it splits on commas. The path is in the message too
    args.push('-');
    return { bin: 'codex', args };
  }
  throw new Error(`Unknown agent ${agent}`);
}

const clip = (s, n = 160) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const base = (p) => String(p ?? '').split(/[\\/]/).pop();

const CLAUDE_TOOLS = { Edit: 'edit', Write: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Bash: 'run', Read: 'read', Glob: 'search', Grep: 'search', WebSearch: 'search', WebFetch: 'search' };

/** Turns one line of CLI output into zero or more plain events. */
export function parse(agent, line) {
  let m;
  try { m = JSON.parse(line); } catch { return []; }
  if (!m || typeof m !== 'object') return [];
  return agent === 'claude' ? parseClaude(m) : parseCodex(m);
}

function parseClaude(m) {
  if (m.type === 'system' && m.subtype === 'init') return [{ kind: 'start', session: m.session_id, model: m.model }];
  if (m.type === 'assistant') {
    return (m.message?.content ?? []).flatMap((c) => {
      if (c.type === 'text' && c.text?.trim()) return [{ kind: 'text', text: c.text }];
      if (c.type === 'tool_use') {
        const i = c.input ?? {};
        return [{ kind: 'tool', tool: CLAUDE_TOOLS[c.name] ?? 'other', target: clip(base(i.file_path ?? i.path) || i.command || i.pattern || i.query || c.name) }];
      }
      return [];
    });
  }
  if (m.type === 'result') {
    const u = m.usage ?? {};
    const ok = !m.is_error && (m.subtype ?? 'success') === 'success';
    return [{ kind: 'end', ok, session: m.session_id, text: m.result ?? '', error: ok ? null : clip(m.result || m.subtype, 400),
      tokens: { input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 } }];
  }
  return [];
}

function parseCodex(m) {
  if (m.type === 'thread.started') return [{ kind: 'start', session: m.thread_id }];
  const it = m.item;
  if (m.type === 'item.started' && it?.type === 'command_execution') return [{ kind: 'tool', tool: 'run', target: clip(it.command) }];
  if (m.type === 'item.completed' && it) {
    if (it.type === 'agent_message') return [{ kind: 'text', text: it.text ?? '' }];
    if (it.type === 'file_change') return (it.changes ?? []).map((c) => ({ kind: 'tool', tool: 'edit', target: clip(base(c.path)) }));
    if (it.type === 'web_search') return [{ kind: 'tool', tool: 'search', target: clip(it.query) }];
    if (it.type === 'mcp_tool_call') return [{ kind: 'tool', tool: 'other', target: clip(it.tool) }];
    return [];
  }
  if (m.type === 'turn.completed') {
    const u = m.usage ?? {};
    const cached = u.cached_input_tokens ?? 0;
    return [{ kind: 'end', ok: true, tokens: { input: Math.max(0, (u.input_tokens ?? 0) - cached), cached, output: u.output_tokens ?? 0 } }];
  }
  if (m.type === 'turn.failed') return [{ kind: 'end', ok: false, error: clip(m.error?.message ?? 'Codex stopped', 400) }];
  if (m.type === 'error') return [{ kind: 'warn', text: clip(m.message, 400) }];
  return [];
}

/** Reviewers must end with a verdict line. No clear verdict counts as "changes". */
export function verdict(text) {
  const all = [...String(text).matchAll(/^\W*VERDICT:\s*\W*(APPROVED|CHANGES)\b/gim)];
  return all.length ? all.at(-1)[1].toUpperCase() : 'CHANGES';
}
