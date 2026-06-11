// Cross-reference review-signals.json (rating trends/momentum/controversy)
// against busy-cross-reference.json (destination vs foot-traffic-driven
// classification). Both are local outputs from this session — no API calls.
// Writes data/traffic-reputation-cross.json.
// Usage: node scripts/cross-reference-reputation-traffic.mjs
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

// Below this many places with a usable trend/momentum value, an average is
// too noisy to report as a finding (matches the caveat already documented in
// review-signals.json's rising/declining_reputation rankings).
const MIN_SAMPLE_FOR_RELIABLE_AVG = 5;

function summarize(label, places) {
  // Only trust trend/momentum from places with a complete review history
  // (review-signals.json already restricts its own rankings the same way).
  const withTrend = places.filter((p) => p.review_history_complete && p.rating_trend_delta !== null);
  const withMomentum = places.filter((p) => p.review_history_complete && Number.isFinite(p.momentum));
  const avg = (arr, key) => (arr.length ? Number((arr.reduce((a, b) => a + b[key], 0) / arr.length).toFixed(3)) : null);

  return {
    label,
    count: places.length,
    avg_rating_trend_delta: withTrend.length >= MIN_SAMPLE_FOR_RELIABLE_AVG ? avg(withTrend, 'rating_trend_delta') : null,
    n_with_trend: withTrend.length,
    avg_momentum: withMomentum.length >= MIN_SAMPLE_FOR_RELIABLE_AVG ? avg(withMomentum, 'momentum') : null,
    n_with_momentum: withMomentum.length,
    avg_overall_rating: avg(places, 'overall_avg_rating'),
    avg_rating_stddev: avg(places, 'rating_stddev'),
    reliable: withTrend.length >= MIN_SAMPLE_FOR_RELIABLE_AVG,
    note: withTrend.length < MIN_SAMPLE_FOR_RELIABLE_AVG
      ? `Sample too small (n_with_trend=${withTrend.length} < ${MIN_SAMPLE_FOR_RELIABLE_AVG}) — avg_rating_trend_delta/avg_momentum withheld.`
      : null,
    places: places.map((p) => ({
      slug: p.slug,
      name: p.name,
      review_history_complete: p.review_history_complete,
      overall_avg_rating: p.overall_avg_rating,
      rating_trend_delta: p.rating_trend_delta,
      momentum: p.momentum,
    })),
  };
}

async function main() {
  const signals = JSON.parse(await readFile(path.join(ROOT, 'data', 'review-signals.json'), 'utf-8'));
  const cross = JSON.parse(await readFile(path.join(ROOT, 'data', 'busy-cross-reference.json'), 'utf-8'));

  const bySlug = new Map(signals.per_place.map((p) => [p.slug, p]));

  const groups = {
    destination: cross.destination_venues,
    foot_traffic_driven: cross.foot_traffic_driven_venues,
    mixed: cross.mixed_venues,
  };

  const result = {};
  const classifiedSlugs = new Set();
  for (const [key, venues] of Object.entries(groups)) {
    const places = [];
    for (const v of venues) {
      const p = bySlug.get(v.slug);
      if (p) {
        places.push(p);
        classifiedSlugs.add(v.slug);
      }
    }
    result[key] = summarize(key, places);
  }

  // unclassified = everything else (no busy-time signal at all)
  const rest = signals.per_place.filter((p) => !classifiedSlugs.has(p.slug) && p.review_count >= 10);
  result.unclassified = summarize('unclassified (no busy-time signal, 10+ reviews)', rest);

  const out = {
    _description:
      'Cross-reference of review-signals.json (rating trend/momentum/controversy) against busy-cross-reference.json (destination vs foot-traffic-driven classification). No API cost.',
    _methodology_note:
      `Trend/momentum averages are computed only from places with review_history_complete=true (review_count < 100, per review-signals.json), and withheld (null, reliable=false) when fewer than ${MIN_SAMPLE_FOR_RELIABLE_AVG} such places exist in the group.`,
    generated_at: new Date().toISOString(),
    groups: result,
  };

  const outFile = path.join(ROOT, 'data', 'traffic-reputation-cross.json');
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${outFile}`);
  for (const [key, g] of Object.entries(result)) {
    console.log(`\n--- ${key} (n=${g.count}) ---`);
    console.log(`  avg rating: ${g.avg_overall_rating}, avg stddev: ${g.avg_rating_stddev}`);
    if (g.reliable) {
      console.log(`  avg trend delta: ${g.avg_rating_trend_delta} (n=${g.n_with_trend}), avg momentum: ${g.avg_momentum} (n=${g.n_with_momentum})`);
    } else {
      console.log(`  [unreliable] ${g.note}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
