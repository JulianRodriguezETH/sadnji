// The patch is the program: this file turns cables into steps.
// Pure functions, no I/O, shared by the app, the demo and the tests.

export const AGENTS = ['claude', 'codex'];
export const NAMES = { in: 'Prompt', claude: 'Claude', codex: 'Codex', test: 'Test', out: 'Out' };
export const MODULES = ['in', 'claude', 'codex', 'test', 'out'];

export const PATCHES = [
  { id: 'mix', name: 'Mix', hint: 'Both build apart, then you mix the two versions',
    cables: [['in', 'claude'], ['in', 'codex'], ['claude', 'out'], ['codex', 'out']] },
  { id: 'relay', name: 'Relay', hint: 'One builds, the other reviews until it passes',
    cables: [['in', 'claude'], ['claude', 'codex'], ['codex', 'claude'], ['claude', 'out']] },
  { id: 'fuse', name: 'Fuse', hint: 'Both build, then one merges the best of each',
    cables: [['in', 'claude'], ['in', 'codex'], ['codex', 'claude'], ['claude', 'out']] },
  { id: 'handoff', name: 'Handoff', hint: 'One starts, the other finishes',
    cables: [['in', 'codex'], ['codex', 'claude'], ['claude', 'out']] },
];

const other = (a) => (a === 'claude' ? 'codex' : 'claude');

/** Can this cable exist at all? */
export function canPlug(from, to) {
  return MODULES.includes(from) && MODULES.includes(to) && from !== to && from !== 'out' && to !== 'in'
    && !(from === 'in' && (to === 'test' || to === 'out'));
}

/**
 * @param {[string,string][]} cables
 * @returns {{ok:true,mode:string,lanes:string[],groups:object[][],say:string}|{ok:false,error:string}}
 * groups run one after another; steps inside a group run at the same time.
 * A lane is one isolated git worktree, named after the agent that owns it.
 */
export function plan(cables, { rounds = 2 } = {}) {
  if (!Array.isArray(cables) || !cables.every((c) => Array.isArray(c) && canPlug(c[0], c[1])))
    return { ok: false, error: 'This patch has a cable that does not fit.' };
  const has = (a, b) => cables.some(([x, y]) => x === a && y === b);
  const reaches = (a) => has(a, 'out') || (has(a, 'test') && has('test', 'out'));
  const N = NAMES;
  const starts = AGENTS.filter((a) => has('in', a));
  if (!starts.length) return { ok: false, error: 'Plug Prompt into Claude or Codex.' };

  const groups = [];
  let finals; // [{lane, agent}] agent = who touched the lane last
  let mode;
  let say;

  if (starts.length === 2) {
    groups.push(starts.map((a) => ({ op: 'build', agent: a, lane: a })));
    const a2b = has('claude', 'codex');
    const b2a = has('codex', 'claude');
    if (a2b && b2a) {
      mode = 'trade';
      groups.push(starts.map((a) => ({ op: 'learn', agent: a, lane: a, from: other(a) })));
      finals = starts.filter(reaches).map((a) => ({ lane: a, agent: a }));
      say = 'Both build at once, read each other’s work, improve their own. Then the two are mixed.';
    } else if (a2b || b2a) {
      mode = 'fuse';
      const boss = a2b ? 'codex' : 'claude';
      groups.push([{ op: 'fuse', agent: boss, lane: boss, from: other(boss) }]);
      finals = reaches(boss) ? [{ lane: boss, agent: boss }] : [];
      say = `Both build at once. ${N[boss]} merges the best of each into one result.`;
    } else {
      mode = 'mix';
      finals = starts.filter(reaches).map((a) => ({ lane: a, agent: a }));
      say = 'Both build it apart. Then the two are mixed.';
    }
    if (!finals.length) return { ok: false, error: 'Plug an agent into Out to get a result.' };
  } else {
    const a = starts[0];
    const b = other(a);
    groups.push([{ op: 'build', agent: a, lane: a }]);
    if (has(a, b) && has(b, a)) {
      mode = 'relay';
      groups.push([{ op: 'loop', agent: b, builder: a, lane: a, max: rounds }]);
      if (!reaches(a) && !reaches(b)) return { ok: false, error: `Plug ${N[a]} or ${N[b]} into Out to get a result.` };
      finals = [{ lane: a, agent: a }];
      say = `${N[a]} builds. ${N[b]} reviews and sends it back, up to ${rounds} ${rounds === 1 ? 'time' : 'times'}.`;
    } else if (has(a, b)) {
      mode = 'handoff';
      groups.push([{ op: 'finish', agent: b, lane: a, from: a }]);
      if (!reaches(b)) return { ok: false, error: `Plug ${N[b]} into Out to get a result.` };
      finals = [{ lane: a, agent: b }];
      say = `${N[a]} starts. ${N[b]} picks up the same files and finishes.`;
    } else {
      mode = 'solo';
      if (!reaches(a)) return { ok: false, error: `Plug ${N[a]} into Out to get a result.` };
      finals = [{ lane: a, agent: a }];
      say = `${N[a]} builds alone.`;
    }
  }

  const tests = finals
    .filter((f) => has(f.agent, 'test') || (mode === 'relay' && has(other(f.agent), 'test')))
    .map((f) => ({ op: 'test', lane: f.lane, agent: f.agent, back: AGENTS.some((x) => has('test', x)), max: 2 }));
  if (tests.length) {
    groups.push(tests);
    say += tests[0].back ? ' Tests run last, and failures go back to be fixed.' : ' Tests run last.';
  }
  return { ok: true, mode, lanes: starts.filter((a) => groups[0].some((s) => s.lane === a)), finals: finals.map((f) => f.lane), groups, say };
}
