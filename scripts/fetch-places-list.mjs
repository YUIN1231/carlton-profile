// Discover places in Carlton VIC 3053 across many genres (cafe, restaurant,
// shop, gym, etc.) via Apify's Google Maps Scraper (compass/crawler-google-places),
// and merge results into data/places.json.
// Usage: node scripts/fetch-places-list.mjs
import { readFile, writeFile } from 'node:fs/promises';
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
const ACTOR = 'compass~crawler-google-places';
const MAX_PER_SEARCH = 20;
const POSTAL_CODE = '3053';

if (!APIFY_TOKEN) {
  console.error('Missing APIFY_API_TOKEN. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

// Genre-agnostic categories covering food/drink, retail, and services in Carlton.
// Round 1: 'cafe', 'restaurant', 'bar', 'pub', 'bakery', 'supermarket',
// 'convenience store', 'clothing store', 'bookstore', 'pharmacy', 'hair salon',
// 'gym', 'beauty salon', 'florist', 'wine shop' (already run, results merged).
const CATEGORIES = [
  'gelato shop', 'chinese restaurant', 'japanese restaurant', 'korean restaurant',
  'fast food restaurant', 'park', 'museum', 'night club', 'liquor store',
  'yoga studio', 'real estate agency',
];

async function searchCategory(category) {
  const url = `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?token=${APIFY_TOKEN}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      searchStringsArray: [`${category} in Carlton VIC 3053`],
      maxCrawledPlacesPerSearch: MAX_PER_SEARCH,
      language: 'en',
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

function slugify(name) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function uniqueSlug(base, used) {
  let slug = base || 'place';
  let i = 2;
  while (used.has(slug)) {
    slug = `${base}-${i}`;
    i += 1;
  }
  used.add(slug);
  return slug;
}

async function main() {
  const placesFile = path.join(ROOT, 'data', 'places.json');
  const data = JSON.parse(await readFile(placesFile, 'utf-8'));
  const existing = data.places;

  const usedSlugs = new Set(existing.map((p) => p.slug));
  const byPlaceId = new Map();
  const byNameLower = new Map(existing.map((p) => [p.name.toLowerCase(), p]));

  for (const category of CATEGORIES) {
    console.log(`Searching "${category} in Carlton VIC 3053"...`);
    let results;
    try {
      results = await searchCategory(category);
    } catch (err) {
      console.error(`  -> failed: ${err.message}`);
      continue;
    }
    const inCarlton = results.filter((r) => r.postalCode === POSTAL_CODE && r.title);
    console.log(`  -> ${results.length} results, ${inCarlton.length} in Carlton ${POSTAL_CODE}`);

    for (const r of inCarlton) {
      if (byPlaceId.has(r.placeId)) continue;
      byPlaceId.set(r.placeId, r);

      const match = byNameLower.get(r.title.toLowerCase());
      if (match) {
        match.place_id = r.placeId;
        match.category = match.category ?? (r.categoryName ?? 'unknown').toLowerCase();
        match.lat = r.location?.lat;
        match.lng = r.location?.lng;
        continue;
      }

      const slug = uniqueSlug(slugify(r.title), usedSlugs);
      existing.push({
        slug,
        name: r.title,
        category: (r.categoryName ?? 'unknown').toLowerCase(),
        address: r.address,
        lat: r.location?.lat,
        lng: r.location?.lng,
        place_id: r.placeId,
        search_query: `${r.title}, ${r.street ?? ''}, Carlton VIC 3053`.replace(/, ,/g, ','),
      });
    }
  }

  await writeFile(placesFile, JSON.stringify(data, null, 2) + '\n', 'utf-8');
  console.log(`\nTotal places: ${existing.length} (saved to data/places.json)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
