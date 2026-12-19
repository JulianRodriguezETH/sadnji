#!/usr/bin/env node
// Stands in for both CLIs in tests. It speaks their real output formats.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
const me = path.basename(process.argv[1]).replace(/\.\w+$/, '');
const args = process.argv.slice(2);
let prompt = '';
for await (const c of process.stdin) prompt += c;
appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ me, args, cwd: process.cwd(), prompt, account: process.env[me === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'] })}\n`);
if (process.env.FAKE_HANG) await new Promise((r) => setTimeout(r, 60000));
if (process.env.FAKE_STALL === `${me}:always` || (process.env.FAKE_STALL === `${me}:once` && !existsSync(`${process.env.FAKE_LOG}.stalled`))) { // the connection is lost right after it starts
  writeFileSync(`${process.env.FAKE_LOG}.stalled`, ''); console.log(me === 'claude' ? '{"type":"system","subtype":"init","session_id":"lost","model":"m"}' : '{"type":"thread.started","thread_id":"lost"}'); await new Promise((r) => setTimeout(r, 60000));
}
if (process.env.FAKE_LIMIT === `${me}:once` && !existsSync(`${process.env.FAKE_LOG}.out`)) { // it runs out of usage after writing half of it
  writeFileSync(`${process.env.FAKE_LOG}.out`, ''); writeFileSync('half.txt', 'half\n'); const text = `Claude usage limit reached|${Math.floor(Date.now() / 1000) + 2}`;
  if (me === 'claude') console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'On it' }] } })); console.log(JSON.stringify(me === 'claude' ? { type: 'result', subtype: 'success', is_error: true, result: text, session_id: 's' } : { type: 'turn.failed', error: { message: text } })); process.exit(1);
}
if (process.env.FAKE_LINGER) spawn('sleep', ['60'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref(); // something it left running holds the pipe open
if (process.env.FAKE_BROKEN === me) { console.error('not signed in'); process.exit(1); }
const readOnly = args.includes('read-only') || args.includes('--tools');
const round = Number(process.env.FAKE_APPROVE_AT ?? 1);
let text = 'done';
if (readOnly && prompt.includes('Rule on each one')) text = [...prompt.matchAll(/^POINT (\d+): "(.+)"$/gm)].map(([, n, name]) => `POINT ${n}: ${/^refuses \$15/.test(name) ? 'DROP | TASK | The task gives $15 as an example of a price.' : /words/.test(name) ? 'KEEP | SENSE | A word is not a price, and silence would hide the mistake.' : 'KEEP | TASK | The task gives $15 as an example of a price.'}`).join('\n');
else if (readOnly) text = prompt.includes(`fix${round - 1}`) || round === 1 ? 'Good.\nVERDICT: APPROVED' : 'app.js: missing case\nVERDICT: CHANGES';
else if (prompt.includes('reviewed your change')) { let i = 1; while (existsSync(`fix${i}.txt`)) i++; writeFileSync(`fix${i}.txt`, `fix${i}\n`); }
else if (prompt.includes('test command failed')) writeFileSync('pass', '');
else if (prompt.includes('Read prices')) { // two versions that contradict each other, then the ruling
  const head = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { price } from '../price.mjs';\n\n"; const t = (n, b) => `test('${n}', () => {\n  ${b}\n});\n`;
  if (prompt.includes('Make the ruling true')) writeFileSync('price.mjs', "export function price(text) {\n  const n = Number(text.replace('$', ''));\n  if (Number.isNaN(n)) throw new Error('Not a price');\n  return n;\n}\n");
  else { mkdirSync('test', { recursive: true }); writeFileSync('price.mjs', me === 'claude' ? "export const price = (text) => Number(text.replace('$', ''));\n" : "export function price(text) {\n  if (!/^\\$\\d+\\.\\d\\d$/.test(text)) throw new Error('Not a price');\n  return Number(text.slice(1));\n}\n"); writeFileSync('test/price.test.mjs', head + (me === 'claude' ? t('reads $15 without cents', "assert.equal(price('$15'), 15);") : t('refuses $15 without cents', "assert.throws(() => price('$15'));") + t('refuses words', "assert.throws(() => price('$abc'));"))); }
} else writeFileSync(`${me}.js`, `// by ${me}\n`);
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
