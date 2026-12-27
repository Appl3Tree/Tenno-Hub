import assert from 'node:assert/strict';

const morphics = 'items:/Lotus/Types/Items/MiscItems/Morphic';
const rhino = 'items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeBlueprint';
const rhinoNeuroptics = 'items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint';
const stageDimensions = { width: 1280, height: 720 };

export async function verifyWave2(browser, { base, fixture, instant, veteran }) {
    const origin = new URL(base).origin;
    const seed = JSON.parse(veteran);
    const scenarios = [
        ['DEV-008/WF-012 shared Foundry stock and stable totals', async ({ page, visit, importPack }) => {
            const goals = [[rhino, undefined], [morphics, true], [rhinoNeuroptics, false]].map(([catalogId, isActive], index) => ({
                id: `wave2-${index}`, catalogId, type: 'item', qty: 1, isActive, createdAtIso: instant, updatedAtIso: instant,
            }));
            await importPack({ ...seed, inventory: { ...seed.inventory, counts: { [morphics]: 1 } }, goals,
                syndicates: [{ id: 'syndicate_steel_meridian', name: 'Steel Meridian', rank: 0 }] });
            const surface = await visit('goals');
            const counts = () => Promise.all(['Tracked goals', 'Active', 'Completed', 'Remaining'].map((label) =>
                surface.locator('section').first().getByText(label, { exact: true }).evaluate(node => node.nextElementSibling.textContent.trim())));
            const baseline = await counts();
            assert.deepEqual(baseline.slice(0, 3), ['3', '2', '1']);
            for (const [tab, heading] of [['Requirements', 'Syndicate sacrifices'], ['Combined', 'Combined Foundry materials'], ['Personal', 'Personal Goals'], ['Combined', 'Combined Foundry materials']]) {
                await surface.getByRole('button', { name: new RegExp(`^${tab}(?:$| )`) }).first().click();
                await surface.getByRole('heading', { name: heading, exact: true }).waitFor();
                assert.deepEqual(await counts(), baseline);
            }
            const line = surface.getByRole('listitem').filter({ hasText: /Morphics.*2 missing/s });
            await line.scrollIntoViewIfNeeded();
            await line.waitFor();
            assert.match(await line.innerText(), /Steel Meridian/);
            await surface.getByRole('button', { name: 'View Farming routes' }).click();
            await page.waitForURL(url => url.hash === '#/farming');
            const relics = await visit('relic-planner', 'relic_planner');
            assert.equal(await relics.getByText('Active goals', { exact: true }).evaluate(node => node.nextElementSibling.textContent.trim()), '2');
            return { stats: baseline, sharedMorphicsRemaining: 2 };
        }],
        ['WF-011 mastery override and Rank 40', async ({ page, visit }) => {
            const surface = await visit('mastery');
            await surface.getByRole('button', { name: /^All Unmastered/ }).click();
            await surface.getByRole('textbox', { name: 'Search equipment' }).fill('Kuva Ayanga');
            await surface.getByText(/R40 max.*4,000 XP/).waitFor();
            await surface.getByRole('button', { name: 'Mark Mastered', exact: true }).click();
            const confirm = page.getByRole('alertdialog', { name: 'Confirm manual mastery override' });
            await confirm.getByText(/1 unowned/).waitFor();
            await page.keyboard.press('Escape');
            await confirm.waitFor({ state: 'hidden' });
            await surface.getByRole('checkbox', { name: 'Select Kuva Ayanga' }).check();
            await surface.getByRole('button', { name: 'Mark 1 Mastered' }).click();
            await confirm.getByRole('button', { name: 'Mark Mastered' }).click();
            await surface.getByText('No items match this view.').waitFor();
            return { single: 'canceled by Escape', batch: 'confirmed', rank40: '4,000 XP' };
        }],
        ['UX-007 guest next unlock and optional local import', async ({ page, visit }) => {
            const dashboard = await visit('dashboard');
            const next = dashboard.getByRole('link', { name: 'See next unlock' });
            const href = await next.getAttribute('href');
            assert.match(href, /^#\/prereqs\?focus=[^&]+&from=dashboard$/);
            await next.click();
            await page.waitForURL(url => url.hash === href);
            await page.getByRole('link', { name: /Back to Dashboard/ }).click();
            const importLink = dashboard.getByRole('link', { name: 'Review profile import', exact: true });
            await importLink.first().click();
            await page.waitForURL(url => url.hash === '#/imports?from=dashboard');
            await page.getByText(/into browser storage without signing in/).waitFor();
            await page.getByRole('link', { name: /Back to Dashboard/ }).click();
            await page.waitForURL(url => url.hash === '#/dashboard');
            return { unlockHref: href, localImport: 'return to Dashboard' };
        }],
        ['DEV-015 feed status and occurrence completion across surfaces', async ({ page, visit, feed }) => {
            const dashboard = await visit('dashboard');
            const alerts = dashboard.getByRole('tab', { name: /^Alerts/ });
            await dashboard.getByText('WFCD live', { exact: true }).waitFor();
            await alerts.click();
            const done = dashboard.getByRole('button', { name: /^Mark alert done:/ });
            await done.click();

            const world = await visit('world-state', 'world_state');
            const refresh = world.getByRole('button', { name: 'Refresh', exact: true });
            const bell = page.getByRole('button', { name: /^Live events and urgent alerts/ });
            async function assertFeed(phase, label) {
                feed.mode = phase;
                await refresh.click();
                await world.getByText(label, { exact: true }).waitFor();
                await bell.click();
                const popover = page.getByRole('dialog', { name: 'Live events and urgent alerts' });
                await popover.getByText(label, { exact: true }).waitFor();
                await popover.getByRole('button', { name: 'Close live alerts' }).click();
                await visit('dashboard');
                await dashboard.getByRole('status').getByText(label, { exact: true }).waitFor();
                await visit('world-state', 'world_state');
            }
            await assertFeed('unavailable', 'WFCD degraded');
            await assertFeed('official', 'DE official fallback');
            await assertFeed('partial', 'WFCD degraded');
            await world.getByText(/Missing from WFCD: alerts/).waitFor();
            await assertFeed('live', 'WFCD recovered');
            await world.getByRole('button', { name: /^(?:Activities|Events, Invasions & Nightwave)$/ }).click();
            const undo = world.getByRole('button', { name: /Mark.*not done:.*Wave 2 Alert/i });
            await undo.click();
            await visit('dashboard');
            if ((await alerts.getAttribute('aria-selected')) !== 'true') await alerts.click();
            await done.waitFor();
            return { surfaces: ['Dashboard', 'Bell', 'World State'], restoredCompletion: 'retained and undone' };
        }],
        ['DEV-007/QA-006 keyboard calendar and rollover while editing', async ({ page, visit, importPack, feed }) => {
            const pre = new Date('2026-11-29T23:58:45Z');
            await page.clock.install({ time: pre });
            feed.timestamp = pre.toISOString();
            await importPack({ ...seed, prereqs: { completed: { quest_awakening: true, quest_vors_prize: true, hub_cetus: true } } });
            const main = await visit('dashboard');
            await main.getByRole('tab', { name: /^Resets/ }).click();
            await main.getByRole('button', { name: 'Calendar', exact: true }).click();
            const toggle = main.getByRole('button', { name: 'Toggle completion for Ostrons', exact: true });
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
            const details = main.getByRole('button', { name: 'View details for Ostrons', exact: true });
            await details.press('Enter');
            const modal = page.getByRole('dialog', { name: 'Ostrons' });
            await modal.getByRole('button', { name: 'Close details' }).waitFor();
            await page.keyboard.press('Escape');
            await modal.waitFor({ state: 'hidden' });
            assert(await details.evaluate(node => document.activeElement === node));
            const search = page.getByRole('combobox', { name: 'Catalog search', exact: true });
            await search.fill('braton');
            await search.press('Home');
            await search.press('Shift+ArrowRight');
            const before = feed.requests;
            feed.timestamp = new Date('2026-11-30T00:00:00Z').toISOString();
            await page.clock.fastForward(120_000);
            const input = await search.evaluate(node => [document.activeElement === node, node.value, node.selectionStart, node.selectionEnd]);
            assert.deepEqual(input, [true, 'braton', 0, 1]);
            assert.equal(feed.requests - before, 1);
            await search.press('Escape');
            await main.getByRole('button', { name: 'Today', exact: true }).click();
            assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
            return { rollover: 'daily and Monday', feedRefreshes: 1, preservedInput: input };
        }],
    ];

    return Promise.all(scenarios.map(async ([id, run]) => {
        const context = await browser.newContext({ viewport: stageDimensions, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC' });
        try {
            const feed = { mode: 'live', timestamp: instant, requests: 0 };
            const alertTime = Date.parse(instant);
            const alert = {
                id: 'wave2-audit-alert', activation: new Date(alertTime - 60_000).toISOString(), expiry: new Date(alertTime + 60 * 60_000).toISOString(),
                description: 'Wave 2 Alert', mission: { node: 'E Prime (Earth)', type: 'Defense' },
            };
            const headers = { 'Access-Control-Allow-Origin': '*' };
            await context.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.origin === origin) return route.continue();
                if (url.origin === 'https://api.warframestat.us' && url.pathname === '/pc') {
                    feed.requests++;
                    return feed.mode === 'official' || feed.mode === 'unavailable' ? route.fulfill({ status: 404, json: {}, headers })
                        : route.fulfill({ json: { ...fixture, timestamp: feed.timestamp, alerts: feed.mode === 'partial' ? undefined : [alert], events: [], invasions: [], nightwave: null, fissures: [] }, headers });
                }
                if (url.origin === 'https://api.warframe.com' && url.pathname === '/cdn/worldState.php' && feed.mode === 'official') {
                    return route.fulfill({ json: { Time: Date.parse(feed.timestamp) / 1000, Alerts: [{ _id: { $oid: alert.id }, Activation: Date.parse(alert.activation), Expiry: Date.parse(alert.expiry) }] }, headers });
                }
                return route.fulfill({ status: 503, body: '', headers });
            });
            const page = await context.newPage();
            const issues = [];
            page.on('pageerror', error => issues.push(error.message));
            page.setDefaultTimeout(7_000);
            if (!id.startsWith('DEV-007')) await page.clock.setFixedTime(new Date(instant));
            const visit = async (slug, key = slug) => {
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
            const facts = await run({ page, visit, importPack, feed });
            assert.deepEqual(issues, []);
            return { id, ok: true, ...facts };
        } catch (error) {
            return { id, ok: false, error: error.message };
        } finally {
            await context.close();
        }
    }));
}
