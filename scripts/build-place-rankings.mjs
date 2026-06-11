// Aggregates already-collected review data (data/place-reviews/) into
// town-wide "#1" findings — purely derived from data we already have,
// no external API calls. Writes data/community-pulse.json.
// Usage: node scripts/build-place-rankings.mjs
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { categoryGroup } from './lib/category.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const MIN_REVIEWS_FOR_RATING_RANKING = 10;

async function main() {
  const { places } = JSON.parse(await readFile(path.join(ROOT, 'data', 'places.json'), 'utf-8'));
  const placesBySlug = new Map(places.map((p) => [p.slug, p]));

  const reviewsDir = path.join(ROOT, 'data', 'place-reviews');
  const files = (await readdir(reviewsDir)).filter((f) => f.endsWith('.json'));

  const perPlace = [];
  let totalReviews = 0;
  let totalRatingSum = 0;
  const categoryStats = new Map(); // group -> { sum, count }

  for (const file of files) {
    const slug = file.replace(/\.json$/, '');
    const { name, reviews } = JSON.parse(await readFile(path.join(reviewsDir, file), 'utf-8'));
    const ratings = reviews.map((r) => r.rating).filter((r) => typeof r === 'number');
    if (!ratings.length) continue;

    const ratingSum = ratings.reduce((a, b) => a + b, 0);
    const avg = ratingSum / ratings.length;
    const group = categoryGroup(placesBySlug.get(slug)?.category);

    perPlace.push({ slug, name, group, reviewCount: ratings.length, avgRating: avg });
    totalReviews += ratings.length;
    totalRatingSum += ratingSum;

    const cs = categoryStats.get(group) ?? { sum: 0, count: 0 };
    cs.sum += ratingSum;
    cs.count += ratings.length;
    categoryStats.set(group, cs);
  }

  const eligible = perPlace.filter((p) => p.reviewCount >= MIN_REVIEWS_FOR_RATING_RANKING);
  const byRatingDesc = [...eligible].sort((a, b) => b.avgRating - a.avgRating);
  const byRatingAsc = [...eligible].sort((a, b) => a.avgRating - b.avgRating);
  const byReviewsDesc = [...perPlace].sort((a, b) => b.reviewCount - a.reviewCount);

  const categoryAverages = [...categoryStats.entries()]
    .map(([group, { sum, count }]) => ({ group, avgRating: Number((sum / count).toFixed(2)), reviewCount: count }))
    .sort((a, b) => b.avgRating - a.avgRating);

  const highestRated = byRatingDesc[0];
  const lowestRated = byRatingAsc[0];
  const mostReviewed = byReviewsDesc[0];
  const bestCategory = categoryAverages[0];
  const worstCategory = categoryAverages[categoryAverages.length - 1];

  const out = {
    _comment: 'Derived purely from data/place-reviews/ — no external API calls. Re-run after fetch-place-reviews.mjs adds places.',
    last_updated: new Date().toISOString().slice(0, 10),
    places_covered: perPlace.length,
    total_reviews: totalReviews,
    overall_avg_rating: Number((totalRatingSum / totalReviews).toFixed(2)),
    rankings: [
      {
        category: 'highest-rated place (min 10 reviews)',
        value: `${highestRated.name} — ${highestRated.avgRating.toFixed(2)}★ (${highestRated.reviewCount} reviews)`,
        slug: highestRated.slug,
      },
      {
        category: 'lowest-rated place (min 10 reviews)',
        value: `${lowestRated.name} — ${lowestRated.avgRating.toFixed(2)}★ (${lowestRated.reviewCount} reviews)`,
        slug: lowestRated.slug,
      },
      {
        category: 'most-reviewed place',
        value: `${mostReviewed.name} — ${mostReviewed.reviewCount} reviews (${mostReviewed.avgRating.toFixed(2)}★ avg)`,
        slug: mostReviewed.slug,
      },
      {
        category: 'highest-rated category group',
        value: `${bestCategory.group} — ${bestCategory.avgRating.toFixed(2)}★ avg across ${bestCategory.reviewCount} reviews`,
      },
      {
        category: 'lowest-rated category group',
        value: `${worstCategory.group} — ${worstCategory.avgRating.toFixed(2)}★ avg across ${worstCategory.reviewCount} reviews`,
      },
    ],
    category_averages: categoryAverages,
    top_10_by_reviews: byReviewsDesc.slice(0, 10),
    top_10_by_rating: byRatingDesc.slice(0, 10),
    bottom_10_by_rating: byRatingAsc.slice(0, 10),
  };

  const outFile = path.join(ROOT, 'data', 'community-pulse.json');
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${outFile}`);
  console.log(`Places covered: ${out.places_covered}, total reviews: ${out.total_reviews}, overall avg: ${out.overall_avg_rating}★`);
  for (const r of out.rankings) console.log(`- ${r.category}: ${r.value}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
