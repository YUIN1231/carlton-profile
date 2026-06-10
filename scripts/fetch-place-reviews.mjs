// Fetch Google Maps reviews for places in data/places.json via Apify's
// Google Maps Reviews Scraper (solidcode/google-maps-reviews-scraper).
// Usage:
//   node scripts/fetch-place-reviews.mjs            # all places
//   node scripts/fetch-place-reviews.mjs <slug>     # single place (for testing)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // .env is optional if APIFY_API_TOKEN is set some other way
}

const APIFY_TOKEN = process.env.APIFY_API_TOKEN;
const ACTOR = 'solidcode~google-maps-reviews-scraper';
const MAX_REVIEWS_PER_PLACE = 100;

if (!APIFY_TOKEN) {
  console.error('Missing APIFY_API_TOKEN. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

async function fetchReviews(searchQuery) {
  const url = `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?token=${APIFY_TOKEN}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      searchQueries: [searchQuery],
      maxReviewsPerPlace: MAX_REVIEWS_PER_PLACE,
      sortBy: 'newest',
      language: 'en',
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

async function main() {
  const { places } = JSON.parse(await readFile(path.join(ROOT, 'data', 'places.json'), 'utf-8'));
  const targetSlug = process.argv[2];
  const targets = targetSlug ? places.filter((p) => p.slug === targetSlug) : places;
  if (targets.length === 0) {
    console.error(`No place found with slug "${targetSlug}" in data/places.json`);
    process.exit(1);
  }

  const outDir = path.join(ROOT, 'data', 'place-reviews');
  await mkdir(outDir, { recursive: true });

  for (const place of targets) {
    console.log(`Fetching reviews for ${place.name}...`);
    try {
      const reviews = await fetchReviews(place.search_query);
      const out = {
        slug: place.slug,
        name: place.name,
        search_query: place.search_query,
        fetched_at: new Date().toISOString(),
        review_count: reviews.length,
        reviews,
      };
      const outFile = path.join(outDir, `${place.slug}.json`);
      await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
      console.log(`  -> ${reviews.length} reviews saved to data/place-reviews/${place.slug}.json`);
    } catch (err) {
      console.error(`  -> failed: ${err.message}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
