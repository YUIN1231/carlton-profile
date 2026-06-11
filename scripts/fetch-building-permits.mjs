// Refresh data/development-pipeline.json from the City of Melbourne Open Data
// "Building Permits" dataset — building/construction activity in Carlton over
// the trailing 12 months, as a proxy for ongoing investment/development.
// Usage: node scripts/fetch-building-permits.mjs
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets';
const DATASET = 'building-permits';
const AREA = 'CARLTON VIC 3053';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'data', 'development-pipeline.json');

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

async function fetchAllPermits(since) {
  const where = `address like "%${AREA}%" and issue_date >= date'${since}'`;
  const select = 'permit_number,council_ref,address,desc_of_works,estimated_cost_of_works,issue_date,permit_certificate_type';
  let all = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const url = `${BASE}/${DATASET}/records?where=${encodeURIComponent(where)}&select=${select}&limit=100&offset=${offset}`;
    const data = await getJson(url);
    all = all.concat(data.results);
    if (data.results.length < 100) break;
  }
  return all;
}

function main() {
  const today = new Date();
  const since = new Date(today);
  since.setUTCFullYear(since.getUTCFullYear() - 1);
  return { from: isoDate(since), to: isoDate(today) };
}

(async () => {
  const { from, to } = main();
  const raw = await fetchAllPermits(from);

  // Dedupe — the dataset emits one row per address-point/geo-shape segment,
  // so the same permit_number can repeat with identical details.
  const seen = new Set();
  const permits = [];
  for (const r of raw) {
    const key = `${r.permit_number}|${r.desc_of_works}|${r.estimated_cost_of_works}`;
    if (seen.has(key)) continue;
    seen.add(key);
    permits.push(r);
  }

  const totalCost = permits.reduce((s, p) => s + (p.estimated_cost_of_works ?? 0), 0);

  const byType = new Map();
  for (const p of permits) {
    const t = p.permit_certificate_type ?? 'Unknown';
    const e = byType.get(t) ?? { permit_certificate_type: t, count: 0, total_cost: 0 };
    e.count += 1;
    e.total_cost += p.estimated_cost_of_works ?? 0;
    byType.set(t, e);
  }

  // Distinct addresses only — the same address/stage can appear under multiple
  // permit_numbers (amendments/re-issues), which would otherwise show the
  // same project twice in the top list.
  const seenAddress = new Set();
  const topProjects = [...permits]
    .sort((a, b) => (b.estimated_cost_of_works ?? 0) - (a.estimated_cost_of_works ?? 0))
    .filter((p) => {
      if (seenAddress.has(p.address)) return false;
      seenAddress.add(p.address);
      return true;
    })
    .slice(0, 5)
    .map((p) => ({
      address: p.address,
      desc_of_works: p.desc_of_works,
      estimated_cost_of_works: p.estimated_cost_of_works,
      issue_date: p.issue_date,
      permit_certificate_type: p.permit_certificate_type,
    }));

  const out = {
    _source: 'building-permits (data.melbourne.vic.gov.au Open Data, see sources.json)',
    area_filter: AREA,
    period: { from, to, label: 'trailing 12 months' },
    fetched_at: new Date().toISOString(),
    summary: {
      permit_count: permits.length,
      total_estimated_cost: totalCost,
    },
    by_certificate_type: [...byType.values()].sort((a, b) => b.count - a.count),
    top_projects: topProjects,
  };

  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`Wrote ${OUT}`);
  console.log(`Carlton building permits (${from} to ${to}): ${out.summary.permit_count} permits, total estimated cost AUD ${out.summary.total_estimated_cost.toLocaleString()}`);
  console.log(`Top project: ${topProjects[0].address} — ${topProjects[0].desc_of_works.slice(0, 80)} (AUD ${topProjects[0].estimated_cost_of_works.toLocaleString()})`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
