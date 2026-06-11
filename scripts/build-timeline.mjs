// Merges pedestrian-traffic-history.json (foot traffic), academic-calendar.json
// (UoM semester/break/exam periods) and churn-log.json (place open/close events)
// into a single month-keyed timeline: data/timeline.json.
// This is the "shared container" that separately-run data collectors feed into.
// Usage: node scripts/build-timeline.mjs
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(path.join(ROOT, 'data', file), 'utf-8'));
  } catch {
    return fallback;
  }
}

function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// start/end are 'YYYY-MM-DD' inclusive ranges; returns overlap days with `month` ('YYYY-MM').
function overlapDays(month, start, end) {
  const [y, m] = month.split('-').map(Number);
  const monthStart = Date.UTC(y, m - 1, 1);
  const monthEnd = Date.UTC(y, m, 0);
  const rangeStart = Date.parse(start);
  const rangeEnd = Date.parse(end);
  const lo = Math.max(monthStart, rangeStart);
  const hi = Math.min(monthEnd, rangeEnd);
  if (hi < lo) return 0;
  return Math.round((hi - lo) / 86400000) + 1;
}

function classifyMonth(month, calendar) {
  const candidates = [];
  for (const [year, sems] of Object.entries(calendar.years ?? {})) {
    for (const [semKey, sem] of Object.entries(sems)) {
      if (sem.teaching_start && sem.teaching_end) {
        candidates.push({ period: `${year} ${semKey} teaching`, days: overlapDays(month, sem.teaching_start, sem.teaching_end) });
      }
      if (sem.mid_semester_break) {
        candidates.push({ period: `${year} ${semKey} mid-semester break`, days: overlapDays(month, sem.mid_semester_break.start, sem.mid_semester_break.end) });
      }
      if (sem.exams) {
        candidates.push({ period: `${year} ${semKey} exams`, days: overlapDays(month, sem.exams.start, sem.exams.end) });
      }
    }
  }
  for (const lb of calendar.long_breaks ?? []) {
    candidates.push({ period: lb.label, days: overlapDays(month, lb.start, lb.end) });
  }
  candidates.sort((a, b) => b.days - a.days);
  const top = candidates[0];
  if (!top || top.days === 0) return null;
  return { period: top.period, days_in_period: top.days, days_in_month: daysInMonth(month) };
}

async function main() {
  const pedestrian = await readJson('pedestrian-traffic-history.json', null);
  const calendar = await readJson('academic-calendar.json', { years: {}, long_breaks: [] });
  const churn = await readJson('churn-log.json', { events: [] });

  if (!pedestrian) {
    console.error('Run scripts/fetch-pedestrian-history.mjs first.');
    process.exit(1);
  }

  const churnByMonth = new Map();
  for (const ev of churn.events) {
    const month = ev.to.slice(0, 7);
    const bucket = churnByMonth.get(month) ?? { opened: [], closed: [] };
    bucket.opened.push(...ev.opened);
    bucket.closed.push(...ev.closed);
    churnByMonth.set(month, bucket);
  }

  const months = pedestrian.months.map((m) => {
    const bySensor = Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'month'));
    const total = Object.values(bySensor).reduce((sum, v) => sum + v, 0);
    const churnEntry = churnByMonth.get(m.month);
    return {
      month: m.month,
      pedestrians_total: total,
      pedestrians_by_sensor: bySensor,
      academic_period: classifyMonth(m.month, calendar),
      churn: churnEntry
        ? { opened_count: churnEntry.opened.length, closed_count: churnEntry.closed.length, opened: churnEntry.opened, closed: churnEntry.closed }
        : { opened_count: 0, closed_count: 0, opened: [], closed: [] },
    };
  });

  const out = {
    _description: 'Monthly timeline combining Lygon St pedestrian traffic, UoM academic calendar periods, and place open/close churn events.',
    generated_at: new Date().toISOString(),
    months,
  };

  const outFile = path.join(ROOT, 'data', 'timeline.json');
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${outFile} (${months.length} months)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
