// Write data/place-profiles/index.json listing every slug with a generated
// interview profile, so the dashboard can fetch only profiles that exist
// (avoiding 404s for places not yet processed).
// Usage: node scripts/build-profile-index.mjs
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

async function main() {
  const dir = path.join(ROOT, 'data', 'place-profiles');
  const files = await readdir(dir);
  const slugs = files
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .map((f) => f.replace(/\.json$/, ''))
    .sort();

  await writeFile(path.join(dir, 'index.json'), JSON.stringify({ slugs }, null, 2) + '\n', 'utf-8');
  console.log(`Wrote index.json with ${slugs.length} slugs`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
