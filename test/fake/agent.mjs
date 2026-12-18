#!/usr/bin/env node
// Stands in for both CLIs in tests. It speaks their real output formats.
import { appendFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
const me = path.basename(process.argv[1]).replace(/\.\w+$/, '');
const args = process.argv.slice(2);
let prompt = '';
for await (const c of process.stdin) prompt += c;
appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ me, args, cwd: process.cwd(), prompt, account: process.env[me === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'] })}\n`);
if (process.env.FAKE_HANG) await new Promise((r) => setTimeout(r, 60000));
if (process.env.FAKE_BROKEN === me) { console.error('not signed in'); process.exit(1); }
const readOnly = args.includes('read-only') || args.includes('--tools');
const round = Number(process.env.FAKE_APPROVE_AT ?? 1);
let text = 'done';
if (readOnly) text = prompt.includes(`fix${round - 1}`) || round === 1 ? 'Good.\nVERDICT: APPROVED' : 'app.js: missing case\nVERDICT: CHANGES';
else if (prompt.includes('reviewed your change')) { let i = 1; while (existsSync(`fix${i}.txt`)) i++; writeFileSync(`fix${i}.txt`, `fix${i}\n`); }
else if (prompt.includes('test command failed')) writeFileSync('pass', '');
else writeFileSync(`${me}.js`, `// by ${me}\n`);
const out = (o) => console.log(JSON.stringify(o));
if (me === 'claude') {
  out({ type: 'system', subtype: 'init', session_id: 'claude-session-1', model: 'm' });
  out({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: 'claude-session-1', usage: { input_tokens: 5, output_tokens: 2 } });
} else {
  out({ type: 'thread.started', thread_id: 'codex-session-1' });
  out({ type: 'item.completed', item: { id: '1', type: 'agent_message', text } });
  out({ type: 'turn.completed', usage: { input_tokens: 5, cached_input_tokens: 0, output_tokens: 2 } });
}
