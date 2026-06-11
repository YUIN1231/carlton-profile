// Cross-reference each place's claimed "busy times" (data/busy-periods.json,
// extracted from review text) against Lygon St's actual foot-traffic rhythm
// (data/pedestrian-hourly-profile.json). Classifies places as:
//   - "destination": busy when the area overall is comparatively quiet
//     (their crowd isn't just passers-by - people come specifically for them)
//   - "foot_traffic_driven": busy exactly when area foot traffic peaks
//   - "mixed": claims span both quiet and busy area times
// Writes data/busy-cross-reference.json.
// Usage: node scripts/cross-reference-busy.mjs
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

async function readJson(file) {
  return JSON.parse(await readFile(path.join(ROOT, 'data', file), 'utf-8'));
}

async function main() {
  const pedestrian = await readJson('pedestrian-hourly-profile.json');
  const busy = await readJson('busy-periods.json');

  const buckets = pedestrian.time_of_day_buckets;
  const bucketNames = Object.keys(buckets);
  const overallAvg = bucketNames.reduce((s, b) => s + buckets[b], 0) / bucketNames.length;

  const bucketIndex = {};
  for (const b of bucketNames) bucketIndex[b] = buckets[b] / overallAvg;

  const result = {};
  for (const b of bucketNames) {
    result[b] = {
      area_pedestrian_avg: buckets[b],
      area_pedestrian_index: bucketIndex[b],
      places_claiming_busy: [],
    };
  }

  const destination = [];
  const footTrafficDriven = [];
  const mixed = [];

  for (const [slug, place] of Object.entries(busy.places)) {
    if (!place.has_signal || place.time_buckets.length === 0) continue;

    for (const b of place.time_buckets) {
      if (result[b]) {
        result[b].places_claiming_busy.push({ slug, name: place.name, day_types: place.day_types });
      }
    }

    const indices = place.time_buckets.map((b) => bucketIndex[b]).filter((v) => v != null);
    const allQuiet = indices.every((i) => i < 1);
    const allBusy = indices.every((i) => i >= 1);
    const entry = { slug, name: place.name, time_buckets: place.time_buckets, day_types: place.day_types };
    if (allQuiet) destination.push(entry);
    else if (allBusy) footTrafficDriven.push(entry);
    else mixed.push(entry);
  }

  const out = {
    _description: 'Cross-reference of place-profile "busy times" claims (extracted from review text via extract-busy-periods.mjs) against Lygon St pedestrian sensor rhythm (fetch-pedestrian-hourly-profile.mjs).',
    generated_at: new Date().toISOString(),
    area_profile_period: pedestrian.period,
    area_weekday_vs_weekend: pedestrian.weekday_vs_weekend,
    buckets: result,
    destination_venues: destination,
    foot_traffic_driven_venues: footTrafficDriven,
    mixed_venues: mixed,
  };

  const outFile = path.join(ROOT, 'data', 'busy-cross-reference.json');
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${outFile}`);
  console.log(`destination: ${destination.length}, foot_traffic_driven: ${footTrafficDriven.length}, mixed: ${mixed.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
