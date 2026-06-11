// Mines data/place-reviews/*.json review TEXT (not just ratings) for
// Google-Maps-review-specific signals: who tends to go there, what the
// vibe is, and what the "signature" menu item is — all keyword-based,
// zero external API calls. Writes data/review-insights.json.
// Usage: node scripts/build-review-insights.mjs
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const MIN_REVIEWS_FOR_INSIGHTS = 5;
const TAG_MIN_COUNT = 2;
const TAG_MIN_PCT = 0.05;
const AXIS_MIN_TOTAL = 3;
const ITEM_MIN_COUNT = 3;
const ITEM_MIN_PCT = 0.08;

const SCENE_TAGS = {
  study: { label: '勉強向き', emoji: '📚', re: /\b(study|studying|assignment|laptop|wifi|revis(e|ing)|coursework|exam)\b/i },
  date: { label: 'デート向き', emoji: '💑', re: /\b(date night|romantic|anniversary|first date|date spot)\b/i },
  family: { label: 'ファミリー向き', emoji: '👨‍👩‍👧', re: /\b(kids?|kid-friendly|family|families|stroller|toddler|playground|children)\b/i },
  dog_friendly: { label: '犬連れOK', emoji: '🐕', re: /\b(dogs?|puppy|pet[- ]?friendly)\b/i },
  late_night: { label: '深夜利用', emoji: '🌙', re: /\b(late night|midnight|open late|2am|3am|after work)\b/i },
  groups: { label: 'グループ向き', emoji: '🎉', re: /\b(group|groups|birthday party|celebration|big group|large group)\b/i },
  solo: { label: '一人でも入りやすい', emoji: '🧍', re: /\b(by myself|on my own|solo|alone)\b/i },
  student: { label: '学生に人気', emoji: '🎓', re: /\b(student|students|uni|university|campus)\b/i },
  tourist: { label: '観光客に人気', emoji: '✈️', re: /\b(tourist|tourists|visiting from|on holiday|first time in melbourne)\b/i },
  regular: { label: '常連が多い', emoji: '🔁', re: /\b(regular|regulars|my go ?to|been coming|every week|favou?rite spot)\b/i },
};

const ATMOSPHERE_AXES = {
  quiet_lively: {
    label: '静か ⇔ 賑やか',
    a: { name: '静か', emoji: '🤫', re: /\b(quiet|calm|peaceful|relax(ing|ed)|cosy|cozy)\b/i },
    b: { name: '賑やか', emoji: '🔊', re: /\b(busy|crowded|noisy|loud|buzzing|lively|packed)\b/i },
  },
  price: {
    label: 'リーズナブル ⇔ 高級',
    a: { name: 'リーズナブル', emoji: '💸', re: /\b(cheap|affordable|budget|good value|reasonable|inexpensive)\b/i },
    b: { name: '高級', emoji: '💎', re: /\b(expensive|pricey|pricy|overpriced|upscale|fancy|fine dining)\b/i },
  },
  speed: {
    label: '提供が早い ⇔ 待ち時間あり',
    a: { name: '提供が早い', emoji: '⚡', re: /\b(quick|fast|efficient|speedy|prompt)\b/i },
    b: { name: '待ち時間あり', emoji: '⏳', re: /\b(slow|long wait|waited|waiting|took ages|took forever)\b/i },
  },
};

const SIGNATURE_ITEMS = [
  'coffee', 'latte', 'cappuccino', 'espresso', 'flat white', 'croissant', 'tiramisu',
  'pizza', 'pasta', 'gelato', 'burger', 'ramen', 'sushi', 'dumpling', 'bubble tea',
  'cake', 'brownie', 'sandwich', 'salad', 'steak', 'schnitzel', 'noodles', 'curry',
  'pho', 'taco', 'burrito', 'bagel', 'donut', 'pastry', 'brunch', 'pancake', 'waffle',
  'sourdough', 'focaccia', 'risotto', 'gnocchi', 'lasagna', 'carbonara', 'margherita',
  'banh mi', 'dim sum', 'sashimi', 'poke', 'smoothie', 'milkshake', 'hot chocolate', 'matcha',
];

async function main() {
  const reviewsDir = path.join(ROOT, 'data', 'place-reviews');
  const files = (await readdir(reviewsDir)).filter((f) => f.endsWith('.json'));

  const places = {};
  const tagRankings = Object.fromEntries(Object.keys(SCENE_TAGS).map((k) => [k, []]));
  const axisExtremes = Object.fromEntries(
    Object.keys(ATMOSPHERE_AXES).map((k) => [k, { highest: null, lowest: null }])
  );
  const itemAppearances = new Map(); // item -> [{slug, name, count, pct}]

  for (const file of files) {
    const slug = file.replace(/\.json$/, '');
    const { name, reviews } = JSON.parse(await readFile(path.join(reviewsDir, file), 'utf-8'));
    const texts = reviews
      .map((r) => r.reviewText)
      .filter((t) => typeof t === 'string' && t.trim());

    if (texts.length < MIN_REVIEWS_FOR_INSIGHTS) continue;
    const total = texts.length;

    const tags = [];
    for (const [key, tag] of Object.entries(SCENE_TAGS)) {
      const count = texts.filter((t) => tag.re.test(t)).length;
      const pct = count / total;
      if (count >= TAG_MIN_COUNT && pct >= TAG_MIN_PCT) {
        tags.push(key);
        tagRankings[key].push({ slug, name, count, pct: Number(pct.toFixed(3)) });
      }
    }

    const atmosphere = {};
    for (const [key, axis] of Object.entries(ATMOSPHERE_AXES)) {
      const countA = texts.filter((t) => axis.a.re.test(t)).length;
      const countB = texts.filter((t) => axis.b.re.test(t)).length;
      const axisTotal = countA + countB;
      if (axisTotal < AXIS_MIN_TOTAL) continue;
      const score = Number(((countA - countB) / axisTotal).toFixed(2));
      atmosphere[key] = { score, countA, countB };

      const extremes = axisExtremes[key];
      if (!extremes.highest || score > extremes.highest.score) {
        extremes.highest = { slug, name, score, label: axis.a.name, emoji: axis.a.emoji };
      }
      if (!extremes.lowest || score < extremes.lowest.score) {
        extremes.lowest = { slug, name, score, label: axis.b.name, emoji: axis.b.emoji };
      }
    }

    const lowerTexts = texts.map((t) => t.toLowerCase());
    const itemCandidates = [];
    for (const item of SIGNATURE_ITEMS) {
      const count = lowerTexts.filter((t) => t.includes(item)).length;
      const pct = count / total;
      if (count >= ITEM_MIN_COUNT && pct >= ITEM_MIN_PCT) {
        itemCandidates.push({ item, count, pct: Number(pct.toFixed(3)) });
      }
    }
    itemCandidates.sort((a, b) => b.count - a.count);
    const signatureItems = itemCandidates.slice(0, 2);
    for (const { item, count, pct } of signatureItems) {
      if (!itemAppearances.has(item)) itemAppearances.set(item, []);
      itemAppearances.get(item).push({ slug, name, count, pct });
    }

    places[slug] = {
      name,
      review_count: total,
      tags,
      atmosphere,
      signature_items: signatureItems.map((c) => c.item),
    };
  }

  for (const key of Object.keys(tagRankings)) {
    tagRankings[key].sort((a, b) => b.pct - a.pct);
    tagRankings[key] = tagRankings[key].slice(0, 5);
  }

  const mostIconicItems = [...itemAppearances.entries()]
    .map(([item, places]) => ({ item, places_count: places.length }))
    .sort((a, b) => b.places_count - a.places_count)
    .slice(0, 5);

  const out = {
    _comment: 'Derived from review TEXT keyword analysis in data/place-reviews/ — no external API calls.',
    last_updated: new Date().toISOString().slice(0, 10),
    places_covered: Object.keys(places).length,
    scene_tags: Object.fromEntries(
      Object.entries(SCENE_TAGS).map(([key, tag]) => [
        key,
        { label: tag.label, emoji: tag.emoji, top_places: tagRankings[key] },
      ])
    ),
    atmosphere_extremes: Object.fromEntries(
      Object.entries(ATMOSPHERE_AXES).map(([key, axis]) => [
        key,
        { label: axis.label, ...axisExtremes[key] },
      ])
    ),
    most_iconic_items: mostIconicItems,
    places,
  };

  const outFile = path.join(ROOT, 'data', 'review-insights.json');
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${outFile}`);
  console.log(`Places covered: ${out.places_covered}`);
  console.log('\nTop scene tags:');
  for (const [key, tag] of Object.entries(out.scene_tags)) {
    if (tag.top_places.length) {
      console.log(`  ${tag.emoji} ${tag.label}: ${tag.top_places.map((p) => p.name).join(', ')}`);
    }
  }
  console.log('\nAtmosphere extremes:');
  for (const [key, axis] of Object.entries(out.atmosphere_extremes)) {
    if (axis.highest && axis.lowest) {
      console.log(`  ${axis.label}: ${axis.highest.emoji}${axis.highest.label}=${axis.highest.name} / ${axis.lowest.emoji}${axis.lowest.label}=${axis.lowest.name}`);
    }
  }
  console.log('\nMost iconic items:', mostIconicItems.map((i) => `${i.item} (${i.places_count} places)`).join(', '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
