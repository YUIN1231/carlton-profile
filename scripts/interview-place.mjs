// Turn a place's collected reviews (data/place-reviews/<slug>.json) into an
// "interview" profile via Claude — a structured read on who goes there,
// the vibe, and what people praise/complain about, grounded only in reviews.
// Usage: node scripts/interview-place.mjs <slug>
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getClient, interview } from './lib/interview.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // .env is optional if Anthropic credentials are set some other way
}

async function main() {
  const slug = process.argv[2];
  if (!slug) {
    console.error('Usage: node scripts/interview-place.mjs <slug>');
    process.exit(1);
  }

  const inFile = path.join(ROOT, 'data', 'place-reviews', `${slug}.json`);
  const { name, reviews } = JSON.parse(await readFile(inFile, 'utf-8'));

  console.log(`Interviewing ${name} based on ${reviews.length} reviews...`);
  const client = getClient();
  const interviewResult = await interview(client, name, reviews);

  if (interviewResult.raw) {
    console.warn('  -> response was not valid JSON, storing raw text under "raw"');
  }

  const outDir = path.join(ROOT, 'data', 'place-profiles');
  await mkdir(outDir, { recursive: true });
  const out = {
    slug,
    name,
    generated_at: new Date().toISOString(),
    review_count: reviews.length,
    interview: interviewResult,
  };
  const outFile = path.join(outDir, `${slug}.json`);
  await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Saved data/place-profiles/${slug}.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
