// Numeric/metadata analysis of data/place-reviews/ (rating trends, language mix,
// local-guide ratio, review momentum, rating volatility) — no API calls, no cost.
// Reads place-reviews (PII, not committed) + places.json read-only.
// Writes data/review-signals.json (aggregate stats only, safe to commit).
// Usage: node scripts/analyze-review-signals.mjs
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { categoryGroup } from './lib/category.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const RECENT_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;
const MIN_REVIEWS_FOR_RANKING = 10;
const MIN_RECENT_FOR_TREND = 3;
const MIN_RECENT_FOR_CATEGORY_TREND = 2;
// Apify's reviews scraper caps at 100 reviews per place (newest-first), so for
// places with >=100 lifetime reviews the "older" bucket is incomplete and any
// trend/momentum comparison against it is unreliable.
const REVIEW_HISTORY_CAP = 100;

function avgRating(arr) {
  return arr.length ? arr.reduce((a, b) => a + b.rating, 0) / arr.length : null;
}

async function main() {
  const { places } = JSON.parse(await readFile(path.join(ROOT, 'data', 'places.json'), 'utf-8'));
  const placesBySlug = new Map(places.map((p) => [p.slug, p]));

  const reviewsDir = path.join(ROOT, 'data', 'place-reviews');
  const files = (await readdir(reviewsDir)).filter((f) => f.endsWith('.json'));

  const allData = [];
  let maxDate = 0;
  for (const file of files) {
    const slug = file.replace(/\.json$/, '');
    const { name, reviews } = JSON.parse(await readFile(path.join(reviewsDir, file), 'utf-8'));
    allData.push({ slug, name, reviews });
    for (const r of reviews) {
      if (r.publishedAt) {
        const t = new Date(r.publishedAt).getTime();
        if (t > maxDate) maxDate = t;
      }
    }
  }
  const now = maxDate;
  const recentCutoff = now - RECENT_WINDOW_MS;
  const priorCutoff = now - 2 * RECENT_WINDOW_MS;

  const perPlace = [];
  const areaLangCounts = {};
  let areaTotalReviews = 0;

  for (const { slug, name, reviews } of allData) {
    const rated = reviews.filter((r) => typeof r.rating === 'number');
    if (!rated.length) continue;

    const recent = rated.filter((r) => r.publishedAt && new Date(r.publishedAt).getTime() >= recentCutoff);
    const prior = rated.filter((r) => {
      if (!r.publishedAt) return false;
      const t = new Date(r.publishedAt).getTime();
      return t >= priorCutoff && t < recentCutoff;
    });
    const older = rated.filter((r) => !r.publishedAt || new Date(r.publishedAt).getTime() < recentCutoff);

    const recentAvg = avgRating(recent);
    const olderAvg = avgRating(older);
    const trendDelta = recentAvg !== null && olderAvg !== null ? Number((recentAvg - olderAvg).toFixed(2)) : null;

    // language mix
    let nonEnglish = 0;
    for (const r of reviews) {
      const lang = r.language || 'unknown';
      areaLangCounts[lang] = (areaLangCounts[lang] || 0) + 1;
      areaTotalReviews++;
      if (lang !== 'en' && lang !== 'unknown') nonEnglish++;
    }
    const nonEnglishRatio = Number((nonEnglish / reviews.length).toFixed(3));

    // local guide ratio
    const localGuides = reviews.filter((r) => r.isLocalGuide).length;
    const localGuideRatio = Number((localGuides / reviews.length).toFixed(3));

    // reviewer experience (avg # of reviews left by reviewers of this place)
    const expNums = reviews.map((r) => r.reviewerNumberOfReviews).filter((n) => typeof n === 'number');
    const avgReviewerExperience = expNums.length
      ? Number((expNums.reduce((a, b) => a + b, 0) / expNums.length).toFixed(1))
      : null;

    // rating distribution + volatility
    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of rated) dist[r.rating] = (dist[r.rating] || 0) + 1;
    const overallAvg = avgRating(rated);
    const variance = rated.reduce((acc, r) => acc + (r.rating - overallAvg) ** 2, 0) / rated.length;
    const stddev = Number(Math.sqrt(variance).toFixed(2));
    const lowStarRatio = Number(((dist[1] + dist[2]) / rated.length).toFixed(3));

    // momentum: recent vs prior 12-month review counts
    const momentum = prior.length > 0 ? Number((recent.length / prior.length).toFixed(2)) : recent.length > 0 ? Infinity : null;

    perPlace.push({
      slug,
      name,
      category: placesBySlug.get(slug)?.category ?? null,
      review_count: reviews.length,
      review_history_complete: reviews.length < REVIEW_HISTORY_CAP,
      overall_avg_rating: Number(overallAvg.toFixed(2)),
      rating_stddev: stddev,
      low_star_ratio: lowStarRatio,
      recent_12mo_count: recent.length,
      prior_12mo_count: prior.length,
      momentum,
      recent_avg_rating: recentAvg !== null ? Number(recentAvg.toFixed(2)) : null,
      older_avg_rating: olderAvg !== null ? Number(olderAvg.toFixed(2)) : null,
      rating_trend_delta: trendDelta,
      non_english_ratio: nonEnglishRatio,
      local_guide_ratio: localGuideRatio,
      avg_reviewer_experience: avgReviewerExperience,
    });
  }

  const eligible = perPlace.filter((p) => p.review_count >= MIN_REVIEWS_FOR_RANKING);
  // Trend/momentum rankings are restricted to places with a complete review
  // history (review_count < 40) — see REVIEW_HISTORY_CAP above. Without this
  // filter, places that hit the scrape cap produce spurious extreme deltas
  // (e.g. an "older" average based on 0-1 leftover reviews).
  const withTrend = eligible.filter((p) => p.review_history_complete && p.rating_trend_delta !== null && p.recent_12mo_count >= MIN_RECENT_FOR_TREND);

  const rising_reputation = [...withTrend].sort((a, b) => b.rating_trend_delta - a.rating_trend_delta).slice(0, 10);
  const declining_reputation = [...withTrend].sort((a, b) => a.rating_trend_delta - b.rating_trend_delta).slice(0, 10);

  const withMomentum = eligible.filter((p) => p.review_history_complete && Number.isFinite(p.momentum));
  const buzz_growing = [...withMomentum].sort((a, b) => b.momentum - a.momentum).slice(0, 10);
  const buzz_fading = [...withMomentum].sort((a, b) => a.momentum - b.momentum).slice(0, 10);

  const most_controversial = [...eligible].sort((a, b) => b.rating_stddev - a.rating_stddev).slice(0, 10);
  const most_consistent = [...eligible].filter((p) => p.rating_stddev > 0).sort((a, b) => a.rating_stddev - b.rating_stddev).slice(0, 10);

  const most_international = [...eligible].sort((a, b) => b.non_english_ratio - a.non_english_ratio).slice(0, 10);
  const most_local_guides = [...eligible].sort((a, b) => b.local_guide_ratio - a.local_guide_ratio).slice(0, 10);

  const areaLangSorted = Object.entries(areaLangCounts)
    .map(([lang, count]) => ({ lang, count, ratio: Number((count / areaTotalReviews).toFixed(4)) }))
    .sort((a, b) => b.count - a.count);

  // Category-level rating trend (reliable places only)
  const categoryTrendSource = perPlace.filter(
    (p) => p.review_history_complete && p.rating_trend_delta !== null && p.recent_12mo_count >= MIN_RECENT_FOR_CATEGORY_TREND,
  );
  const categoryTrendStats = new Map(); // group -> { sum, n }
  for (const p of categoryTrendSource) {
    const group = categoryGroup(p.category);
    const cs = categoryTrendStats.get(group) ?? { sum: 0, n: 0 };
    cs.sum += p.rating_trend_delta;
    cs.n += 1;
    categoryTrendStats.set(group, cs);
  }
  const category_trends = [...categoryTrendStats.entries()]
    .map(([group, { sum, n }]) => ({ group, avg_rating_trend_delta: Number((sum / n).toFixed(2)), n_places: n }))
    .sort((a, b) => b.avg_rating_trend_delta - a.avg_rating_trend_delta);

  const out = {
    _description:
      'Numeric/metadata signals derived from data/place-reviews/ (ratings, dates, language, local-guide status, reviewer experience). No API cost. Re-run after fetch-place-reviews.mjs adds/updates reviews.',
    _methodology_note:
      `Apify's reviews scraper caps at ${REVIEW_HISTORY_CAP} reviews per place (newest-first). Places with review_count >= ${REVIEW_HISTORY_CAP} have review_history_complete=false and are EXCLUDED from trend/momentum-based rankings (rising/declining_reputation, buzz_growing/fading, category_trends) because their "older" baseline is incomplete. They still appear in non-trend rankings (most_controversial, most_international, etc.) and in per_place.`,
    generated_at: new Date().toISOString(),
    reference_now: new Date(now).toISOString(),
    recent_window_days: 365,
    places_covered: perPlace.length,
    total_reviews: areaTotalReviews,
    places_with_complete_history: perPlace.filter((p) => p.review_history_complete).length,
    area_language_mix: areaLangSorted.slice(0, 12),
    rankings: {
      rising_reputation: rising_reputation.map(({ slug, name, rating_trend_delta, older_avg_rating, recent_avg_rating, recent_12mo_count }) => ({
        slug, name, rating_trend_delta, older_avg_rating, recent_avg_rating, recent_12mo_count,
      })),
      declining_reputation: declining_reputation.map(({ slug, name, rating_trend_delta, older_avg_rating, recent_avg_rating, recent_12mo_count }) => ({
        slug, name, rating_trend_delta, older_avg_rating, recent_avg_rating, recent_12mo_count,
      })),
      buzz_growing: buzz_growing.map(({ slug, name, momentum, recent_12mo_count, prior_12mo_count }) => ({
        slug, name, momentum, recent_12mo_count, prior_12mo_count,
      })),
      buzz_fading: buzz_fading.map(({ slug, name, momentum, recent_12mo_count, prior_12mo_count }) => ({
        slug, name, momentum, recent_12mo_count, prior_12mo_count,
      })),
      most_controversial: most_controversial.map(({ slug, name, rating_stddev, low_star_ratio, overall_avg_rating, review_count }) => ({
        slug, name, rating_stddev, low_star_ratio, overall_avg_rating, review_count,
      })),
      most_consistent: most_consistent.map(({ slug, name, rating_stddev, overall_avg_rating, review_count }) => ({
        slug, name, rating_stddev, overall_avg_rating, review_count,
      })),
      most_international: most_international.map(({ slug, name, non_english_ratio, review_count, category }) => ({
        slug, name, non_english_ratio, review_count, category,
      })),
      most_local_guides: most_local_guides.map(({ slug, name, local_guide_ratio, review_count, category }) => ({
        slug, name, local_guide_ratio, review_count, category,
      })),
      category_trends,
    },
    per_place: perPlace,
  };

  const outFile = path.join(ROOT, 'data', 'review-signals.json');
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${outFile}`);
  console.log(`Places covered: ${out.places_covered}, total reviews: ${out.total_reviews}`);
  console.log(`Complete review history (review_count < ${REVIEW_HISTORY_CAP}): ${out.places_with_complete_history}/${out.places_covered}`);
  console.log(`Reference "now": ${out.reference_now}`);
  console.log('\n--- Rising reputation (top 5) ---');
  for (const p of rising_reputation.slice(0, 5)) console.log(`  ${p.name}: ${p.older_avg_rating} -> ${p.recent_avg_rating} (Δ${p.rating_trend_delta > 0 ? '+' : ''}${p.rating_trend_delta})`);
  console.log('\n--- Declining reputation (top 5) ---');
  for (const p of declining_reputation.slice(0, 5)) console.log(`  ${p.name}: ${p.older_avg_rating} -> ${p.recent_avg_rating} (Δ${p.rating_trend_delta})`);
  console.log('\n--- Buzz growing (top 5) ---');
  for (const p of buzz_growing.slice(0, 5)) console.log(`  ${p.name}: x${p.momentum} (${p.prior_12mo_count} -> ${p.recent_12mo_count} reviews/yr)`);
  console.log('\n--- Buzz fading (top 5) ---');
  for (const p of buzz_fading.slice(0, 5)) console.log(`  ${p.name}: x${p.momentum} (${p.prior_12mo_count} -> ${p.recent_12mo_count} reviews/yr)`);
  console.log('\n--- Most controversial (top 5) ---');
  for (const p of most_controversial.slice(0, 5)) console.log(`  ${p.name}: stddev ${p.rating_stddev}, ${(p.low_star_ratio * 100).toFixed(0)}% low-star, avg ${p.overall_avg_rating}`);
  console.log('\n--- Most international (top 5) ---');
  for (const p of most_international.slice(0, 5)) console.log(`  ${p.name}: ${(p.non_english_ratio * 100).toFixed(0)}% non-English (${p.category})`);
  console.log('\n--- Area language mix (top 6) ---');
  for (const l of areaLangSorted.slice(0, 6)) console.log(`  ${l.lang}: ${l.count} (${(l.ratio * 100).toFixed(1)}%)`);
  console.log('\n--- Category rating trends (complete-history places only) ---');
  for (const c of category_trends) console.log(`  ${c.group}: Δ${c.avg_rating_trend_delta > 0 ? '+' : ''}${c.avg_rating_trend_delta} (n=${c.n_places})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
