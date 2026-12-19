// When an account runs out, its CLI says so in words. This reads when it comes back.
const MIN = 60_000; const HOUR = 60 * MIN; const DAY = 24 * HOUR;
const OUT = /(?:usage|rate|session|weekly|daily|monthly|hour|message|request|token|spend(?:ing)?)[\s-]*limit|limit (?:was |has been |is )?(?:reached|exceeded|hit)|(?:hit|reached|exceeded) (?:your|the|its)\b.{0,40}\blimit|out of (?:extra )?(?:usage|credits|messages)|quota|too many requests|\b429\b/i;
const BUSY = /overloaded|at capacity|temporarily unavailable|\b(?:503|529)\b/i;
const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const UNIT = { d: DAY, h: HOUR, m: MIN, s: 1000 };

/** The moment to try again, or null when the problem is another one. It always waits a little longer than told. */
export function resumes(text, now = Date.now(), margin = 2 * MIN) {
  const t = String(text ?? ''); if (!OUT.test(t)) return BUSY.test(t) ? now + 5 * MIN : null;
  const at = when(t, now); return at && at > now && at < now + 32 * DAY ? at + margin : now + 30 * MIN;
}

function when(t, now) {
  const unix = t.match(/\|\s*(\d{10})(\d{3})?\b/); if (unix) return Number(unix[1]) * 1000;
  const span = t.match(/\b(?:in|after)\s+((?:(?:less than |about )?\d+(?:\.\d+)?\s*(?:d(?:ays?)?|h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?)\b[\s,]*(?:and\s+)?)+)/i);
  if (span) return now + [...span[1].matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi)].reduce((n, m) => n + Number(m[1]) * UNIT[m[2].toLowerCase()], 0);
  const iso = t.match(/\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)/); if (iso) return Date.parse(iso[0]);
  const clock = t.match(/\b(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\b/i) ?? t.match(/\b([01]?\d|2[0-3]):(\d\d)\b/); const date = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?!:)(?:st|nd|rd|th)?\b/i);
  if (!clock && !date) return null;
  const d = new Date(now); let h = clock ? Number(clock[1]) : 0; if (clock?.[3]) h = (h % 12) + (/p/i.test(clock[3]) ? 12 : 0);
  d.setHours(h, clock ? Number(clock[2] ?? 0) : 0, 0, 0);
  if (date) { d.setMonth(MONTH.indexOf(date[1].toLowerCase()), Number(date[2])); if (d.getTime() < now - 180 * DAY) d.setFullYear(d.getFullYear() + 1); } else if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}
