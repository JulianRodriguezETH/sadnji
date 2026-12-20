/** How far a part is while it is being built: it moves with what the agents do, and never says it is done. */
const way = (x) => (x.state !== 'going' ? 0 : x.step >= 2 ? 0.85 : x.step === 1 ? 0.7 : 0.6 * (1 - Math.exp(-(x.acts ?? 0) / 40)));
/** How much of the project is there, from 0 to 100. 100 is only for when every part is done and checked against the file. */
export function percent(plan) {
  const all = plan?.parts?.reduce((n, x) => n + x.size, 0); if (!all) return 0; const done = plan.parts.reduce((n, x) => n + x.size * (x.state === 'done' ? 1 : Math.max(way(x), x.far ?? 0)), 0);
  return plan.state === 'done' ? 100 : Math.min(99, Math.floor((done / all) * 100));
}
