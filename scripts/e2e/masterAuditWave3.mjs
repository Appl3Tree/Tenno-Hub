import assert from 'node:assert/strict';

const ARCANE_TEMPO = '/Lotus/Upgrades/CosmeticEnhancers/Offensive/GolemArcaneShotgunSpeedOnCrit';
const BRATON_PRIME = '/Lotus/Weapons/Tenno/Rifle/BratonPrime';
const VESPER = 'node:mr/venus/vesper-strait';
const DESDEMONA = 'node:mr/uranus/desdemona-(caches)';
const LAOMEDEIA = 'node:mr/neptune/laomedeia';
const SECRET_NODE = 'node:mr/dark-refractory-deimos/the-guilty';
const SANCTUARY = 'activity:sanctuary-onslaught';
const LITH_G16 = '/Lotus/Types/Game/Projections/T1VoidProjectionGlaivePrimeABronze';
const AXI_A24 = '/Lotus/Types/Game/Projections/T4VoidProjectionKullervoPrimeCBronze';
const stageDimensions = { width: 1280, height: 720 };

export async function verifyWave3(browser, { base, fixture, instant, veteran }) {
    const origin = new URL(base).origin;
    const seed = JSON.parse(veteran);
    const alertTime = Date.parse(instant);
    const liveFixture = {
        ...fixture,
        timestamp: instant,
        apiTimestamp: instant,
        fissures: [
            {
                id: 'wave3-fissure-1',
                node: 'E Prime (Earth)',
                nodeKey: 'E Prime (Earth)',
                missionType: 'Exterminate',
                missionTypeKey: 'Exterminate',
                enemy: 'Grineer',
                enemyKey: 'Grineer',
                tier: 'Lith',
                tierNum: 1,
                activation: new Date(alertTime - 60_000).toISOString(),
                expiry: new Date(alertTime + 3_600_000).toISOString(),
                eta: '1h',
                isStorm: false,
                isHard: false,
                expired: false,
            },
        ],
        sortie: {
            id: 'wave3-sortie-1',
            activation: new Date(alertTime - 60_000).toISOString(),
            expiry: new Date(alertTime + 7_200_000).toISOString(),
            boss: 'Phorid',
            faction: 'Infested',
            rewardPool: 'Sortie Rewards',
            variants: [
                { node: 'E Prime (Earth)', missionType: 'Exterminate', modifier: 'Augmented Enemy Armor', modifierDescription: '' },
            ],
        },
    };

    const scenarios = [
        ['DEV-001 exact Arcane rank editor across Arcanes, Dossier, and Star Chart', async ({ page, visit, importPack }) => {
            await importPack({
                ...seed,
                inventory: {
                    ...seed.inventory,
                    counts: { ...seed.inventory.counts, [`mods:${ARCANE_TEMPO}`]: 6 },
                    arcaneRanks: { [ARCANE_TEMPO]: { '5': 1 } },
                    arcaneRankCounts: { [ARCANE_TEMPO]: { '0': 3, '5': 1 } },
                    arcaneUnknownRankCounts: { [ARCANE_TEMPO]: 2 },
                },
            });

            // 1) Arcanes page: decrement only R0 from R0×3 / R5×1 / Unknown×2 -> R0×2 / R5×1 / Unknown×2 (total 5, >=25 R0 eq.)
            const arcanes = await visit('arcanes');
            await arcanes.getByRole('searchbox', { name: 'Search arcane catalog' }).fill('Arcane Tempo');
            const trigger = arcanes.getByRole('button', { name: 'Edit exact owned rank copies for Arcane Tempo' }).first();
            await trigger.waitFor();
            await trigger.click();
            const dialog = page.getByRole('dialog', { name: 'Exact Arcane rank quantities for Arcane Tempo' });
            await dialog.waitFor();
            assert.equal(await dialog.locator('[data-arcane-total-copies]').textContent(), 'Total owned: 6');
            assert.match(await dialog.locator('[data-arcane-r0-equivalent]').textContent(), /26 R0 eq\./);
            await dialog.getByRole('button', { name: 'Remove one R0 copy of Arcane Tempo' }).click();
            assert.equal(await dialog.locator('[data-arcane-rank-count="0"]').textContent(), '2');
            assert.equal(await dialog.locator('[data-arcane-rank-count="5"]').textContent(), '1');
            assert.equal(await dialog.locator('[data-arcane-unknown-count]').textContent(), '2');
            assert.equal(await dialog.locator('[data-arcane-total-copies]').textContent(), 'Total owned: 5');
            assert.match(await dialog.locator('[data-arcane-r0-equivalent]').textContent(), /25 R0 eq\./);
            await page.keyboard.press('Escape');
            await dialog.waitFor({ state: 'hidden' });
            assert.equal(await trigger.evaluate(node => document.activeElement === node), true);

            // 2) Dossier inline editor reflects persisted exact counts and updates equivalence/total together
            await page.goto(`${base}#search-detail?kind=arcane&id=${encodeURIComponent(ARCANE_TEMPO)}`, { waitUntil: 'domcontentloaded' });
            const dossier = page.getByRole('dialog').first();
            await dossier.getByRole('heading', { name: 'Arcane Tempo', exact: true }).waitFor();
            const overviewTab = dossier.getByRole('tab', { name: /Overview/ });
            if (await overviewTab.isVisible().catch(() => false)) await overviewTab.click();
            const inlineRegion = dossier.locator('[aria-label="Exact Arcane rank quantities for Arcane Tempo"]');
            await inlineRegion.waitFor();
            assert.equal(await inlineRegion.locator('[data-arcane-total-copies]').textContent(), 'Total owned: 5');
            assert.match(await inlineRegion.locator('[data-arcane-r0-equivalent]').textContent(), /25 R0 eq\./);
            await inlineRegion.getByRole('button', { name: 'Add one unknown-rank copy of Arcane Tempo' }).click();
            assert.equal(await inlineRegion.locator('[data-arcane-total-copies]').textContent(), 'Total owned: 6');
            await inlineRegion.getByRole('button', { name: 'Remove one unknown-rank copy of Arcane Tempo' }).click();
            assert.equal(await inlineRegion.locator('[data-arcane-total-copies]').textContent(), 'Total owned: 5');

            // 3) Star Chart inspector uses the same exact Arcane editor (no flat stepper)
            await page.goto(`${base}#/star-chart?realm=proxima&view=list&node=${encodeURIComponent(VESPER)}`, { waitUntil: 'domcontentloaded' });
            const inspector = page.locator('aside.wf-inspector');
            await inspector.getByRole('heading', { name: 'Vesper Strait', exact: true }).waitFor();
            await inspector.getByRole('group', { name: 'Drop variants' }).getByRole('button', { name: /^Mission Rewards/ }).click();
            const scTrigger = inspector.getByRole('button', { name: 'Edit exact owned rank copies for Arcane Tempo' });
            await scTrigger.waitFor();
            assert.equal(await inspector.getByRole('button', { name: 'Increase owned count: Arcane Tempo' }).count(), 0);
            await scTrigger.click();
            const scDialog = page.getByRole('dialog', { name: 'Exact Arcane rank quantities for Arcane Tempo' });
            await scDialog.waitFor();
            assert.equal(await scDialog.locator('[data-arcane-total-copies]').textContent(), 'Total owned: 5');
            assert.match(await scDialog.locator('[data-arcane-r0-equivalent]').textContent(), /25 R0 eq\./);
            await page.keyboard.press('Escape');
            return { totalAfterR0Decrement: 5, r0Equiv: '>=25', surfaces: ['Arcanes', 'Dossier', 'StarChart'] };
        }],

        ['DEV-012/UX-005/DEV-004 bulk inventory preview/undo, Safe to Sell goal protection, and specialist history', async ({ page, visit, importPack }) => {
            await importPack({
                ...seed,
                inventory: {
                    ...seed.inventory,
                    counts: {
                        ...seed.inventory.counts,
                        [`items:${BRATON_PRIME}`]: 1,
                    },
                },
                goals: [
                    { id: 'w3-goal-braton-prime', type: 'item', catalogId: `items:${BRATON_PRIME}`, qty: 2, isActive: true, priority: 1, createdAtIso: instant, updatedAtIso: instant },
                ],
            });

            // 1) Cross-class weapon filter popstate regression: Primary -> Secondary -> Tome -> Back restores Primary without Tome chip
            const inv = await visit('inventory?tab=weapons&sub=primary', 'inventory');
            const filtersToggle = inv.locator('button[aria-controls="inventory-advanced-filters"]');
            if ((await filtersToggle.getAttribute('aria-expanded')) === 'false') await filtersToggle.click();
            await inv.getByRole('button', { name: 'Secondary', exact: true }).first().click();
            await page.waitForURL(url => url.hash.includes('sub=secondary'));
            const tomeChip = inv.getByRole('button', { name: /^Tome:/i }).first();
            await tomeChip.waitFor();
            await tomeChip.click();
            await inv.getByRole('button', { name: /Remove Weapon type: Tome included filter/i }).waitFor();
            await page.goBack();
            await page.waitForURL(url => url.hash.includes('sub=primary'));
            assert.equal(await inv.getByRole('button', { name: /Remove Weapon type: Tome included filter/i }).count(), 0);

            // 2) Bulk preview distinguishes owned vs catalog scope & undo restores exact snapshot
            const search = inv.getByRole('searchbox', { name: 'Search inventory items' });
            await search.fill('Braton');
            await inv.getByRole('button', { name: 'Braton Prime', exact: true }).first().waitFor();
            await inv.getByRole('button', { name: 'Bulk actions', exact: true }).click();
            const bulkDialog = page.getByRole('dialog', { name: 'Review bulk inventory changes' });
            await bulkDialog.waitFor();
            await bulkDialog.getByLabel('Rows to review').selectOption('filtered');
            await bulkDialog.getByLabel('Stock scope').selectOption('owned');
            await bulkDialog.getByLabel('Action').selectOption('count');
            await bulkDialog.getByLabel('New owned count').fill('4');
            const statusText = await bulkDialog.getByRole('status').innerText();
            assert.match(statusText, /1 with owned copies · 0 without owned copies/);
            assert.match(statusText, /catalog items without owned copies are outside this stock scope/);
            await bulkDialog.getByRole('button', { name: 'Apply changes' }).click();
            await bulkDialog.waitFor({ state: 'hidden' });
            const undoBtn = inv.getByRole('button', { name: 'Undo bulk change' });
            await undoBtn.waitFor();
            assert.equal(await inv.getByRole('spinbutton', { name: 'Owned quantity for Braton Prime' }).first().inputValue(), '4');
            await undoBtn.click();
            assert.equal(await inv.getByRole('spinbutton', { name: 'Owned quantity for Braton Prime' }).first().inputValue(), '1');
            await search.clear();

            // 3) Safe to Sell protects owned Braton Prime reserved by an active goal
            await inv.getByRole('button', { name: 'Safe to Sell', exact: true }).first().click();
            await search.fill('Braton Prime');
            const row = inv.locator('[data-collection-row-id="items:/Lotus/Weapons/Tenno/Rifle/BratonPrime"]').first();
            await row.waitFor();
            const rowText = await row.innerText();
            assert.match(rowText, /Protected/i);
            assert.doesNotMatch(rowText, /\bSafe\b/);

            // 4) Specialist URL copy/reload round-trip on Mods (excluding private Riven searches)
            await page.goto(`${base}#/mods?tab=weapons&sub=pistol&q=Galvanized&own=unowned&sort=rank-desc`, { waitUntil: 'domcontentloaded' });
            const mods = page.locator('[data-active-route="mods"]');
            await mods.getByRole('heading').first().waitFor();
            assert.equal(await mods.getByRole('searchbox', { name: 'Search mod catalog' }).inputValue(), 'Galvanized');
            assert.equal(await mods.getByRole('combobox', { name: 'Sort mod catalog' }).inputValue(), 'rank-desc');
            return { bulkOwnedOnly: true, undoRestored: true, safeToSellProtectedGoal: true, crossClassBackClean: true };
        }],

        ['PERF-007 Codex Grid/List zero worker re-query, versioned assets, and catalogMedia online recovery', async ({ page, mediaControl }) => {
            mediaControl.failManifest = true;
            await page.addInitScript(() => {
                window.__w3WorkerQueries = 0;
                const origPost = Worker.prototype.postMessage;
                Worker.prototype.postMessage = function (msg, ...rest) {
                    if (msg && typeof msg === 'object' && msg.type === 'query') window.__w3WorkerQueries += 1;
                    return origPost.call(this, msg, ...rest);
                };
            });
            await page.goto(`${base}#/codex`, { waitUntil: 'domcontentloaded' });
            const codex = page.locator('[data-active-route="codex"]');
            await codex.getByRole('heading').first().waitFor();
            await page.waitForFunction(() => {
                const status = document.querySelector('h1#codex-page-title + span[role="status"]');
                return Boolean(status && /collectible/i.test(status.textContent || '') && !/updating|Loading/i.test(status.textContent || ''));
            }, undefined, { timeout: 15_000 });

            // 1) Versioned codex index URL requested
            assert(mediaControl.codexIndexUrls.some(u => /[?&](?:version|v|build)=/.test(u)), `Expected versioned codex index URL, got ${JSON.stringify(mediaControl.codexIndexUrls)}`);

            // 2) Failed manifest -> thumbs transition to unavailable (never stuck loading/pulsing)
            await page.waitForFunction(() => {
                const thumbs = Array.from(document.querySelectorAll('[data-media-status]'));
                return thumbs.length > 0 && thumbs.every(el => el.getAttribute('data-media-status') === 'unavailable');
            }, undefined, { timeout: 8_000 });
            const pulsingWhileUnavailable = await codex.locator('[data-media-status="unavailable"].animate-pulse').count();
            assert.equal(pulsingWhileUnavailable, 0);

            // 3) Toggle Grid <-> List issues ZERO new worker query messages
            const queriesBeforeToggle = await page.evaluate(() => window.__w3WorkerQueries);
            await codex.getByRole('button', { name: 'List', exact: true }).click();
            await codex.getByRole('button', { name: 'Grid', exact: true }).click();
            await page.waitForTimeout(150);
            const queriesAfterToggle = await page.evaluate(() => window.__w3WorkerQueries);
            assert.equal(queriesAfterToggle, queriesBeforeToggle, `Grid<->List triggered ${queriesAfterToggle - queriesBeforeToggle} worker queries`);

            // 4) Online event recovers manifest from unavailable -> ready/loaded
            mediaControl.failManifest = false;
            await page.evaluate(() => window.dispatchEvent(new Event('online')));
            await page.waitForFunction(() => {
                const thumbs = Array.from(document.querySelectorAll('[data-media-status]'));
                return thumbs.length > 0 && thumbs.some(el => el.getAttribute('data-media-status') !== 'unavailable' && el.getAttribute('data-media-status') !== 'loading');
            }, undefined, { timeout: 10_000 });

            return {
                versionedCodexIndex: mediaControl.codexIndexUrls[0],
                workerQueriesOnViewToggle: queriesAfterToggle - queriesBeforeToggle,
                mediaRecovery: 'unavailable -> ready on online',
            };
        }],

        ['PERF-004/DEV-004/DEV-016/QA-005 Star Chart reward tables, URL redaction, and live filter remain-All', async ({ page }) => {
            // 1) Star Chart browse URL round-trip + history + redaction
            const vesperHash = `#/star-chart?realm=proxima&node=${encodeURIComponent(VESPER)}&sp=1&view=list&endless=1`;
            await page.goto(`${base}${vesperHash}`, { waitUntil: 'domcontentloaded' });
            const sc = page.locator('[data-active-route="starchart"]');
            const inspector = page.locator('aside.wf-inspector');
            await inspector.getByRole('heading', { name: 'Vesper Strait', exact: true }).waitFor();

            // Extra (Steel Path) tab exact reward
            await inspector.getByRole('group', { name: 'Drop variants' }).getByRole('button', { name: /^Extra \(Steel Path\)/ }).click();
            await inspector.getByText('200X Cubic Diodes', { exact: false }).first().waitFor();
            assert.match(await inspector.innerText(), /28\.57%/);

            // Switch to Normal -> Mission Rewards + Caches isolation
            await sc.getByRole('button', { name: 'Normal', exact: true }).click();
            await inspector.getByRole('group', { name: 'Drop variants' }).getByRole('button', { name: /^Mission Rewards/ }).click();
            await inspector.getByText('Arcane Tempo', { exact: false }).first().waitFor();
            await inspector.getByRole('group', { name: 'Drop variants' }).getByRole('button', { name: /^Caches/ }).click();
            await inspector.getByText('Tether', { exact: false }).first().waitFor();
            assert.equal(await inspector.getByText('Arcane Tempo', { exact: true }).count(), 0);

            // History Back restores Steel Path
            await page.goBack();
            await page.waitForURL(url => url.hash.includes('sp=1'));

            // Desdemona Caches Rotation C repeated slot odds (15.49% / 4.51%)
            await page.goto(`${base}#/star-chart?realm=origin&view=list&node=${encodeURIComponent(DESDEMONA)}`, { waitUntil: 'domcontentloaded' });
            await inspector.getByRole('heading', { name: 'Desdemona', exact: true }).waitFor();
            await inspector.getByRole('group', { name: 'Drop variants' }).getByRole('button', { name: /^Caches/ }).click();
            await inspector.getByLabel('Reward rotation').selectOption('C');
            assert.match(await inspector.innerText(), /400 Endo.*15\.49% \/ 4\.51%/s);

            // Laomedeia Steel Path Normal table fallback + credit bundles unchanged
            await page.goto(`${base}#/star-chart?realm=origin&view=list&sp=1&node=${encodeURIComponent(LAOMEDEIA)}`, { waitUntil: 'domcontentloaded' });
            await inspector.getByRole('heading', { name: 'Laomedeia', exact: true }).waitFor();
            await inspector.getByRole('group', { name: 'Drop variants' }).getByRole('button', { name: /^Mission Rewards/ }).click();
            const laoText = await inspector.innerText();
            assert.match(laoText, /Normal table fallback/i);
            assert.match(laoText, /2 × 10,000 Credits/);
            assert.match(laoText, /5 × 10,000 Credits/);

            // Sanctuary Onslaught parent mastery toggle preserves published rows
            await page.goto(`${base}#/star-chart?view=activities&activity=${encodeURIComponent(SANCTUARY)}`, { waitUntil: 'domcontentloaded' });
            await inspector.getByRole('heading', { name: 'Sanctuary Onslaught', exact: true }).waitFor();
            await inspector.getByLabel('Reward rotation').selectOption('A');
            const markKhora = inspector.getByRole('button', { name: 'Mark mastered: Khora' }).first();
            await markKhora.waitFor();
            await markKhora.click();
            await inspector.getByText('Khora Chassis Blueprint', { exact: false }).first().waitFor();
            assert.match(await inspector.innerText(), /7\.14%/);

            // Concealed secret node redacted from URL & UI under spoiler protection
            await page.goto(`${base}#/star-chart?view=map&realm=dark-refractory&node=${encodeURIComponent(SECRET_NODE)}`, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => !window.location.hash.includes('node='));
            assert.equal(await sc.getByText('The Guilty', { exact: false }).count(), 0);

            // DEV-016 live filter remain-All on disappearance and return
            await sc.getByRole('button', { name: 'Activities & Modes', exact: true }).click();
            const modes = sc.locator('[data-star-chart-modes-view="true"]');
            await modes.getByRole('button', { name: /^Live now/ }).click();
            const typeSelect = modes.getByLabel('Filter live occurrences by type');
            await typeSelect.selectOption('sortie');
            await modes.getByText('Lith Fissure', { exact: false }).waitFor({ state: 'hidden' });
            const controls = sc.locator('[data-star-chart-controls="true"]');
            await controls.locator('summary', { hasText: /^Live overlays/ }).click();
            await controls.getByLabel('Sortie', { exact: true }).uncheck();
            await modes.getByText('Lith Fissure', { exact: false }).first().waitFor();
            assert.equal(await typeSelect.count() === 0 || (await typeSelect.inputValue()) === 'all', true);
            await controls.getByLabel('Sortie', { exact: true }).check();
            assert.equal(await typeSelect.inputValue(), 'all');
            await modes.getByText('Lith Fissure', { exact: false }).first().waitFor();
            await typeSelect.selectOption('sortie');
            assert.equal(await typeSelect.inputValue(), 'sortie');
            return { tablesVerified: ['Vesper', 'Desdemona', 'Laomedeia', 'Sanctuary'], secretRedacted: true, liveFilterRemainAll: true };
        }],

        ['WF-010 Relic Evergreen (Perita), Radshare independence, unrecorded stock, and market quote provenance', async ({ page, mediaControl }) => {
            // 1) Evergreen (Perita) Lith G16 with absent market quote -> no 0p, stock unrecorded
            mediaControl.marketMode = 'absent';
            await page.goto(`${base}#search-detail?kind=item&id=${encodeURIComponent(LITH_G16)}`, { waitUntil: 'domcontentloaded' });
            const dialog = page.getByRole('dialog').first();
            await dialog.getByRole('tab', { name: /^Relic Rewards$/ }).click();
            const rewards = dialog.getByRole('region', { name: 'Relic Rewards', exact: true });
            await rewards.waitFor();
            const g16Text = await rewards.innerText();
            assert.match(g16Text, /Evergreen \(Perita\)/);
            assert.match(g16Text, /Relic stock unrecorded/);
            assert.match(g16Text, /No recent quote/);
            assert.doesNotMatch(g16Text, /\b0p\b|~0p/);

            // 2) Relic Planner shows Lith G16 as Evergreen (Perita) with Unrecorded stock
            await page.goto(`${base}#/relic-planner`, { waitUntil: 'domcontentloaded' });
            const relics = page.locator('[data-active-route="relic_planner"]');
            await relics.getByRole('heading').first().waitFor();
            const allRelicsBtn = relics.getByRole('button', { name: 'All Relics', exact: true });
            if ((await allRelicsBtn.getAttribute('aria-pressed')) !== 'true') await allRelicsBtn.click();
            await relics.getByRole('searchbox', { name: 'Search relics or reward items' }).fill('Lith G16');
            await relics.getByText('Evergreen (Perita)', { exact: true }).first().waitFor();
            await relics.getByText('Unrecorded', { exact: true }).first().waitFor();

            // 3) Axi A24 Dossier with fresh synthetic market quote (80p) -> exact Solo 10.0% vs 4-Player Share 34.4%
            mediaControl.marketMode = 'fresh';
            await page.goto('about:blank');
            await page.goto(`${base}#search-detail?kind=item&id=${encodeURIComponent(AXI_A24)}`, { waitUntil: 'domcontentloaded' });
            const a24Dialog = page.getByRole('dialog').first();
            await a24Dialog.getByRole('tab', { name: /^Relic Rewards$/ }).click();
            const a24Rewards = a24Dialog.getByRole('region', { name: 'Relic Rewards', exact: true });
            await a24Rewards.waitFor();
            await a24Rewards.getByRole('combobox', { name: 'Refinement', exact: true }).selectOption('Radiant');
            await a24Rewards.getByText('10.0%', { exact: true }).first().waitFor();
            await a24Rewards.getByRole('button', { name: '4-Player Share', exact: true }).click();
            await a24Rewards.getByText('34.4%', { exact: true }).first().waitFor();
            const a24Text = await a24Rewards.innerText();
            assert.match(a24Text, /Possible Reward/);
            assert.match(a24Text, /Observed quote.*~80p/i);
            return { peritaBadge: 'Evergreen (Perita)', axiA24RadiantSolo: '10.0%', axiA24RadiantShare4: '34.4%', absentQuoteNoZeroP: true };
        }],

        ['UX-008 320px narrow reflow, landscape support, and keyboard map/board accessibility', async ({ page }) => {
            const checked = [];
            for (const [width, height] of [[320, 640], [640, 360]]) {
                await page.setViewportSize({ width, height });
                for (const [slug, key] of [['star-chart', 'starchart'], ['komi-solver', 'komi_solver'], ['portau-solver', 'portau_solver']]) {
                    await page.goto(`${base}#/${slug}`, { waitUntil: 'domcontentloaded' });
                    const surface = page.locator(`[data-active-route="${key}"]`);
                    await surface.getByRole('heading').first().waitFor();
                    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
                    assert(overflow <= 1, `${slug} at ${width}x${height} overflowed horizontally by ${overflow}px`);
                    checked.push(`${slug}@${width}x${height}:0px`);
                }
            }
            // Keyboard arrow movement on Komi grid + accessible Portau rank slots
            await page.setViewportSize({ width: 390, height: 844 });
            await page.goto(`${base}#/komi-solver`, { waitUntil: 'domcontentloaded' });
            const komiGrid = page.locator('[role="grid"]').first();
            await komiGrid.waitFor();
            const firstCell = komiGrid.locator('button').first();
            await firstCell.focus();
            await page.keyboard.press('ArrowRight');
            const moved = await firstCell.evaluate(node => document.activeElement !== node && Boolean(document.activeElement?.closest('[role="grid"]')));
            assert.equal(moved, true, 'ArrowRight did not move focus inside Komi grid');

            await page.goto(`${base}#/portau-solver`, { waitUntil: 'domcontentloaded' });
            await page.getByRole('group', { name: 'All 13 Portau rank slots' }).waitFor();
            return { checked, komiArrowNav: true, portauSlotsAccessible: true };
        }],
    ];

    return Promise.all(scenarios.map(async ([id, run]) => {
        const context = await browser.newContext({ viewport: stageDimensions, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC' });
        try {
            const mediaControl = { failManifest: false, marketMode: 'default', codexIndexUrls: [] };
            const headers = { 'Access-Control-Allow-Origin': '*' };
            await context.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.origin === origin) {
                    if (url.pathname.endsWith('codex-index.v1.auto.json.gz')) mediaControl.codexIndexUrls.push(url.pathname + url.search);
                    if (mediaControl.failManifest && url.pathname.endsWith('catalog-media.v1.auto.json.gz')) {
                        return route.fulfill({ status: 503, body: '', headers });
                    }
                    if (url.pathname.endsWith('market-prices.v1.json')) {
                        if (mediaControl.marketMode === 'absent') return route.fulfill({ status: 503, body: '', headers });
                        if (mediaControl.marketMode === 'fresh') {
                            return route.fulfill({
                                json: {
                                    schemaVersion: 1,
                                    source: 'warframe.market',
                                    platform: 'pc',
                                    generatedAtIso: instant,
                                    catalogCount: 1,
                                    pricedCount: 1,
                                    items: {
                                        alternox_prime_blueprint: {
                                            s: 'alternox_prime_blueprint',
                                            n: 'Alternox Prime Blueprint',
                                            g: '/Lotus/Types/Recipes/Weapons/AlternoxPrimeBlueprint',
                                            p: 80,
                                            w: '48h',
                                            v: 12,
                                            d: 100,
                                        },
                                    },
                                },
                                headers,
                            });
                        }
                    }
                    return route.continue();
                }
                if (url.origin === 'https://api.warframestat.us' && url.pathname === '/pc') {
                    return route.fulfill({ json: liveFixture, headers });
                }
                return route.fulfill({ status: 503, body: '', headers });
            });
            const page = await context.newPage();
            const issues = [];
            page.on('pageerror', error => issues.push(error.message));
            page.setDefaultTimeout(10_000);
            await page.clock.setFixedTime(new Date(instant));
            const visit = async (slug, key = slug.split('?')[0]) => {
                if (page.url().startsWith(origin)) {
                    await page.evaluate((nextHash) => { window.location.hash = nextHash; }, `#/${slug}`);
                } else {
                    await page.goto(`${base}#/${slug}`, { waitUntil: 'domcontentloaded' });
                }
                const surface = page.locator(`[data-active-route="${key}"]`);
                await surface.getByRole('heading').first().waitFor();
                return surface;
            };
            const importPack = async (pack) => {
                const imports = await visit('imports');
                await imports.getByRole('tab', { name: /Tenno-Hub Backup/ }).filter({ visible: true }).first().click();
                await imports.getByPlaceholder(/Paste a Progress Pack here/).fill(JSON.stringify(pack));
                await imports.getByRole('button', { name: 'Merge from Text' }).click();
                await imports.getByText(/Progress Pack merged successfully\./).waitFor();
            };
            const facts = await run({ page, visit, importPack, mediaControl });
            assert.deepEqual(issues, []);
            return { id, ok: true, ...facts };
        } catch (error) {
            return { id, ok: false, error: error.message };
        } finally {
            await context.close();
        }
    }));
}
