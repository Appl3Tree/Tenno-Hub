# Farming Planner correctness and performance benchmark

## Acceptance scope — December 16

The populated production navigation measurements below remain the performance
baseline. The final browser pass verified goal edits, reload persistence,
shared tree allocation and relic filtering using the imported local profile.
It did not collect new controlled timing or heap measurements. Large catalog
chunks and initial main-thread work remain documented follow-up limitations.
The goal tree now consumes the shared plan, so its cost should be included in
any future navigation benchmark.

## Populated production navigation — December 16

The benchmark mounts the production app with disposable storage, 3,931
synthetic public catalog identities and 5, 25 or 50 active goals. Quantities
and ownership are synthetic, not copied from the personal snapshot. Each
cycle visits Inventory, Goals, Farming, Relic Planner and Farming, searches,
expands evidence, changes a goal and opens an item detail. Timings include
50 ms polling. Browser heap is process dependent and collection is not forced.

At desktop width the 5-goal run (8 cycles) measured first Inventory / Goals /
Farming / Relic visits at 1,939 / 323 / 349 / 362 ms; final visits at
414 / 63 / 74 / 92 ms. It expanded 16 evidence panels, searched 48 times,
changed goals and inspected items eight times. Heap after leaving was
437 to 438 MB over 1.5 seconds; maximum timer lag was 579 ms.

The 25-goal run (8 cycles) measured first visits at 2,450 / 320 / 336 / 340 ms
and final visits at 284 / 65 / 74 / 100 ms. It expanded 16 panels, searched
48 times and made eight goal changes and inspections. Heap after leaving
was 486 to 487 MB; maximum timer lag was 667 ms.

Both runs loaded the full catalog (22.5 MB decoded), lean catalog (23.8 MB)
and shared requirements catalog (3.48 MB). These are separate representations;
large initial tasks remain a performance limitation. The earlier empty profile
measurements below are historical and do not describe populated workloads.

The 50-goal run extended to 24 cycles. First visits were 1,701 / 320 / 321 /
243 ms; final visits were 402 / 63 / 120 / 146 ms. It expanded 48 panels,
searched 144 times and made 24 goal changes and inspections. Heap ranged
from 313 to 550 MB, dropping repeatedly during the run, and was 492 to
494 MB after leaving. Maximum timer lag was 524 ms. This does not establish
absence of a leak or physical phone performance; it does show collection
between cycles. The benchmark now verifies and seeds the live store after
application initialization.

These measurements precede the final Cavalero rank and Star Chart availability
corrections. The large catalog representations are still both loaded by the
Inventory workflow: the full catalog contains identity and raw record data,
while the lean data is also imported by Inventory and other catalog features.
Removing either requires changing their consumers; no broad rewrite was made.

## Current navigation measurement — December 16

The production benchmark includes **Measure navigation cycles** at
`/Tenno-Hub/benchmarks/farming-planner.html`. It mounts the actual app with
disposable in-memory storage and navigates Inventory, Goals, Farming,
Relic Planner and Farming five times. It waits for the selected page heading.
The profile is empty and timings include 50 ms polling. It does not measure
populated-account rendering or force garbage collection.

In the in-app browser at desktop width, the first Inventory visit took
1,176 ms. Warm Inventory visits took 199–210 ms, Goals 55–63 ms, Farming
63–65 ms and Relic Planner 63 ms. The first Farming and Relic visits took
about 320 ms each. Browser-reported heap ranged from roughly 397 to 435 MB
after the first visit, ending near 435 MB. Maximum timer lag was 373 ms,
with long tasks up to 295 ms. Another run fell to 282 MB during collection.
These short, browser-wide readings cannot prove absence of a long-session leak.
Item evidence requests are measured separately by **Measure planning workflow**.

The build still emits 22.5 MB full-catalog and 23.8 MB lean-catalog chunks
and a 3.47 MB shared requirements chunk before compression. The prior
populated synthetic workflow measured one detail bucket and no full route
snapshot, 1,170 ms cold module load, 82 ms first plan and 10 ms cold detail.
Those timings precede the current corrections. Phone viewport checks remain
historical and do not represent physical phone performance.

Next measure a populated isolated profile over a longer session and inspect
catalog import duplication before changing representation. Requirements
recomputation has not been identified as the bottleneck.

## Previous checkpoint — December 16 (historical)

At 1280 × 720 the rebuilt preview measured 1,170 ms cold module load, 82 ms
first plan, 10 ms cold detail and under 1 ms warm detail. The 1/3/25-goal
recomputations took 56/56/61 ms. One acquisition bucket and zero full snapshots
were requested. Browser heap was 9.6 MB before, 361.2 MB after the first plan
and 357.9 MB after goal changes. Maximum timer lag was 505 ms. Long tasks
included 511, 227 and 174 ms.

A warm repeat measured 8.7 ms module load and 53.7 ms first plan with no new
bucket. At 390 × 844, a warm run measured 67.7 ms for the first plan and
58.5/46.7/56.9 ms for 1/3/25 goals. Phone layout and navigation were checked
visually. These are browser viewport results, not physical phone measurements.

The full catalog and lean item chunks remain about 22.5 MB and 23.8 MB
uncompressed. The shared requirement chunk is about 3.46 MB. Heap collection
was not forced. Navigation reclamation and long-session memory growth remain
unverified, and cold main-thread blocking is a practical limitation.

The benchmark uses production planning functions with synthetic goals. Earlier
measurements below are historical and may use different datasets.

## Earlier production workflow measurement

The browser benchmark includes a separate **Measure planning workflow** action.
It calls the production planner and on-demand detail loader with synthetic
goals, without loading the full route snapshot. It reports module load, first
plan, cold and warm detail requests, 1/3/25-goal recomputation, bucket requests,
browser heap and timer lag. Heap readings do not force garbage collection.
The full parity stress benchmark remains available separately.

On December 16, the in-app browser at 1280×720 measured 1,282 ms module load,
66 ms first plan, 11 ms cold detail and less than 1 ms warm detail. Recomputing
1 / 3 / 25 goals took 41 / 41 / 54 ms. One bucket and no full dataset were
requested. A repeat measured 14 ms module access and 40 ms first plan.
Browser heap rose from about 10 MB to 324 MB; maximum timer lag was 583 ms.

A 390×844 iframe measured 1,353 ms module load, 64 ms first plan, 97 ms cold
detail and less than 1 ms warm detail. Recomputing 1 / 3 / 25 goals took
41 / 40 / 50 ms. It requested one bucket and no full dataset. Heap reached
370 MB and timer lag 629 ms. This is a desktop browser at phone dimensions;
physical phone performance and post-navigation heap reclamation remain open.

Production navigation retains at most eight decoded acquisition buckets. The
benchmark does not establish memory reclamation after leaving the page; that
requires a browser memory trace. The build still produces large catalog chunks
(approximately 22.5 MB and 23.8 MB uncompressed), so catalog loading remains a
performance risk even when acquisition details are requested on demand.
The subsequent Market blueprint correction added ten routes to the existing
bucket format. The browser measurements above predate that correction.

## Earlier production build measurements (historical)

### Compact route access index

The access index interns source IDs, prerequisite lists and access entries.
Consumers decode only the requested item and source. Production validation
compares every decoded entry with the full route-derived index.

On this Windows Node host, the expanded index was 4,072,235 bytes and the
compact index 596,973 bytes. Gzip sizes were 145,119 and 93,731 bytes. Five
isolated parses with explicit garbage collection gave median times of 15.17 ms
and 2.90 ms. The last parse increased heap use by 4.56 and 1.08 MiB respectively.
The benchmark runs alongside other checks, so timings can vary. The current
`npm run benchmark:farming-planner` reports compact index parsing and lookup.

The current architecture removes the browser archive decoder and local game
database. Run `npm run benchmark:farming-planner` for reproducible Node
decompression, parsing, memory and goal recomputation measurements. The browser
benchmark at `/Tenno-Hub/benchmarks/farming-planner.html` measures the
production route assets and synthetic goals. Earlier browser measurements
below include a superseded archive workflow and do not establish current
browser or mobile performance.

## Current in-app production measurement

The corrected production benchmark matched 6,263 routes for 189 requested
IDs across the full snapshot and 97 buckets. At 1280×720 the first module load
took 1,222.1 ms and first plan 71.3 ms. At 390×844 they took 1,381.7 ms and
66.2 ms. The browser reported 5,104,106 encoded script bytes across 21 requests.

Desktop reload/cache full parsing took 214/167 ms. The on-demand bucket
contained 1,496,606 decoded bytes and fetched in 10.6/11.6 ms. The all-bucket
stress case took 664.4/907.7 ms. Goal recomputation ranged from 35.8 to 46.8 ms.
At phone size full parsing took 174.8/177.4 ms, on-demand fetch 9.2/12.3 ms,
stress 651/935.1 ms and recomputation 36.4–46 ms.

The full response contains 121,819,167 decoded bytes. Desktop reported heap
rose from about 9 MB to 320 MB after modules and 1.35 GB after stress.
The phone-layout run inherited the earlier tab's heap. Maximum timer lag was
529.4 ms on desktop and 650.9 ms at phone size. The benchmark retains both
representations and does not measure production peak memory. These are
desktop-browser viewport tests, not physical phone results.

Node measured 7,241,027 compressed bytes, 121,819,167 decoded bytes,
235.17 ms decompression, 863.57 ms parsing, 250.97 MiB heap growth and
486.06 MiB RSS growth. Other validation jobs ran concurrently. The compact
access index is 577,589 bytes and parsed in 3.4 ms. Reproduce with
`npm run benchmark:farming-planner`.

The subsequent exact blueprint wrapper and flat-table reconciliation adds seven
routes. The compact access index is now 577,798 bytes. Production validation
checks full index parity. The browser timings above precede these additions.

## Earlier in-app browser measurement

The final production build was measured in the in-app browser after the mission identity update. At 1280×720, the full response contained 91,713,296 bytes and parsed in 107.4/96.9 ms on reload/cache; one on-demand bucket contained 787,138 bytes and fetched in 6/8 ms. The 83-bucket stress case took 311.8/543.7 ms and matched 3,840 route IDs. Goal recomputation ranged from 7.0 to 12.6 ms. Maximum timer lag was 751.7 ms while retaining both representations.

At 390×844, full parsing took 110/116 ms, the on-demand fetch took 6/17.5 ms, and the 83-bucket stress case took 383.7/523.1 ms. Goal recomputation ranged from 6.9 to 13.3 ms. Reported heap rose from 216 MB to 824 MB with both representations retained; this is not a production peak or a physical phone measurement. The production browser worker also decoded a synthetic archive with two items, one recipe and no blocking issues.

Earlier measurements below used the prior public snapshot.

Run `/Tenno-Hub/benchmarks/farming-planner.html` on the Vite dev server. The benchmark compares exact route IDs for 25 synthetic goals and their planned inputs, runs reload and cache requests, and measures goal recomputation at 1, 5, 10 and 25 goals. It records viewport, heap when available, long tasks and timer lag.

In the in-app browser at 1280×720, 137 requested items matched 3,816 route IDs across the full snapshot and 83 buckets. The full response body was 89,929,953 bytes; the bucket bodies totaled 64,755,004 bytes after HTTP decoding. Full parse took 88.1 ms on reload and 76.2 ms from cache; bucket parse totals were 47.3 and 46.5 ms. Requests ran six at a time; summed fetch durations are not elapsed wall time. The full comparison retained both representations and reached about 1.02 GB reported heap, so it is not a production peak estimate.

At 390×844, the same route parity passed. Full parse was 98.4/74.6 ms and bucket parse totals were 65.1/45.1 ms. Warm recomputation was 6.0–8.3 ms across 1–25 goals. Maximum timer lag was 166.3 ms; desktop comparison recorded 711.4 ms. These are local development measurements on a desktop browser at a phone viewport, not physical mobile device results. Loading every bucket is slower than the full snapshot; the application normally loads details on demand.

The production benchmark build (`npx vite build --config benchmarks/vite.config.ts`) also passed exact route parity and synthetic archive decoding. At 1280×720, one on-demand bucket contained 358,375 decoded bytes and took 6.7/7.6 ms to fetch, versus 77.0/76.3 ms for the full 89,929,953-byte response. Full parsing took 115.6/76.6 ms. The 83-bucket stress case took 359.0/527.4 ms elapsed and matched 3,816 route IDs. Reported heap after retaining both representations was 968 MB; maximum timer lag was 786 ms.

At 390×844, production on-demand fetch was 30.9/6.5 ms, full fetch 83.4/82.1 ms, full parse 120.6/92.7 ms, and bulk loading 391.7/562.6 ms. Goal recomputation ranged from 6.7 to 12.7 ms. This was a desktop browser with a phone viewport.

Earlier Node measurements below describe previous checkpoints.

Updated: 2026-12-14
Status: correctness and M4 synthetic Node benchmark recorded; no pre-overhaul comparison or browser/mobile performance claim made. The latest validated Vite phase completed in 9.33s after TypeScript compilation and transformed 1,012 modules; this is build timing, not planner runtime.

## Correctness oracle

The primary small-case oracle will exhaustively enumerate legal recipe/acquisition choices for synthetic goals and compare total outstanding item quantities, shared stock use and eligible source contribution. It must include alternatives, reusable blueprint ownership, consumed ingredients and batch leftovers. Larger-catalog comparisons will use exact-ID invariants and stratified generated cases.

## Baseline behavior and M1 result

- At `fd9ed145`, the Rhino Prime synthetic goal returned the frame main blueprint plus part output/resource requirements but omitted the exact three nested part blueprint identities.
- Milestone 1 now passes exact-path requirement assertions for all three Rhino Prime parts. It also covers a WeaponParts blueprint through its exact non-self `resultItemType` relation, replacing the directory-prefix exception.
- M2 now resolves intact Relic reward labels to exact reward IDs and scores those IDs. The three Rhino Prime part-blueprint rewards are verified in the generated route index.
- Current Farming view is the Requirements route. It computes flat requirements and source overlap from separate functions; it has no single recipe-choice allocation trace.
- M1 item and recipe normalization still produces 20,260 item identities and 1,326 recipes with zero blocking integrity warnings. The M2 local acquisition overlay adds 38,250 ambiguous/unmatched reward-label diagnostics. Both are local-only; they are ingestion correctness evidence, not planner runtime or deployed data-load performance.
- No benchmark harness has measured planner response time, data-load time, memory or mobile behavior yet.

## Milestone 2 data pipeline footprint

- `npm run generate:normalized-acquisition` completed in 6.76 seconds on the latest desktop run. It produces 42,746 exact-ID public routes: 41,736 from 55,840 considered WFCD/Wiki rows, 581 explicit visible Overframe Market prices, and 429 exact maintainer mappings. Exact-context reconciliation removes 510 duplicate rows and retains 68 same-priority probability disagreements as unknown. Four checked source contexts match the current DE table, but this is not full-corpus parity. The alias corpus now includes exact identities from WFCD `All.json`, which increases resolved source rows by 7,581 versus the first M2 pass while retaining newly exposed name collisions as ambiguous. Two consecutive regenerations are byte-identical across the gzip route snapshot and all three generated indexes/reports.
- The first formatted route artifact was 87,174,316 bytes. Importing it as JSON caused `tsc -b` to exhaust Node's 4 GB heap. The M2 checkpoint route asset was gzip-compressed at 6,276,637 bytes; the latest M4 asset is 6,276,683 bytes. Both are fetched only when structured routes are requested. Static exact-Relic and route-source indexes are 569,240 and 500,171 bytes respectively. The generated route audit records all 76 catalog-category counts; exact route rewards intersect 2,697/5,998 displayable items, with 1,836 additional route IDs belonging to non-displayable blueprint/intermediate targets. Among the 3,301 displayable items without routes, 7 have explicit unavailable evidence and 3,294 remain unclassified gaps.
- The production build succeeds with this split; the route snapshot does not appear in the static TypeScript import graph. Current gzip size is a transfer artifact size, not decoded heap usage or browser load timing.
- The optimized local AlecaFrame replay completed in 7.87 seconds with 20,260 items, 1,326 recipes and 61,172 routes. Its result remains ignored and local-only. The prior unoptimized replay was stopped after several minutes during repeated relic evidence merging; the Set-backed provenance dedup removed that hot path.
- These M2 data measurements do not establish Farming Planner recomputation or mobile responsiveness. M4 adds a deterministic synthetic Node benchmark; browser Worker decode/heap and mobile timing remain unmeasured.

## Measurement plan

Establish deterministic workloads before optimization:

1. Tiny exact cases: Rhino, Rhino Prime, Trumna, Aklex, Forma, a directly farmable resource with an optional recipe, a reusable blueprint and a multi-yield recipe.
2. Shared-stock cases: two goals each needing three Orokin Cells with four owned; shared intermediates; batch leftovers; pending crafts kept separate.
3. Source cases: independent rolls, mutually exclusive rotations, conditional and unknown probabilities, vendor currency and unavailable routes.
4. Catalog workloads: representative and stratified/random categories, then large active-goal sets. Record median and maximum recomputation time, result stability, loaded data size and production bundle delta.
5. Compare exact small-case results against an exhaustive oracle before measuring larger heuristic rankings.

Never invent mission durations. When timings/costs are unknown, report overlap or probability metrics and label the evidence. A benchmark result is bounded to its model and workload.

## Milestone 3 shared allocator

- The exact small-case oracle exhausts the two legal recipe choices for a widget goal competing with a later goal for shared stock. It compares recipe identity, inventory allocation and total exact source need; all expected quantities match the engine.
- Focused contract cases cover repeated shared stock, shared intermediates, owned output short-circuit, blueprint-only ownership, direct acquisition versus explicit craft choice, optional recipes, exact blueprint links, consumed/reusable/unknown blueprint behavior, batch leftovers, inactive/priority ordering, sparse stock, pending quantities, unknown credits, locked/unavailable sources, cycles and work limits.
- Cross-feature regression pins Aklex to exactly two Lex inputs and verifies the same exact item requirement in the shared plan. Inventory reverse-use alternatives retain min/max counts rather than summing recipe alternatives. This is correctness evidence, not a global optimization claim.
- `npm run build` transforms 1,007 modules; Vite phase 22.32s; optimizer Worker 410.78 kB. The static `sharedRequirementCatalog` chunk is 2,079.48 kB / 144.65 kB gzip and includes normalized recipes and compact source identities. No pre-M3 comparison asset measurement exists, and no browser load/decode, recomputation, heap, or mobile timing has yet been captured. Measure these in M4/M5 before setting targets.
- The engine accepts a distinct pending-Foundry input and verifies it independently from owned stock. The current profile/store path has no reliable pending job source, so no runtime speed or Foundry awareness is claimed.

## Milestone 4 synthetic workload

`npm run benchmark:farming-planner` runs on Node v22.16 / Windows x64 and covers route decoding plus deterministic 1, 5, 10, 20 and 25-goal synthetic recomputations against the 30-source, 42,746-route snapshot.

| Measurement | Result |
| --- | ---: |
| Compressed route data | 6,276,683 bytes |
| Decoded route JSON | 84,531,990 bytes |
| Dataset SHA-256 | `6c4b845f37975b8b125e425059c36e97692591df1964680859fb70b91ac26c1a` |
| Gzip decode | 99.57 ms |
| JSON parse | 333.58 ms |
| Node heap delta | +153.02 MiB |
| Process RSS delta | +329.12 MiB |
| 1 goal recompute median / max | 7.04 / 8.68 ms |
| 5 goals recompute median / max | 7.29 / 7.65 ms |
| 10 goals recompute median / max | 7.86 / 7.98 ms |
| 20 goals recompute median / max | 8.27 / 9.32 ms |
| 25 goals recompute median / max | 9.31 / 10.34 ms |

The run checks stable output hashes for repeated synthetic inputs. These are desktop Node measurements, not browser Worker timings. No pre-overhaul baseline harness exists, no target is inferred from these numbers, and they do not show improvement versus the old planner. The current build's largest Farming-related chunks are `sharedRequirementCatalog` 2,080.46 kB / 144.98 kB gzip, source catalog 7,152.18 kB / 919.19 kB gzip, and full catalog 13,754.54 kB / 1,162.54 kB gzip. Browser transfer/decode, Worker memory and phone response time remain open measurements.
