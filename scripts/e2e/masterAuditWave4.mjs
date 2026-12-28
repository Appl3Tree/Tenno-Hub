import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ACCOUNT = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OROKIN_CELL = 'items:/Lotus/Types/Items/MiscItems/OrokinCell';
const BRATON_PRIME = '/Lotus/Weapons/Tenno/Rifle/BratonPrime';
const SERRATION = '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod';
const CRYO_ROUNDS = '/Lotus/Upgrades/Mods/Rifle/WeaponFreezeDamageMod';
const PRIMARY_MERCILESS = '/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill';
const selectTab = (scope, name) => scope.getByRole('tab', { name, exact: true });
const action = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' });
const status = (scope, name) => scope.getByRole('status', { name, exact: true });
const visible = (locator) => locator.waitFor({ state: 'visible' });
const hidden = (locator) => locator.waitFor({ state: 'hidden' });
const focused = (page, locator) => visible(locator.and(page.locator(':focus')));

async function readDownload(page, trigger) {
    const [download] = await Promise.all([page.waitForEvent('download'), trigger.click()]);
    return readFile(await download.path());
}

async function fieldInView(locator) {
    return locator.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const viewport = window.visualViewport;
        const x = bounds.left + bounds.width / 2;
        const y = bounds.top + bounds.height / 2;
        const hit = document.elementFromPoint(x, y);
        return y >= (viewport?.offsetTop ?? 0) && y < (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)
            && (hit === element || element.contains(hit));
    });
}

async function miniGames({ page, visit }) {
    const komi = await visit('komi-solver', 'komi_solver');
    const grid = komi.getByRole('grid');
    const point = (coordinate) => grid.getByRole('button', { name: new RegExp(`^${coordinate},`) });
    const announceKomi = komi.locator('.komi-board-panel').getByRole('status');
    for (const size of [5, 9]) {
        await komi.getByLabel('Komi board size').selectOption(String(size));
        assert.equal(await grid.getByRole('row').count(), size);
        assert.equal(await grid.getByRole('gridcell').count(), size ** 2);
        await point('A1').focus();
        await page.keyboard.press('ArrowRight');
        await focused(page, point('B1'));
        for (const coordinate of ['A1', 'B1', 'B2', 'A2']) await point(coordinate).press('Enter');
        assert.equal(await point('A1').getAttribute('aria-disabled'), 'true');
        await visible(grid.getByRole('button', { name: 'A1, temporarily forbidden by ko' }));
        await point('A1').press('Enter');
        await visible(announceKomi.getByText(/A1:.*cannot be replayed immediately/));
        await action(komi, 'Undo').press('Enter');
        await visible(grid.getByRole('button', { name: 'A1, You stone' }));
        assert.equal(await point('A2').getAttribute('aria-disabled'), 'false');
    }
    await action(komi, 'Practice vs CPU').click();
    await action(komi, 'Reset').click();
    await action(komi, 'Track a match').click();
    await visible(grid.getByRole('button', { name: 'A1, You stone' }));

    const portau = await visit('portau-solver', 'portau_solver');
    const board = portau.getByRole('group', { name: 'All 13 Portau rank slots' });
    const hand = (index) => portau.getByRole('combobox', { name: new RegExp(`^Your card ${index};`) });
    const selected = portau.getByRole('region', { name: /^Legal actions for selected / });
    const announcePortau = portau.locator('.portau-hero').getByRole('status');
    await board.getByLabel('Open A slot; change board setup').selectOption('opening-rank');
    await board.getByLabel('Open 4 slot; change board setup').selectOption('house-joker');
    for (const [i, card] of ['4', 'K', '2', '3'].entries()) await hand(i + 1).selectOption(card);
    const score = portau.getByRole('spinbutton', { name: 'Your score' });
    await score.fill('3');
    await score.press('Tab');
    await action(portau, 'Select Your card 1 (4) to play or trade').press('Enter');
    await focused(page, selected);
    await action(selected, 'Capture Joker at 4 with 4').press('Enter');
    await visible(announcePortau.getByText(/captured the Joker at 4/));
    assert.equal(await score.inputValue(), '3');
    await action(portau, 'Undo').press('Enter');
    await visible(board.getByLabel('Joker at 4, HOUSE; change board setup'));
    assert.equal(await hand(1).inputValue(), '4');
    await action(portau, 'Select Your card 2 (K) to play or trade').press('Enter');
    await action(selected, 'Play K on K for +2 points').press('Enter');
    assert.equal(await score.inputValue(), '5');
    await action(portau, 'Undo').press('Enter');
    await action(portau, 'Select Your card 1 (4) to play or trade').press('Enter');
    await action(portau, 'Discard 4 for a replacement card, costing one point').press('Enter');
    await visible(announcePortau.getByText(/discarded 4 for a one-card trade/));
    assert.equal(await score.inputValue(), '2');
    await hand(4).selectOption('Q');
    await action(portau, 'Undo').press('Enter');
    assert.equal(await hand(4).inputValue(), '');
    await action(portau, 'Undo').press('Enter');
    assert.equal(await score.inputValue(), '3');
    return { komi: { sizes: [5, 9], koRejected: true, captureUndo: true, manualRestored: true }, portau: { joker: 'no points', placement: '+2', paidTrade: '-1', drawAndTradeUndone: true } };
}

async function chartAlternatives({ page, visit }) {
    const chart = await visit('star-chart?view=map&realm=origin', 'starchart');
    const jump = chart.getByRole('combobox', { name: 'Quick Jump' });
    const ePrime = jump.getByRole('option', { name: /^E Prime on Earth/ });
    await jump.selectOption(await ePrime.getAttribute('value'));
    await action(chart, 'Go').tap();
    const inspector = page.getByRole('dialog', { name: 'E Prime', exact: true });
    await visible(inspector);
    const dismiss = action(inspector, 'Close Star Chart inspector');
    assert(await fieldInView(dismiss), 'Quick Jump inspector Close is occluded');
    await dismiss.tap();
    await hidden(inspector);
    await action(chart, 'List').tap();
    const search = chart.getByRole('searchbox', { name: 'Search Star Chart' });
    await search.fill('E Prime');
    await assertViewportFocus(page, search, { width: 390, height: 420 });
    const row = action(chart, 'Inspect E Prime on Earth');
    await row.tap();
    await visible(inspector);
    assert(await fieldInView(dismiss), 'List inspector Close is occluded with a reduced viewport');
    await page.keyboard.press('Escape');
    await hidden(inspector);
    await focused(page, row);
    assert(await fieldInView(row), 'List focus return is occluded');
    return { quickJump: 'E Prime', list: 'E Prime', focusRestored: true, touchEmulation: true, reducedViewport: '390×420', physicalKeyboard: 'not exercised' };
}

async function assertViewportFocus(page, control, viewport) {
    await focused(page, control);
    await page.setViewportSize(viewport);
    await focused(page, control);
    await control.scrollIntoViewIfNeeded();
    assert(await fieldInView(control), 'Focused field is occluded in reduced viewport');
}

async function farming({ page, visit, importPack, seed, assetRequests }) {
    await importPack({ ...seed, goals: [{ ...seed.goals[0], catalogId: OROKIN_CELL, id: 'audit-orokin-cell', qty: 1 }] });
    const surface = await visit('farming', 'requirements');
    await action(surface, 'Targeted Farming').click();
    const toggle = action(surface, 'Show farming sources for Orokin Cell');
    await visible(toggle);
    const scope = surface.locator(`[id=${JSON.stringify(await toggle.getAttribute('aria-controls'))}]`);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await surface.getByRole('region', { name: 'Acquisition methods' }).count(), 0);
    await page.clock.fastForward(1_000);
    assert.equal(assetRequests.filter((path) => path.includes('/acquisition-fp/buckets/')).length, 0);
    assert.equal(await surface.getByRole('complementary', { name: 'Planner summary' }).count(), 1);
    await toggle.click();
    await visible(scope.getByRole('region', { name: 'Acquisition methods' }));
    await action(surface, 'Hide farming sources for Orokin Cell').click();
    await hidden(scope);
    const customize = action(surface, /^Customize Sources/);
    await customize.press('Enter');
    const filters = surface.getByRole('group', { name: 'Source Filters', exact: true });
    await visible(filters);
    assert.equal(await customize.getAttribute('aria-expanded'), 'true');
    await action(filters, 'Individual').press('Enter');
    await page.keyboard.press('Escape');
    await hidden(filters);
    await focused(page, customize);
    await page.setViewportSize({ width: 390, height: 844 });
    await visible(surface.locator('summary').filter({ hasText: /Planner summary/ }));
    assert.equal(await surface.getByRole('complementary', { name: 'Planner summary' }).count(), 0);
    return { collapsedBucketRequests: 0, opened: 'Orokin Cell', sourceFiltersEscape: true, summaryRails: { desktop: 1, mobile: 1 } };
}

async function relics({ page, visit, importPack, seed }) {
    await importPack(seed);
    const surface = await visit('relic-planner', 'relic_planner');
    await action(surface, 'All Relics').click();
    const cards = surface.locator('article').filter({ has: page.getByRole('button', { name: /^Increase owned / }) });
    assert.equal(await cards.count(), 36);
    await action(surface, 'Show Vaulted').click();
    await action(surface, /^Show more relics/).click();
    await focused(page, cards.nth(36).locator('h3'));
    assert(await cards.count() > 36);
    await action(surface, 'Lith').click();
    assert.equal(await cards.count(), 36);
    const card = cards.first();
    const refinements = card.getByRole('group', { name: /^Refinement for / });
    await action(refinements, 'Radiant').press('Enter');
    assert.equal(await action(refinements, 'Radiant').getAttribute('aria-pressed'), 'true');
    assert.equal(await action(refinements, 'Intact').getAttribute('aria-pressed'), 'false');
    const rewards = action(card, /^Show \d+ other possible rewards$/);
    const id = await rewards.getAttribute('aria-controls');
    await rewards.press('Enter');
    const panel = card.locator(`[id=${JSON.stringify(id)}]`);
    await visible(panel);
    await panel.getByRole('button').first().focus();
    await page.keyboard.press('Escape');
    await hidden(panel);
    await focused(page, rewards);

    await action(surface, 'Void Trace Calc').click();
    const traces = surface.getByLabel('Void traces you have');
    assert.equal(await traces.getAttribute('max'), '1700');
    for (const [input, invalid, shown] of [['0', 'false', '0'], ['-1', 'true', '0'], ['1701', 'true', '1,700']]) {
        await traces.fill(input);
        assert.equal(await traces.getAttribute('aria-invalid'), invalid);
        await visible(surface.getByText(new RegExp(`With ${shown} traces you can refine`)));
    }
    await surface.getByLabel('Planned runs').fill('2');
    await action(surface.getByRole('group', { name: 'Target refinement' }), 'Radiant').click();
    await action(surface.getByRole('group', { name: 'Target part rarity' }), 'Rare').click();
    await visible(surface.getByText('34.39% per run', { exact: true }));
    await visible(surface.getByText('56.95% in 2 runs', { exact: true }));
    return { firstPage: 36, pagingFocus: true, rewardDisclosureEscape: true, traceCapacity: 1700, radshare: { perRunPercent: 34.39, twoRunPercent: 56.95 } };
}

async function imports({ page, visit }) {
    const surface = await visit('imports');
    const sources = surface.getByRole('tablist', { name: 'Import source', exact: true });
    const api = selectTab(sources, 'WarframeStatus API');
    const json = selectTab(sources, 'Profile JSON');
    const backup = selectTab(sources, 'Tenno-Hub Backup');
    const result = status(surface, 'Import result');
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport);
        assert.equal(await sources.count(), 1);
        assert.equal(await sources.getByRole('tab').count(), 4);
        await api.press('ArrowRight');
        await focused(page, json);
        assert.equal(await json.getAttribute('aria-selected'), 'true');
        await json.press('End');
        await focused(page, backup);
        await backup.press('Home');
        await focused(page, api);
    }
    await surface.getByLabel('Warframe Account ID').fill(ACCOUNT);
    await surface.getByLabel('Platform').selectOption('Xbox');
    assert.equal(await result.count(), 0);
    await json.click();
    const paste = surface.getByLabel('Paste Official Profile JSON');
    const confirm = action(surface, 'Confirm & Apply Import');
    async function preview(account = ACCOUNT) {
        await paste.fill(JSON.stringify({ Results: [{ AccountId: { $oid: account }, DisplayName: 'Wave 4 Synthetic Profile', PlayerLevel: 11,
            LoadOutInventory: { Weapons: [{ ItemType: '/Lotus/Weapons/Tenno/Pistol/Pistol', XP: 500_000 }] },
        }] }));
        await action(surface, 'Review & Preview Changes').click();
        await visible(confirm);
        assert.equal(await result.count(), 0);
    }
    await preview();
    await action(surface, 'Cancel').click();
    await hidden(confirm);
    await preview();
    await confirm.click();
    await visible(result.filter({ hasText: /Applied import diff: Profile Viewing Data JSON.*Mastery Rank.*11/ }));
    await preview();
    await confirm.click();
    await visible(result.filter({ hasText: /Import complete:.*No new changes/ }));
    await preview('bbbbbbbbbbbbbbbbbbbbbbbb');
    await confirm.click();
    await visible(surface.getByRole('alert').filter({ hasText: /account identit|different account/i }));
    assert.equal(await result.count(), 0);

    await backup.click();
    const downloadBackup = action(surface, 'Download Backup');
    const before = await readDownload(page, downloadBackup);
    const previous = JSON.parse(before);
    assert.equal(previous.player.masteryRank, 11);
    await surface.getByLabel('Progress Pack JSON').fill(JSON.stringify({ ...previous, inventory: { ...previous.inventory, credits: 123_456 } }));
    await action(surface, 'Merge from Text').click();
    await visible(result.filter({ hasText: /Applied import diff: Progress Pack \(merge\)/ }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await backup.click();
    assert.equal(JSON.parse(await readDownload(page, downloadBackup)).inventory.credits, 123_456);

    const replace = action(surface, 'Replace from Backup File');
    const restore = page.getByRole('alertdialog', { name: 'Replace active profile progress?' });
    async function reviewReplacement() {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), replace.click()]);
        await chooser.setFiles({ name: 'wave4-backup.json', mimeType: 'application/json', buffer: before });
        await focused(page, action(restore, 'Cancel'));
    }
    await reviewReplacement();
    await page.keyboard.press('Escape');
    await hidden(restore);
    await focused(page, replace);
    await reviewReplacement();
    await action(restore, 'Replace progress').press('Enter');
    await visible(surface.getByText(/Backup restored to this browser.s local guest profile/));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await backup.click();
    const restored = JSON.parse(await readDownload(page, downloadBackup));
    const stripEmptyRankMaps = (inv) => {
        const copy = { ...inv };
        for (const k of ['arcaneRankCounts', 'arcaneRanks', 'arcaneUnknownRankCounts', 'modRankCounts', 'modRanks', 'modUnknownRankCounts', 'quantitySources']) {
            if (copy[k] && typeof copy[k] === 'object' && Object.keys(copy[k]).length === 0) delete copy[k];
        }
        return copy;
    };
    for (const key of ['player', 'mastery', 'goals', 'missions']) assert.deepEqual(restored[key], previous[key]);
    assert.deepEqual(stripEmptyRankMaps(restored.inventory), stripEmptyRankMaps(previous.inventory));
    return { sourceTabs: 4, previewCancelAndMismatch: 'no applied receipt', confirmed: 'MR 11', replay: 'no new changes', backupMergeReloadRestoreReload: true };
}

async function support({ page, visit, importPack, seed, assetRequests }) {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'clipboard', {
            get: () => ({ writeText: async () => { throw new DOMException('Permission denied', 'NotAllowedError'); } }),
            configurable: true,
        });
    });
    await importPack({ ...seed, player: { ...seed.player, accountId: ACCOUNT, displayName: 'Redaction test display name' } });
    const settings = await visit('settings');
    await action(settings, 'Troubleshooting').click();
    await action(settings, 'Copy Troubleshooting Info').click();
    const fallback = settings.getByRole('textbox', { name: 'Redacted troubleshooting info' });
    const exportText = await fallback.inputValue();
    assert.deepEqual(Object.keys(JSON.parse(exportText)).sort(), ['build', 'goals', 'inventory', 'platform', 'profile']);
    assert.doesNotMatch(exportText, /aaaaaaaaaaaaaaaaaaaaaaaa|Redaction test display name/);
    const downloaded = await readDownload(page, action(settings, 'Download Troubleshooting Info'));
    assert.deepEqual(JSON.parse(downloaded), JSON.parse(exportText));

    const start = performance.now();
    const assetStart = assetRequests.length;
    await action(settings, 'Open Catalog & Data Diagnostics').click();
    const diagnostics = settings;
    await visible(diagnostics.getByRole('heading', { name: 'Choose a diagnostic section' }));
    const landingMs = Math.round(performance.now() - start);
    const eagerAuditFiles = assetRequests.slice(assetStart).filter((path) => /\/(?:acquisitionFromDropData|productionFarmingRecipes|sharedRequirementCatalog|loadFullCatalog)-/.test(path));
    assert.deepEqual(eagerAuditFiles, []);
    await action(diagnostics, 'Snapshots & Sanity').click();
    const query = diagnostics.getByRole('searchbox', { name: 'Source ID' });
    await query.fill('data:node/nonexistent');
    await action(diagnostics, 'Look up source').click();
    await visible(diagnostics.getByRole('alert').filter({ hasText: /Unknown source ID.*Copy the exact ID/ }));
    assert.equal(await status(diagnostics, 'Source lookup result').count(), 0);
    return { deniedClipboard: 'selectable redacted text + same JSON download', diagnostics: { landingMs, eagerAuditFiles, unknownSourceRejected: true } };
}

async function buildPlanner({ page, context, base }) {
    let clipboardGranted = true;
    try {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    } catch {
        clipboardGranted = false;
        await context.addInitScript(() => {
            let buffered = '';
            Object.defineProperty(Navigator.prototype, 'clipboard', {
                get: () => ({
                    writeText: async (text) => { buffered = String(text); },
                    readText: async () => buffered,
                }),
                configurable: true,
            });
        });
    }
    void clipboardGranted;
    const payload = {
        v: 2, w: BRATON_PRIME, a: 0, wr: 21, mr: 18, c: true, e: true,
        sp: ['madurai', 'vazarin'], stp: '', exp: 'naramon',
        ms: [[SERRATION, 4], [CRYO_ROUNDS, 2]], st: null, ex: null,
        ar: [PRIMARY_MERCILESS, 2], arcaneStats: false, obj: 'windowDps',
        target: {
            enabled: true, faction: 'Corpus', headshotRatePercent: 32, useCustomStats: true,
            baseStats: { health: 2500, shields: 600, overguard: 80, armor: 40 }, scalingFaction: 'corpus',
            scaleByLevel: true, baseLevel: 12, currentLevel: 75, toxinBypassesShields: false,
            enemyShieldGateHitMode: 'weakspot', isSteelPath: true, statusImmunities: ['tau'],
        },
        cond: { conditionalMode: 'custom', externalConditionalStacks: 3, externalStatusTypes: ['impact'] },
    };
    const codeV2 = `u2.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
    const entry = new URL(base);
    entry.search = '?session=private-query';
    entry.hash = `#/build-planner?b=${codeV2}`;
    await page.goto(entry.href, { waitUntil: 'domcontentloaded' });
    const surface = page.locator('[data-active-route="build_planner"]');
    await visible(surface.getByText('Viewing shared build (Braton Prime)'));

    const nestedInteractive = await surface.locator('button :is(button,[role="button"],input,a)').count();
    assert.equal(nestedInteractive, 0);
    assert.equal(await action(surface, 'Include Arcane stats').getAttribute('aria-pressed'), 'false');
    assert.equal(await action(surface, 'Change Exilus polarity').getAttribute('title'), 'Current polarity: Naramon');

    await action(surface, /^Options/).click();
    assert.equal(await surface.getByLabel('Weapon Rank').inputValue(), '21');
    assert.equal(await surface.getByLabel('Mastery Rank').inputValue(), '18');
    assert.equal(await surface.getByLabel('Base Shields').inputValue(), '600');
    assert.equal(await surface.getByLabel('Current level').inputValue(), '75');
    assert.equal(await surface.getByLabel('Maintained stacks per effect').inputValue(), '3');
    await action(surface, /^Options/).click();

    const shareToggle = action(surface, /^Share \/ Export/);
    await shareToggle.click();
    await visible(surface.getByText(/exclude personal inventory/i).last());
    await action(surface, 'Copy Share Link').click();
    await visible(surface.getByRole('status').filter({ hasText: /Link copied/i }));
    const copiedText = await page.evaluate(() => navigator.clipboard.readText());
    const copiedUrl = new URL(copiedText);
    assert.equal(copiedUrl.search, '');
    assert.match(copiedUrl.hash, /b=[zu]2\./);
    await shareToggle.focus();
    await page.keyboard.press('Escape');

    const reorder = surface.getByRole('group', { name: 'Reorder mods' });
    await reorder.getByLabel('Move mod from slot').selectOption('0');
    await reorder.getByLabel('Move mod to slot').selectOption('1');
    await action(reorder, 'Move / Swap Mod').press('Enter');
    await visible(reorder.getByRole('status').filter({ hasText: 'Moved Serration to Slot 2.' }));
    assert.match(await action(surface, 'Change rank for Slot 2: Serration').textContent() ?? '', /4\/10/);
    assert.match(await action(surface, 'Change rank for Slot 1: Cryo Rounds').textContent() ?? '', /2\/5/);
    assert.equal(await action(surface, 'Change Slot 1 polarity').getAttribute('title'), 'Current polarity: Madurai');

    await action(surface, 'Change rank for Slot 2: Serration').press('Enter');
    const rankSlider = surface.getByRole('slider', { name: 'Slot 2: Serration rank' });
    await focused(page, rankSlider);
    for (const nextRank of ['5', '6', '7']) await rankSlider.fill(nextRank);
    await page.keyboard.press('Escape');
    await focused(page, action(surface, 'Change rank for Slot 2: Serration'));
    assert.match(await action(surface, 'Change rank for Slot 2: Serration').textContent() ?? '', /7\/10/);

    await action(surface, 'Remove Arcane: Primary Merciless').press('Enter');
    await focused(page, action(surface, 'Add Arcane'));
    await action(surface, 'Add Arcane').press('Enter');
    await focused(page, surface.getByRole('searchbox', { name: 'Search arcanes' }));
    await page.keyboard.press('Escape');
    await focused(page, action(surface, 'Add Arcane'));

    await action(surface, 'Add mod to Slot 3').press('Enter');
    const slotSearch = surface.getByRole('searchbox', { name: 'Search mods for Slot 3' });
    await focused(page, slotSearch);
    await slotSearch.fill('Vital Sense');
    const excludeVital = action(surface, 'Exclude Vital Sense from optimizer');
    await excludeVital.press('Enter');
    assert.equal(await excludeVital.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    await focused(page, action(surface, 'Add mod to Slot 3'));

    await shareToggle.click();
    await action(surface, 'Import Code').click();
    const importField = surface.getByLabel('Paste share link or code');
    await focused(page, importField);
    assert.equal(await importField.locator('xpath=ancestor::*[@role="menu"]').count(), 0);
    const codeV1 = `u1.${Buffer.from(JSON.stringify({ v: 1, w: BRATON_PRIME, a: 0, c: false, e: false, ms: [[SERRATION, 2]] })).toString('base64url')}`;
    await importField.fill(codeV1);
    await action(surface, 'Load Build').click();
    await visible(surface.getByText(/Legacy V1 link: weapon rank/i));
    return { v2RoundTrip: true, strippedSearchQuery: true, nestedInteractive: 0, keyboardSwap: 'Slot 1 -> Slot 2', sliderCoalescedRank: '7/10', arcaneKeyboard: true, v1Disclosed: true };
}

const cases = [
    { id: 'QA-002/DEV-002/PERF-008 build planner keyboard, V2/V1 share, and coalesced sim', run: buildPlanner },
    { id: 'QA-003/DEV-018/WF-007 keyboard mini-games and undo', run: miniGames },
    { id: 'UX-008 Quick Jump and List with compact touch viewport', run: chartAlternatives, mobile: true },
    { id: 'PERF-006/QA-008 collapsed acquisition and source filter focus', run: farming, advanceClock: true },
    { id: 'DEV-017/QA-008 relic pagination, refinement and trace odds', run: relics },
    { id: 'DEV-003/QA-004/QA-010 local preview, apply, and exact restore', run: imports },
    { id: 'DEV-014/PERF-009 support download and deferred diagnostics', run: support },
];

export async function verifyWave4(browser, { base, fixture, instant, veteran }, select) {
    const origin = new URL(base).origin;
    const seed = JSON.parse(veteran);
    const selected = select ? cases.filter(({ id }) => id.includes(select)) : cases;
    if (!selected.length) throw new Error(`No Wave 4 interactions match ${select}`);
    const results = [];
    for (const { id, run, mobile, advanceClock } of selected) {
        const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 };
        const context = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC' });
        try {
            const assetRequests = [];
            await context.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.origin === origin) {
                    assetRequests.push(url.pathname);
                    return route.continue();
                }
                const headers = { 'Access-Control-Allow-Origin': '*' };
                if (url.origin === 'https://api.warframestat.us' && url.pathname === '/pc') {
                    return route.fulfill({ json: { ...fixture, timestamp: instant }, headers });
                }
                return route.fulfill({ status: 503, body: '', headers });
            });
            const page = await context.newPage();
            const issues = [];
            page.on('pageerror', error => issues.push(error.message));
            page.on('console', message => {
                if (message.type() === 'error' && /content security policy/i.test(message.text())) issues.push(message.text());
            });
            page.setDefaultTimeout(8_000);
            if (advanceClock) await page.clock.install({ time: new Date(instant) });
            else await page.clock.setFixedTime(new Date(instant));
            const openHash = (hash) => {
                const current = page.url();
                const target = current.startsWith(origin) ? new URL(current) : new URL(base);
                target.hash = hash;
                return page.goto(target.href, { waitUntil: 'domcontentloaded' });
            };
            const visit = async (slug, key = slug.split('?')[0]) => {
                await openHash(`#/${slug}`);
                const surface = page.locator(`[data-active-route=${JSON.stringify(key)}]`);
                await visible(surface.getByRole('heading').first());
                return surface;
            };
            const importPack = async (pack) => {
                const surface = await visit('imports');
                await selectTab(surface, 'Tenno-Hub Backup').click();
                await surface.getByLabel('Progress Pack JSON').fill(JSON.stringify(pack));
                await action(surface, 'Merge from Text').click();
                await visible(surface.getByText(/Progress Pack merged successfully\./));
            };
            const facts = await run({ page, context, base, visit, openHash, importPack, seed, assetRequests });
            assert.deepEqual(issues, []);
            results.push({ id, ok: true, viewport, theme: 'dark', ...facts });
        } catch (error) {
            results.push({ id, ok: false, viewport, theme: 'dark', error: error.message });
        } finally {
            await context.close();
        }
    }
    return results;
}
