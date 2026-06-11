// Fetch a multi-month time series of Lygon St pedestrian counts (City of
// Melbourne Pedestrian Counting System) for cross-referencing with the
// academic calendar and churn log. Writes data/pedestrian-traffic-history.json.
// This is a separate file from pedestrian-traffic.json (which holds just the
// latest month) so the dashboard's existing usage isn't affected.
// Usage: node scripts/fetch-pedestrian-history.mjs
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets';
const DATASET = 'pedestrian-counting-system-monthly-counts-per-hour';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'data', 'pedestrian-traffic-history.json');

const SENSORS = {
  Lyg309_T: 'Lygon St near Grattan St (University of Melbourne end)',
  Lyg161_T: 'Lygon St near Queensberry St (CBD-facing end)',
};

// Earliest data available for these sensors starts 2024-06-11; first full month is 2024-07.
const START = '2024-07';

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function monthlyTotal(sensorName, start, end) {
  const url = `${BASE}/${DATASET}/records` +
    `?where=sensor_name="${sensorName}" and sensing_date>=date'${start}' and sensing_date<date'${end}'` +
    `&select=sum(pedestriancount) as total`;
  const data = await getJson(url);
  return data.results[0]?.total ?? 0;
}

function monthRange(startLabel, endLabelExclusive) {
  const months = [];
  let [y, m] = startLabel.split('-').map(Number);
  const [endY, endM] = endLabelExclusive.split('-').map(Number);
  while (y < endY || (y === endY && m < endM)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return months;
}

async function main() {
  const latestUrl = `${BASE}/${DATASET}/records?where=sensor_name="Lyg309_T"&group_by=sensing_date&order_by=sensing_date desc&limit=1`;
  const latest = await getJson(latestUrl);
  const latestDate = new Date(latest.results[0].sensing_date);
  const lastFullYear = latestDate.getUTCMonth() === 0 ? latestDate.getUTCFullYear() - 1 : latestDate.getUTCFullYear();
  const lastFullMonth = latestDate.getUTCMonth() === 0 ? 12 : latestDate.getUTCMonth();
  let endY = lastFullYear;
  let endM = lastFullMonth + 1;
  if (endM > 12) { endM = 1; endY += 1; }
  const END_EXCLUSIVE = `${endY}-${String(endM).padStart(2, '0')}`;

  const months = monthRange(START, END_EXCLUSIVE);
  const series = [];

  for (const month of months) {
    const start = `${month}-01`;
    const [y, m] = month.split('-').map(Number);
    const nextM = m === 12 ? 1 : m + 1;
    const nextY = m === 12 ? y + 1 : y;
    const end = `${nextY}-${String(nextM).padStart(2, '0')}-01`;

    const counts = {};
    for (const sensorName of Object.keys(SENSORS)) {
      counts[sensorName] = await monthlyTotal(sensorName, start, end);
    }
    series.push({ month, ...counts });
    console.log(`${month}: ${JSON.stringify(counts)}`);
  }

  const out = {
    _source: 'com-pedestrian-counting-system (see sources.json)',
    dataset: DATASET,
    sensors: SENSORS,
    fetched_at: new Date().toISOString(),
    months: series,
  };

  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`\nWrote ${OUT} (${series.length} months)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
