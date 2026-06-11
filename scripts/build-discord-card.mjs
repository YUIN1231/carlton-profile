// Builds a Discord webhook-ready embed ("図鑑カード") for one Carlton place,
// from data/place-profiles/, data/place-reviews/, and data/review-insights.json.
// Pure local generation — does NOT post anywhere.
// Usage:
//   node scripts/build-discord-card.mjs <slug>
//   node scripts/build-discord-card.mjs --random
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { categoryGroup } from './lib/category.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const ACCENT_COLOR = 0xe0743c; // matches dashboard --accent

const CATEGORY_EMOJI = {
  'Food & Drink': '🍽️',
  'Shopping': '🛍️',
  'Health & Beauty': '💆',
  'Culture & Recreation': '🎨',
  'Real Estate': '🏠',
  'Other': '📍',
};

async function loadJSON(p) {
  return JSON.parse(await readFile(p, 'utf-8'));
}

async function pickSlug(arg) {
  if (arg && arg !== '--random') return arg;
  const files = (await readdir(path.join(ROOT, 'data', 'place-reviews'))).filter((f) => f.endsWith('.json'));
  const file = files[Math.floor(Math.random() * files.length)];
  return file.replace(/\.json$/, '');
}

function bulletList(items, max = 3) {
  const list = (items ?? []).slice(0, max);
  return list.length ? list.map((s) => `• ${s}`).join('\n') : '—';
}

async function main() {
  const slug = await pickSlug(process.argv[2]);

  const { places } = await loadJSON(path.join(ROOT, 'data', 'places.json'));
  const place = places.find((p) => p.slug === slug);
  if (!place) throw new Error(`Unknown place slug: ${slug}`);

  const profile = await loadJSON(path.join(ROOT, 'data', 'place-profiles', `${slug}.json`)).catch(() => null);
  if (!profile) throw new Error(`No profile for "${slug}" — run scripts/interview-place.mjs first`);

  const { reviews } = await loadJSON(path.join(ROOT, 'data', 'place-reviews', `${slug}.json`));
  const ratings = reviews.map((r) => r.rating).filter((r) => typeof r === 'number');
  const avgRating = ratings.reduce((a, b) => a + b, 0) / ratings.length;

  let tagLine = null;
  try {
    const insights = await loadJSON(path.join(ROOT, 'data', 'review-insights.json'));
    const insight = insights.places[slug];
    if (insight) {
      const sceneBadges = (insight.tags ?? []).map((key) => {
        const meta = insights.scene_tags[key];
        return meta ? `${meta.emoji} ${meta.label}` : null;
      });
      const itemBadges = (insight.signature_items ?? []).map((item) => `★ ${item}`);
      const all = [...sceneBadges, ...itemBadges].filter(Boolean);
      if (all.length) tagLine = all.join('  ');
    }
  } catch {}

  const iv = profile.interview;
  const group = categoryGroup(place.category);
  const emoji = CATEGORY_EMOJI[group] ?? CATEGORY_EMOJI.Other;

  const embed = {
    title: `${emoji} ${place.name}`,
    description: iv.summary ?? '',
    color: ACCENT_COLOR,
    fields: [
      ...(tagLine ? [{ name: 'タグ', value: tagLine }] : []),
      { name: '客層', value: iv.who_goes_there ?? '—' },
      { name: '雰囲気', value: iv.atmosphere ?? '—' },
      { name: '👍 強み', value: bulletList(iv.strengths), inline: true },
      { name: '👎 弱み', value: bulletList(iv.weaknesses), inline: true },
      ...(iv.busy_times_or_waits ? [{ name: '混雑・待ち時間', value: iv.busy_times_or_waits }] : []),
      ...(iv.price_perception ? [{ name: '価格感', value: iv.price_perception }] : []),
      ...(iv.notable_quotes?.[0] ? [{ name: '💬 印象的なレビュー', value: `"${iv.notable_quotes[0]}"` }] : []),
    ],
    footer: { text: `⭐ ${avgRating.toFixed(2)} (${ratings.length}件のレビューより) · Carlton Profile Project` },
  };

  console.log(JSON.stringify({ embeds: [embed] }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
