// Refresh data/business-economy.json from the City of Melbourne Open Data API.
// Usage: node scripts/fetch-clue-data.mjs
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets';
const SMALL_AREA = 'Carlton';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'data', 'business-economy.json');

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function latestYear(dataset) {
  const url = `${BASE}/${dataset}/records?where=clue_small_area="${SMALL_AREA}"&group_by=census_year&order_by=census_year desc&limit=1`;
  const data = await getJson(url);
  return data.results[0].census_year.slice(0, 10); // YYYY-MM-DD
}

async function topVenuesBySeats(year, limit = 10) {
  const url = `${BASE}/cafes-and-restaurants-with-seating-capacity/records` +
    `?where=clue_small_area="${SMALL_AREA}" AND census_year=date'${year}'` +
    `&order_by=number_of_seats desc&limit=${limit}` +
    `&select=trading_name,business_address,industry_anzsic4_description,seating_type,number_of_seats`;
  const data = await getJson(url);
  return data.results;
}

async function venueCount(year) {
  const url = `${BASE}/cafes-and-restaurants-with-seating-capacity/records` +
    `?where=clue_small_area="${SMALL_AREA}" AND census_year=date'${year}'&limit=0`;
  const data = await getJson(url);
  return data.total_count;
}

async function industryBreakdown(year) {
  const url = `${BASE}/business-establishments-and-jobs-data-by-business-size-and-clue-industry/records` +
    `?where=clue_small_area="${SMALL_AREA}" AND census_year=date'${year}'&limit=100` +
    `&select=clue_industry,business_size,total_establishments,total_jobs`;
  const data = await getJson(url);

  const byIndustry = new Map();
  for (const row of data.results) {
    const entry = byIndustry.get(row.clue_industry) ?? { establishments: 0, jobs: 0, jobs_has_undisclosed: false };
    entry.establishments += row.total_establishments ?? 0;
    if (row.total_jobs == null) {
      entry.jobs_has_undisclosed = true; // large-business job counts sometimes withheld
    } else {
      entry.jobs += row.total_jobs;
    }
    byIndustry.set(row.clue_industry, entry);
  }

  const industries = [...byIndustry.entries()]
    .map(([industry, v]) => ({ industry, ...v }))
    .sort((a, b) => b.establishments - a.establishments);

  return industries;
}

async function main() {
  const year = await latestYear('business-establishments-and-jobs-data-by-business-size-and-clue-industry');
  const [topVenues, totalVenues, industries] = await Promise.all([
    topVenuesBySeats(year),
    venueCount(year),
    industryBreakdown(year),
  ]);

  const byEstablishments = [...industries].sort((a, b) => b.establishments - a.establishments)[0];
  const byJobs = [...industries].sort((a, b) => b.jobs - a.jobs)[0];

  const out = {
    _source: 'com-clue-cafes-restaurants, com-clue-business-jobs (see sources.json)',
    clue_small_area: SMALL_AREA,
    census_year: year.slice(0, 4),
    fetched_at: new Date().toISOString(),
    rankings: {
      top_industry_by_establishments: { industry: byEstablishments.industry, establishments: byEstablishments.establishments },
      top_industry_by_jobs: { industry: byJobs.industry, jobs: byJobs.jobs },
      top_venue_by_seats: topVenues[0],
    },
    cafes_restaurants_bars: {
      total_seating_records: totalVenues,
      top_10_by_seats: topVenues,
    },
    industries_by_establishments: industries,
    totals: {
      establishments: industries.reduce((s, i) => s + i.establishments, 0),
      jobs_disclosed: industries.reduce((s, i) => s + i.jobs, 0),
      note: 'jobs_disclosed excludes large-business categories where ABS/CLUE withholds exact counts (jobs_has_undisclosed: true)',
    },
  };

  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${OUT}`);
  console.log(`Top industry by establishments: ${byEstablishments.industry} (${byEstablishments.establishments})`);
  console.log(`Top industry by jobs: ${byJobs.industry} (${byJobs.jobs})`);
  console.log(`Top venue by seats: ${topVenues[0].trading_name} (${topVenues[0].number_of_seats})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
