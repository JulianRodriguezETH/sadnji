// Which model each agent uses. Codex knows its own list, so it is asked. Claude has a name for the
// newest of each family, so there is nothing to keep up to date here.
import { execFile } from 'node:child_process';

const CLAUDE = [['fable', 'Fable', 'The hardest and longest tasks'], ['opus', 'Opus', 'Complex work'], ['sonnet', 'Sonnet', 'Everyday coding'], ['haiku', 'Haiku', 'Quick and simple tasks']].map(([id, name, about]) => ({ id, name, about }));
const NAME = /^[A-Za-z0-9][A-Za-z0-9._:/[\]-]{0,80}$/;

/** A name that is safe to hand to a CLI, or null for the one it uses by itself. */
export function named(id) { if (id === null || id === undefined || id === '') return null; if (typeof id !== 'string' || !NAME.test(id)) throw new Error('That is not the name of a model.'); return id; }

/** [{ id, name, about }] of what this account can use. No tokens are spent. */
export async function models(agent, env = process.env) {
  if (agent === 'claude') return CLAUDE;
  const ask = (...more) => new Promise((ok) => { execFile('codex', ['debug', 'models', ...more], { env, timeout: 12_000, maxBuffer: 32 << 20, windowsHide: true, shell: process.platform === 'win32' }, (e, out) => ok(e ? null : read(out))); }); return (await ask()) ?? (await ask('--bundled')) ?? [];
}

export function read(text) {
  let all; try { all = JSON.parse(text.slice(text.indexOf('{'))).models; } catch { return null; } if (!Array.isArray(all)) return null;
  const out = all.filter((m) => m && m.visibility !== 'hide' && typeof m.slug === 'string' && NAME.test(m.slug)).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)).map((m) => ({ id: m.slug, name: String(m.display_name ?? m.slug).slice(0, 40), about: String(m.description ?? '').slice(0, 120) })); return out.length ? out : null;
}
