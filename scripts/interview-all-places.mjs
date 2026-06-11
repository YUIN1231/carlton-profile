// Batch-generate interview profiles for every place that has reviews
// (data/place-reviews/<slug>.json) but no profile yet
// (data/place-profiles/<slug>.json). Skips places already done.
//
// Uses the `claude` CLI as a subprocess (Claude Code's own login), so no
// separate ANTHROPIC_API_KEY is required.
// Usage: node scripts/interview-all-places.mjs
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { buildPrompt, reviewBlockFor, parseJSON } from './lib/interview.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

// The `claude` CLI subprocess can fail silently (exit 1, empty stderr) when
// another agent session is concurrently using the same account. Retry with
// backoff rather than giving up on the whole place.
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

async function main() {
  const reviewsDir = path.join(ROOT, 'data', 'place-reviews');
  const profilesDir = path.join(ROOT, 'data', 'place-profiles');
  await mkdir(profilesDir, { recursive: true });

  const reviewFiles = (await readdir(reviewsDir)).filter((f) => f.endsWith('.json'));

  let done = 0;
  let failed = 0;
  let totalCost = 0;
  for (const file of reviewFiles) {
    const slug = file.replace(/\.json$/, '');
    const outFile = path.join(profilesDir, `${slug}.json`);
    if (existsSync(outFile)) {
      continue;
    }

    const { name, reviews } = JSON.parse(await readFile(path.join(reviewsDir, file), 'utf-8'));
    console.log(`Interviewing ${name} based on ${reviews.length} reviews...`);
    try {
      const stdout = await runClaude(buildPrompt(name, reviewBlockFor(reviews)));
      const cliResult = JSON.parse(stdout);
      if (cliResult.is_error) throw new Error(cliResult.result ?? 'claude CLI returned an error');
      totalCost += cliResult.total_cost_usd ?? 0;

      const interviewResult = parseJSON(cliResult.result ?? '');
      if (interviewResult.raw) {
        console.warn('  -> response was not valid JSON, storing raw text under "raw"');
      }
      const out = {
        slug,
        name,
        generated_at: new Date().toISOString(),
        review_count: reviews.length,
        interview: interviewResult,
      };
      await writeFile(outFile, JSON.stringify(out, null, 2) + '\n', 'utf-8');
      console.log(`  -> saved data/place-profiles/${slug}.json (cost so far: $${totalCost.toFixed(2)})`);
      done++;
    } catch (err) {
      console.error(`  -> failed: ${err.message}`);
      failed++;
    }
  }

  console.log(`\nDone. ${done} profiles generated, ${failed} failed. Total cost: $${totalCost.toFixed(2)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
