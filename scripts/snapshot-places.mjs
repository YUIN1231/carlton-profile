// Saves a dated snapshot of data/places.json (place_id, name, category) so
// later runs can be diffed to detect new/closed places (churn tracking).
// Generic across areas: works on any places.json with a `places` array
// containing place_id/name/category fields.
// Usage: node scripts/snapshot-places.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

async function main() {
  const placesFile = path.join(ROOT, 'data', 'places.json');
  const data = JSON.parse(await readFile(placesFile, 'utf-8'));

  const snapshotDir = path.join(ROOT, 'data', 'snapshots');
  await mkdir(snapshotDir, { recursive: true });

  const date = new Date().toISOString().slice(0, 10);
  const snapshotFile = path.join(snapshotDir, `${date}.json`);

  const slim = data.places
    .filter((p) => p.place_id)
    .map((p) => ({
      place_id: p.place_id,
      slug: p.slug,
      name: p.name,
      category: p.category,
    }));

  await writeFile(snapshotFile, JSON.stringify({ date, places: slim }, null, 2) + '\n', 'utf-8');
  console.log(`Saved snapshot: data/snapshots/${date}.json (${slim.length} places)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
