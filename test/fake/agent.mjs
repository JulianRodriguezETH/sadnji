#!/usr/bin/env node
// Stands in for both CLIs in tests. It speaks their real output formats.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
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
else if (readOnly && prompt.startsWith('Plan the work for a project')) text = process.env.FAKE_NOPLAN ? 'I do not know.' : /vague/.test(prompt) && !/Answers from the user/.test(prompt) ? 'NOT ENOUGH: It does not say what it is for.\n\nASK 1 | Who uses it?\n- My team\n- Everyone\n\n**ASK 2 | What does it keep?**\n- Notes' : `SAY: A small shop.\nSETUP: NONE\nTESTS: \`${process.env.FAKE_TESTS ?? 'node --test'}\`\n\nPART 1 | DONE | 1 | The base\nWhat there was.\n\n**PART 2 | TODO | 2 | Add a thing**\nIt adds a thing.\nAnd it works.\nPART 3 | TODO | 1 | Read prices such as $15 and $1.50\nAs the file says.`;
else if (readOnly && prompt.startsWith('You are in charge of a project, and')) text = process.env.FAKE_SEES ? 'thing.js: it forgets the empty case\nVERDICT: CHANGES' : 'VERDICT: APPROVED';
else if (readOnly && prompt.startsWith('A project was just built')) text = process.env.FAKE_MISSING ? 'PART 1 | TODO | 1 | What was forgotten\nIt was in the file.' : 'NOTHING MISSING';
else if (readOnly && prompt.includes('You are in charge here')) text = /\?\s*$/m.test(prompt.split('You are in charge')[0].trim()) ? 'It is a shop.' : 'I keep it small.\n\n**TASK 1: Make the base**\nWHAT: write base.js\nDONE: it exists\n\nTASK 2: Finish it\nWHAT: write the rest\nDONE: it runs';
else if (readOnly && / says task \d+ is done/.test(prompt)) { const n = Number(prompt.match(/says task (\d+)/)[1]); const tries = process.env.FAKE_PICKY === String(n) ? 9 : n === 2 ? 1 : 0; const f = `${process.env.FAKE_LOG}.look${n}`; const seen = existsSync(f) ? readFileSync(f, 'utf8').length : 0; writeFileSync(f, 'x'.repeat(seen + 1)); text = seen < tries ? 'codex.js: it misses the empty case\nVERDICT: CHANGES' : `${process.env.FAKE_REPLAN && n === 1 ? 'TASK 2: Another way\nWHAT: do it like this\nDONE: it runs\n' : ''}Good.\nFOR THE USER: Both parts are ready.\nVERDICT: APPROVED`; }
else if (prompt.includes('gives you the next task') || prompt.includes('is in charge and has split')) { const f = `part${prompt.match(/TASK (\d+) of/)[1]}.txt`; writeFileSync(f, `${me}\n`); text = `${f} is done.`; }
else if (prompt.includes('checked it and it is not ready')) { writeFileSync('redone.txt', `${me}\n`); text = 'Fixed.'; }
else if (prompt.includes('do it yourself now')) { writeFileSync('boss.txt', `${me}\n`); text = 'I finished it myself.'; }
else if (readOnly) text = prompt.includes(`fix${round - 1}`) || round === 1 ? 'Good.\nVERDICT: APPROVED' : 'app.js: missing case\nVERDICT: CHANGES';
else if (prompt.includes('reviewed your change')) { let i = 1; while (existsSync(`fix${i}.txt`)) i++; writeFileSync(`fix${i}.txt`, `fix${i}\n`); }
else if (prompt.includes('test command failed')) writeFileSync('pass', '');
else if (/(^|\n)Read prices/.test(prompt)) { // two versions that contradict each other, then the ruling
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
