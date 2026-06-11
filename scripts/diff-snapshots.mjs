// Compares the two most recent snapshots in data/snapshots/ by place_id and
// appends any newly-appeared / disappeared places to data/churn-log.json.
// Generic: doesn't know or care how the snapshots were generated.
// Usage: node scripts/diff-snapshots.mjs
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

async function main() {
  const snapshotDir = path.join(ROOT, 'data', 'snapshots');
  const files = (await readdir(snapshotDir)).filter((f) => f.endsWith('.json')).sort();

  if (files.length < 2) {
    console.log(`Need at least 2 snapshots to diff (have ${files.length}).`);
    return;
  }

  const [prevFile, currFile] = files.slice(-2);
  const prev = JSON.parse(await readFile(path.join(snapshotDir, prevFile), 'utf-8'));
  const curr = JSON.parse(await readFile(path.join(snapshotDir, currFile), 'utf-8'));

  const prevIds = new Set(prev.places.map((p) => p.place_id));
  const currIds = new Set(curr.places.map((p) => p.place_id));

  const opened = curr.places.filter((p) => !prevIds.has(p.place_id));
  const closed = prev.places.filter((p) => !currIds.has(p.place_id));

  if (opened.length === 0 && closed.length === 0) {
    console.log(`No churn between ${prev.date} and ${curr.date}.`);
    return;
  }

  const logFile = path.join(ROOT, 'data', 'churn-log.json');
  let log = { events: [] };
  try {
    log = JSON.parse(await readFile(logFile, 'utf-8'));
  } catch {
    // first run, start a fresh log
  }

  log.events.push({
    from: prev.date,
    to: curr.date,
    opened: opened.map((p) => ({ name: p.name, category: p.category, slug: p.slug })),
    closed: closed.map((p) => ({ name: p.name, category: p.category, slug: p.slug })),
  });

  await writeFile(logFile, JSON.stringify(log, null, 2) + '\n', 'utf-8');
  console.log(`${prev.date} -> ${curr.date}: +${opened.length} opened, -${closed.length} closed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
