// Print compact "[rating★] reviewText" lines for a place's reviews, for quick reading.
// Usage: node scripts/dump-reviews.mjs <slug>
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const slug = process.argv[2];
const { name, reviews } = JSON.parse(
  await readFile(path.join(ROOT, 'data', 'place-reviews', `${slug}.json`), 'utf-8')
);

console.log(`# ${name} (${reviews.length} reviews)\n`);
for (const r of reviews) {
  if (typeof r.reviewText === 'string' && r.reviewText.trim()) {
    console.log(`[${r.rating ?? '?'}★] ${r.reviewText.trim()}`);
    console.log('---');
  }
}
