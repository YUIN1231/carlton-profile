// Refresh data/pedestrian-traffic.json from the City of Melbourne Pedestrian
// Counting System (sensors on/near Lygon Street, Carlton).
// Usage: node scripts/fetch-pedestrian-data.mjs
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets';
const DATASET = 'pedestrian-counting-system-monthly-counts-per-hour';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'data', 'pedestrian-traffic.json');

// Sensors identified as being on Lygon Street within/at the edge of Carlton
// (see README for how these were located via the sensor location bounding box).
const SENSORS = {
  Lyg309_T: 'Lygon St near Grattan St (University of Melbourne end)',
  Lyg161_T: 'Lygon St near Queensberry St (CBD-facing end)',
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
  // use the most recently completed calendar month
  const year = latest.getUTCMonth() === 0 ? latest.getUTCFullYear() - 1 : latest.getUTCFullYear();
  const month = latest.getUTCMonth() === 0 ? 12 : latest.getUTCMonth();
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const end = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
  return { start, end, label: start.slice(0, 7) };
}

async function monthlyTotal(sensorName, start, end) {
  const url = `${BASE}/${DATASET}/records` +
    `?where=sensor_name="${sensorName}" and sensing_date>=date'${start}' and sensing_date<date'${end}'` +
    `&select=sum(pedestriancount) as total`;
  const data = await getJson(url);
  return data.results[0]?.total ?? 0;
}

async function main() {
  const { start, end, label } = await latestFullMonth();

  const counts = [];
  for (const [sensorName, description] of Object.entries(SENSORS)) {
    const total = await monthlyTotal(sensorName, start, end);
    counts.push({ sensor_name: sensorName, description, [`pedestrians_${label}`]: total });
  }
  counts.sort((a, b) => b[`pedestrians_${label}`] - a[`pedestrians_${label}`]);

  const out = {
    _source: 'com-pedestrian-counting-system (see sources.json)',
    dataset: DATASET,
    month: label,
    fetched_at: new Date().toISOString(),
    rankings: {
      busiest_carlton_sensor: counts[0],
    },
    sensors: counts,
  };

  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${OUT}`);
  console.log(`Busiest Carlton pedestrian sensor (${label}): ${counts[0].sensor_name} — ${counts[0][`pedestrians_${label}`].toLocaleString()} pedestrians (${counts[0].description})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
