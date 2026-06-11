// Extract structured "busy time" tags from each place-profile's free-text
// `interview.busy_times_or_waits` field, using the same controlled vocabulary
// as fetch-pedestrian-hourly-profile.mjs (time_of_day_buckets / weekday vs
// weekend), so the two can be cross-referenced by cross-reference-busy.mjs.
// Reads data/place-profiles/*.json (read-only). Writes data/busy-periods.json
// incrementally (skips places already processed).
// Uses the `claude` CLI subprocess (Haiku), same pattern as interview-all-places.mjs.
// Usage: node scripts/extract-busy-periods.mjs
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { parseJSON } from './lib/interview.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const TIME_BUCKETS = ['late_night', 'morning', 'midday', 'afternoon', 'evening'];
const DAY_TYPES = ['weekday', 'weekend'];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function runClaudeOnce(prompt) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'claude',
      ['-p', '--output-format', 'json', '--model', 'haiku', '--no-session-persistence', '--tools', '""'],
      { shell: true }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${stderr}`));
      resolve(stdout);
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

// Concurrent `claude` sessions can fail silently; retry with backoff.
async function runClaude(prompt, retries = 5) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await runClaudeOnce(prompt);
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(10000 * attempt);
    }
  }
}

function buildPrompt(name, busyText) {
  return `店舗「${name}」のGoogle Mapsレビューから抽出された「混雑・待ち時間に関する言及」は以下の通りです:

"${busyText}"

この文章から読み取れる「混雑する時間帯・曜日」を、以下の語彙だけを使って分類してください。文章から明確に読み取れないものは含めないでください。憶測で補完しないでください。

time_buckets (時間帯、複数可): late_night(21時-翌6時), morning(6-12時), midday(12-15時), afternoon(15-18時), evening(18-21時)
day_types (曜日、複数可): weekday(平日), weekend(週末・土日)

JSON以外は出力しないでください:
{
  "time_buckets": [...],
  "day_types": [...]
}`;
}

async function main() {
  const profilesDir = path.join(ROOT, 'data', 'place-profiles');
  const outFile = path.join(ROOT, 'data', 'busy-periods.json');

  const cache = existsSync(outFile)
    ? JSON.parse(await readFile(outFile, 'utf-8'))
    : { vocabulary: { time_buckets: TIME_BUCKETS, day_types: DAY_TYPES }, places: {} };

  const profileFiles = (await readdir(profilesDir)).filter((f) => f.endsWith('.json') && f !== 'index.json');

  let done = 0, skipped = 0, noSignal = 0, failed = 0, totalCost = 0;
  for (const file of profileFiles) {
    const slug = file.replace(/\.json$/, '');
    if (cache.places[slug]) { skipped++; continue; }

    const { name, interview } = JSON.parse(await readFile(path.join(profilesDir, file), 'utf-8'));
    const busyText = interview?.busy_times_or_waits;

    if (!busyText || typeof busyText !== 'string' || !busyText.trim()) {
      cache.places[slug] = { name, has_signal: false, time_buckets: [], day_types: [] };
      noSignal++;
      continue;
    }

    console.log(`Classifying ${name}...`);
    try {
      const stdout = await runClaude(buildPrompt(name, busyText));
      const cliResult = JSON.parse(stdout);
      if (cliResult.is_error) throw new Error(cliResult.result ?? 'claude CLI returned an error');
      totalCost += cliResult.total_cost_usd ?? 0;

      const tags = parseJSON(cliResult.result ?? '');
      const time_buckets = (tags.time_buckets ?? []).filter((t) => TIME_BUCKETS.includes(t));
      const day_types = (tags.day_types ?? []).filter((t) => DAY_TYPES.includes(t));

      cache.places[slug] = { name, has_signal: true, time_buckets, day_types, source_excerpt: busyText };
      console.log(`  -> ${JSON.stringify({ time_buckets, day_types })} (cost so far: $${totalCost.toFixed(2)})`);
      done++;
    } catch (err) {
      console.error(`  -> failed: ${err.message}`);
      failed++;
    }

    // Persist incrementally so a crash/interruption doesn't lose progress.
    cache.generated_at = new Date().toISOString();
    await writeFile(outFile, JSON.stringify(cache, null, 2) + '\n', 'utf-8');
  }

  console.log(`\nDone. ${done} classified, ${noSignal} had no busy-times text, ${skipped} already cached, ${failed} failed. Total cost: $${totalCost.toFixed(2)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
