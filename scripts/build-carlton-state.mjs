// Build data/carlton-state.json — a "state snapshot" of Carlton combining:
//  - latest available weather reading (Argyle Square weather station)
//  - latest available park activity reading vs. its historical hourly average
//  - pedestrian traffic estimate for the current Melbourne hour/day-type
//  - academic calendar status for today
//
// This is the first layer of a longer-term "Carlton reproduction engine" —
// each future data source becomes another layer on the same snapshot.
// Usage: node scripts/build-carlton-state.mjs
import { writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const OUT = path.join(DATA_DIR, 'carlton-state.json');

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function readJson(file) {
  return JSON.parse(await readFile(path.join(DATA_DIR, file), 'utf-8'));
}

function melbourneParts(date) {
  const fmt = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne',
    hour: 'numeric',
    hour12: false,
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const map = {};
  for (const p of fmt.formatToParts(date)) map[p.type] = p.value;
  return {
    hour: parseInt(map.hour, 10) % 24,
    weekday: map.weekday,
    dateStr: `${map.year}-${map.month}-${map.day}`,
  };
}

function daysAgo(isoString, now) {
  return Math.round((now - new Date(isoString)) / 86400000);
}

async function getCurrentWeather(now) {
  const url = `${BASE}/meshed-sensor-type-1/records?select=time,airtemp,relativehumidity,windspeed,precipitation&order_by=time%20desc&limit=1`;
  const { results } = await getJson(url);
  const r = results[0];
  return {
    source: 'meshed-sensor-type-1 (Argyle Square weather station)',
    observed_at: r.time,
    staleness_days: daysAgo(r.time, now),
    air_temp_c: r.airtemp,
    relative_humidity_pct: r.relativehumidity,
    wind_speed: r.windspeed,
    precipitation: r.precipitation,
  };
}

async function getParkActivity(now) {
  const latestUrl = `${BASE}/meshed-sensor-type-3/records?select=time,visit,motion&order_by=time%20desc&limit=1`;
  const { results } = await getJson(latestUrl);
  const r = results[0];
  const hour = r.time.slice(11, 13);

  const avgUrl = `${BASE}/meshed-sensor-type-3/records?select=avg(visit)%20as%20avg_visit,%20avg(motion)%20as%20avg_motion,%20count(*)%20as%20n&where=date_format(time,%22HH%22)=%22${hour}%22%20and%20time%20%3E=%20date%272025-01-01%27`;
  const { results: avgResults } = await getJson(avgUrl);
  const avg = avgResults[0];

  return {
    source: 'meshed-sensor-type-3 (Argyle Square sound/motion stage)',
    observed_at: r.time,
    staleness_days: daysAgo(r.time, now),
    latest_reading: { visit: r.visit, motion: r.motion },
    historical_avg_for_this_hour: avg,
    relative_activity_vs_avg: avg.avg_visit > 0 ? r.visit / avg.avg_visit : null,
    note: 'comparison uses the raw sensor hour field for both sides, so it is internally consistent regardless of the timezone the sensor clock uses',
  };
}

function getAcademicStatus(calendar, parts) {
  const { dateStr } = parts;
  const yearData = calendar.years[dateStr.slice(0, 4)];
  if (!yearData) return { status: 'unknown', note: `no calendar data for ${dateStr.slice(0, 4)}` };

  for (const [semKey, sem] of Object.entries(yearData)) {
    if (sem.exams && dateStr >= sem.exams.start && dateStr <= sem.exams.end) {
      return { status: 'exam_period', semester: semKey, period: sem.exams };
    }
    if (sem.mid_semester_break && dateStr >= sem.mid_semester_break.start && dateStr <= sem.mid_semester_break.end) {
      return { status: 'mid_semester_break', semester: semKey, period: sem.mid_semester_break };
    }
    if (dateStr >= sem.teaching_start && dateStr <= sem.teaching_end) {
      return { status: 'teaching_period', semester: semKey, period: { start: sem.teaching_start, end: sem.teaching_end } };
    }
  }
  for (const lb of calendar.long_breaks || []) {
    if (dateStr >= lb.start && dateStr <= lb.end) {
      return { status: 'long_break', label: lb.label, period: lb };
    }
  }
  return { status: 'unknown', note: 'date falls outside defined calendar periods' };
}

function getPedestrianEstimate(profile, parts) {
  const isWeekend = parts.weekday === 'Saturday' || parts.weekday === 'Sunday';
  return {
    source: `pedestrian-hourly-profile.json (${profile.period.month})`,
    melbourne_hour: parts.hour,
    weekday: parts.weekday,
    is_weekend: isWeekend,
    expected_pedestrians_this_hour: profile.hour_of_day_avg[parts.hour],
    expected_daily_total: isWeekend
      ? profile.weekday_vs_weekend.weekend_avg_daily_total
      : profile.weekday_vs_weekend.weekday_avg_daily_total,
  };
}

(async () => {
  const now = new Date();
  const parts = melbourneParts(now);
  const [calendar, pedProfile] = await Promise.all([
    readJson('academic-calendar.json'),
    readJson('pedestrian-hourly-profile.json'),
  ]);
  const [weather, parkActivity] = await Promise.all([
    getCurrentWeather(now),
    getParkActivity(now),
  ]);

  const out = {
    _description: "Carlton state snapshot — first layer of a longer-term 'town reproduction engine'. Combines latest-available sensor reads with historical hourly patterns and academic calendar context. Sensor reads are NOT real-time (see staleness_days); treat as 'most recent observed state', not 'right now'.",
    generated_at: now.toISOString(),
    melbourne_local_time: parts,
    weather,
    park_activity: parkActivity,
    pedestrian_estimate: getPedestrianEstimate(pedProfile, parts),
    academic_calendar: getAcademicStatus(calendar, parts),
  };

  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${OUT}`);
  console.log(`Melbourne time: ${parts.dateStr} ${parts.weekday} ${parts.hour}:00`);
  console.log(`Weather: ${weather.air_temp_c}°C, humidity ${weather.relative_humidity_pct}% (observed ${weather.staleness_days} days ago)`);
  console.log(`Park activity vs hourly avg: ${parkActivity.relative_activity_vs_avg?.toFixed(2)}x (observed ${parkActivity.staleness_days} days ago)`);
  console.log(`Pedestrian estimate (this hour): ${out.pedestrian_estimate.expected_pedestrians_this_hour?.toFixed(0)}`);
  console.log(`Academic calendar: ${out.academic_calendar.status}`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
