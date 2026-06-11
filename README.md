# Carlton Profile

Structured data profile of Carlton, VIC 3053 (Melbourne) — built incrementally,
mixing fixed historical/census snapshots with live-refreshable open data.

## Files

| File | Kind | Contents |
|---|---|---|
| `data/rankings.json` | index | Every "#1 in category" finding, with pointers to source files |
| `data/demographics.json` | static | 2021 census: population, birthplace, religion, housing, income, house prices |
| `data/population-history.json` | static | Population by census year 2001-2021, founding year, oldest building |
| `data/landmarks-and-culture.json` | static | Heritage sites, parks, food culture history (Lygon Street) |
| `data/education.json` | static | University presence, top-ranked nearby school, largest employer |
| `data/crime-and-safety.json` | static | Crime rates (Carlton FY2022, Melbourne LGA FY2025) |
| `data/business-economy.json` | live | CLUE 2024: industries by establishments/jobs, top venues by seating |
| `data/pedestrian-traffic.json` | live | Monthly pedestrian counts for Lygon St sensors |
| `data/sources.json` | meta | Provenance — every source URL, retrieval date, what it covers |

## Refreshing live data

```bash
node scripts/fetch-clue-data.mjs       # business-economy.json (CLUE industries, top venues)
node scripts/fetch-pedestrian-data.mjs # pedestrian-traffic.json (Lygon St foot traffic)
```

Both pull from the City of Melbourne Open Data Portal. No API key required.

## Place review "interviews"

Treats a place's accumulated Google Maps reviews as an interview transcript:
who goes there, the vibe, recurring praise/complaints — without doing any
live interviews. Genre-agnostic: cafes, restaurants, shops, services — any
place in Carlton with Google Maps reviews can be added.

```bash
cp .env.example .env   # fill in APIFY_API_TOKEN and ANTHROPIC_API_KEY

node scripts/fetch-place-reviews.mjs <slug>     # one place, e.g. brunetti-classico-carlton
node scripts/fetch-place-reviews.mjs            # all places in data/places.json

node scripts/interview-place.mjs <slug>         # summarize one place's reviews
node scripts/build-profile-index.mjs            # regenerate place-profiles/index.json after adding profiles
```

| File | Contents |
|---|---|
| `data/places.json` | Target place list (name, category, address, lat/lng, search query) — add more entries of any genre to expand coverage |
| `data/place-reviews/<slug>.json` | Raw reviews pulled via Apify's Google Maps Reviews Scraper |
| `data/place-profiles/<slug>.json` | Claude-generated "interview" profile per place |
| `data/place-profiles/index.json` | List of slugs that have a profile — lets the dashboard map/cards fetch only what exists. Run `build-profile-index.mjs` after generating new profiles. |

`data/place-reviews/` is gitignored — it contains real reviewer names, photo
URLs and profile links from Google Maps, which shouldn't be bulk-republished
in a public repo. Run `fetch-place-reviews.mjs` locally to regenerate it;
`data/place-profiles/` (anonymized analysis) is the only output that's committed.

Cost: Apify's `solidcode/google-maps-reviews-scraper` is ~$0.25 per 1,000
reviews — at 100 reviews/place x 8 places that's ~$0.20, well within the
free $5/month Apify credit. Claude calls use Haiku and are negligible.

## Dashboard

```bash
node dashboard/server.mjs   # http://localhost:5151/
```

Static no-build dashboard (`dashboard/index.html`) that fetches the JSON in
`data/` and renders:

- **Carlton Live Map** — every place in `data/places.json` plotted on a
  dark Leaflet map (CartoDB dark tiles), with category-group filters
  (Food & Drink, Shopping, Health & Beauty, Culture & Recreation, Real
  Estate). Markers with a generated profile are highlighted in the accent
  color; places still pending review collection/interview generation are
  shown muted. Clicking a marker pops up the place's interview summary (or
  "pending" if not yet processed).
- The rankings list plus population/industry/pedestrian charts.
- Place review "interview" cards (one per place with a generated profile).

`dashboard/verify.mjs` is a Playwright smoke test (run
`npm install playwright && npx playwright install chromium` in `dashboard/`
first) that screenshots the page and dumps each section's rendered text.

## Next data passes (see `rankings.json#open_questions_for_next_pass`)

- Carlton-specific FY2024/2025 crime figures (suburb-level data currently stops at FY2022)
- Tram/PTV patronage data for Lygon St / Carlton routes
- Carlton-specific University of Melbourne staff/building headcount
- Primary school options and rankings
- Reconcile the two ABS boundary definitions (postcode 3053 vs SAL Carlton (Vic.))
