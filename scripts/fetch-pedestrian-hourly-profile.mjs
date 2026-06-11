// Build a "rhythm of the day" profile for Lygon St (Carlton) from the City of
// Melbourne Pedestrian Counting System: average pedestrian count by hour of
// day, plus a weekday vs weekend comparison, for the most recently completed
// month. Used to cross-reference against place-profile "busy times" claims.
// Writes data/pedestrian-hourly-profile.json.
// Usage: node scripts/fetch-pedestrian-hourly-profile.mjs
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets';
const DATASET = 'pedestrian-counting-system-monthly-counts-per-hour';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'data', 'pedestrian-hourly-profile.json');

const SENSORS = ['Lyg309_T', 'Lyg161_T'];

// Time-of-day buckets used to match against free-text "busy times" descriptions.
const BUCKETS = {
  late_night: [21, 22, 23, 0, 1, 2, 3, 4, 5],
  morning: [6, 7, 8, 9, 10, 11],
  midday: [12, 13, 14],
  afternoon: [15, 16, 17],
  evening: [18, 19, 20],
};

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function latestFullMonth() {
  const url = `${BASE}/${DATASET}/records?group_by=sensing_date&order_by=sensing_date desc&limit=1`;
  const data = await getJson(url);
  const latest = new Date(data.results[0].sensing_date);
  const year = latest.getUTCMonth() === 0 ? latest.getUTCFullYear() - 1 : latest.getUTCFullYear();
  const month = latest.getUTCMonth() === 0 ? 12 : latest.getUTCMonth();
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const end = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
  return { start, end, label: start.slice(0, 7) };
}

async function hourOfDayAverages(sensorName, start, end) {
  const url = `${BASE}/${DATASET}/records` +
    `?where=sensor_name="${sensorName}" and sensing_date>=date'${start}' and sensing_date<date'${end}'` +
    `&group_by=hourday&select=hourday,avg(pedestriancount) as avg_count&order_by=hourday&limit=24`;
  const data = await getJson(url);
  const byHour = new Array(24).fill(0);
  for (const row of data.results) byHour[row.hourday] = row.avg_count;
  return byHour;
}

async function dailyTotals(sensorName, start, end) {
  const url = `${BASE}/${DATASET}/records` +
    `?where=sensor_name="${sensorName}" and sensing_date>=date'${start}' and sensing_date<date'${end}'` +
    `&group_by=sensing_date&select=sensing_date,sum(pedestriancount) as total&order_by=sensing_date&limit=31`;
  const data = await getJson(url);
  return data.results.map((r) => ({ date: r.sensing_date.slice(0, 10), total: r.total }));
}

function bucketAverages(hourOfDay) {
  const out = {};
  for (const [bucket, hours] of Object.entries(BUCKETS)) {
    out[bucket] = hours.reduce((s, h) => s + hourOfDay[h], 0) / hours.length;
  }
  return out;
}

function isWeekend(dateStr) {
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

async function main() {
  const { start, end, label } = await latestFullMonth();

  const hourOfDayCombined = new Array(24).fill(0);
  let weekdayTotal = 0, weekdayDays = 0, weekendTotal = 0, weekendDays = 0;

  for (const sensorName of SENSORS) {
    const hours = await hourOfDayAverages(sensorName, start, end);
    for (let h = 0; h < 24; h++) hourOfDayCombined[h] += hours[h];

    for (const { date, total } of await dailyTotals(sensorName, start, end)) {
      if (isWeekend(date)) { weekendTotal += total; weekendDays += 1; }
      else { weekdayTotal += total; weekdayDays += 1; }
    }
  }

  const out = {
    _source: 'com-pedestrian-counting-system (see sources.json)',
    dataset: DATASET,
    sensors: SENSORS,
    period: { month: label, start, end },
    fetched_at: new Date().toISOString(),
    hour_of_day_avg: hourOfDayCombined,
    time_of_day_buckets: bucketAverages(hourOfDayCombined),
    weekday_vs_weekend: {
      weekday_avg_daily_total: weekdayDays ? weekdayTotal / weekdayDays : null,
      weekend_avg_daily_total: weekendDays ? weekendTotal / weekendDays : null,
    },
  };

  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${OUT} (${label})`);
  console.log(`Time-of-day buckets:`, out.time_of_day_buckets);
  console.log(`Weekday vs weekend daily avg:`, out.weekday_vs_weekend);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
