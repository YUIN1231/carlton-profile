// Cross-references CLUE business-economy data (data/business-economy.json)
// with Google Maps review satisfaction (data/community-pulse.json) —
// zero new data fetches, purely derived from data we already have.
// Writes data/economy-satisfaction.json.
// Usage: node scripts/build-economy-satisfaction.mjs
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { categoryGroup } from './lib/category.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

// CLUE industry -> dashboard categoryGroup, for industries with a clear
// consumer-facing equivalent in the Google Maps dataset.
const CLUE_TO_GROUP = {
  'Food and Beverage Services': 'Food & Drink',
  'Retail Trade': 'Shopping',
  'Health Care and Social Assistance': 'Health & Beauty',
  'Arts and Recreation Services': 'Culture & Recreation',
  'Real Estate Services': 'Real Estate',
};

async function main() {
  const economy = JSON.parse(await readFile(path.join(ROOT, 'data', 'business-economy.json'), 'utf-8'));
  const pulse = JSON.parse(await readFile(path.join(ROOT, 'data', 'community-pulse.json'), 'utf-8'));
  const { places } = JSON.parse(await readFile(path.join(ROOT, 'data', 'places.json'), 'utf-8'));

  const placesPerGroup = new Map();
  for (const p of places) {
    const g = categoryGroup(p.category);
    placesPerGroup.set(g, (placesPerGroup.get(g) ?? 0) + 1);
  }

  const pulseByGroup = new Map(pulse.category_averages.map((c) => [c.group, c]));

  // --- establishment-size ranking (jobs per establishment), all industries ---
  const sizeRanking = economy.industries_by_establishments
    .map((ind) => ({
      industry: ind.industry,
      establishments: ind.establishments,
      jobs: ind.jobs,
      jobs_per_establishment: Number((ind.jobs / ind.establishments).toFixed(1)),
      jobs_has_undisclosed: ind.jobs_has_undisclosed,
    }))
    .sort((a, b) => b.jobs_per_establishment - a.jobs_per_establishment);

  const largest = sizeRanking[0];
  const smallestDisclosed = [...sizeRanking].reverse().find((i) => !i.jobs_has_undisclosed);

  // --- economic scale vs Google satisfaction matrix (mapped categories only) ---
  const matrix = [];
  for (const ind of economy.industries_by_establishments) {
    const group = CLUE_TO_GROUP[ind.industry];
    if (!group) continue;
    const pulseEntry = pulseByGroup.get(group);
    if (!pulseEntry) continue;
    matrix.push({
      group,
      clue_industry: ind.industry,
      establishments: ind.establishments,
      jobs: ind.jobs,
      jobs_per_establishment: Number((ind.jobs / ind.establishments).toFixed(1)),
      google_places_count: placesPerGroup.get(group) ?? 0,
      google_review_count: pulseEntry.reviewCount,
      google_avg_rating: pulseEntry.avgRating,
    });
  }

  const byScale = [...matrix].sort((a, b) => b.establishments - a.establishments);
  const bySatisfaction = [...matrix].sort((a, b) => b.google_avg_rating - a.google_avg_rating);
  for (const entry of matrix) {
    entry.scale_rank = byScale.findIndex((e) => e.group === entry.group) + 1;
    entry.satisfaction_rank = bySatisfaction.findIndex((e) => e.group === entry.group) + 1;
    entry.rank_gap = entry.scale_rank - entry.satisfaction_rank;
  }
  matrix.sort((a, b) => a.scale_rank - b.scale_rank);

  const biggestOverperformer = [...matrix].sort((a, b) => b.rank_gap - a.rank_gap)[0];
  const biggestUnderperformer = [...matrix].sort((a, b) => a.rank_gap - b.rank_gap)[0];

  const out = {
    _comment:
      'Cross-references data/business-economy.json (CLUE establishment/job counts) with data/community-pulse.json (Google Maps review ratings) — no external API calls. Re-run after either source updates.',
    last_updated: new Date().toISOString().slice(0, 10),
    category_matrix: matrix,
    biggest_overperformer: {
      group: biggestOverperformer.group,
      note: `${biggestOverperformer.group} accounts for only ${biggestOverperformer.establishments} of Carlton's ${economy.totals.establishments} businesses (rank ${biggestOverperformer.scale_rank}/${matrix.length} by scale), but has the ${biggestOverperformer.satisfaction_rank === 1 ? 'highest' : `#${biggestOverperformer.satisfaction_rank}`} Google rating (${biggestOverperformer.google_avg_rating}★) — punches well above its economic weight.`,
    },
    biggest_underperformer: {
      group: biggestUnderperformer.group,
      note: `${biggestUnderperformer.group} is one of Carlton's largest sectors by business count (${biggestUnderperformer.establishments} establishments, rank ${biggestUnderperformer.scale_rank}/${matrix.length}), but ranks ${biggestUnderperformer.satisfaction_rank === matrix.length ? 'last' : `#${biggestUnderperformer.satisfaction_rank}`} on Google ratings (${biggestUnderperformer.google_avg_rating}★).`,
    },
    establishment_size_ranking: {
      _comment:
        'jobs / establishments per CLUE industry — proxy for average business size. Entries with jobs_has_undisclosed=true are a floor estimate (actual jobs may be higher).',
      largest,
      smallest_disclosed: smallestDisclosed,
      all: sizeRanking,
    },
  };

  const outFile = path.join(ROOT, 'data', 'economy-satisfaction.json');
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${outFile}`);
  console.log(`\nEconomic scale vs Google satisfaction (rank 1 = biggest/highest):`);
  for (const e of matrix) {
    console.log(
      `- ${e.group}: ${e.establishments} businesses (scale #${e.scale_rank}) | ${e.google_avg_rating}★ (${e.google_review_count} reviews, satisfaction #${e.satisfaction_rank}) | gap ${e.rank_gap > 0 ? '+' : ''}${e.rank_gap}`
    );
  }
  console.log(`\nOverperformer: ${out.biggest_overperformer.note}`);
  console.log(`Underperformer: ${out.biggest_underperformer.note}`);
  console.log(`\nLargest avg business size: ${largest.industry} — ${largest.jobs_per_establishment} jobs/establishment (${largest.establishments} establishments, ${largest.jobs} jobs)`);
  console.log(`Smallest (disclosed) avg business size: ${smallestDisclosed.industry} — ${smallestDisclosed.jobs_per_establishment} jobs/establishment`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
