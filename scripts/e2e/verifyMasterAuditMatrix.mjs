import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { verifyWave2 } from './masterAuditWave2.mjs';
import { verifyWave3 } from './masterAuditWave3.mjs';
import { verifyWave4 } from './masterAuditWave4.mjs';

const routes = Object.entries({ dashboard: 'dashboard', world_state: 'world-state', goals: 'goals', mastery: 'mastery', prereqs: 'prereqs', syndicates: 'syndicates', intrinsics: 'intrinsics', challenges: 'challenges', account_profile: 'account-profile', handbook: 'handbook', codex: 'codex', inventory: 'inventory', mods: 'mods', arcanes: 'arcanes', starchart: 'star-chart', requirements: 'farming', relic_planner: 'relic-planner', build_planner: 'build-planner', portau_solver: 'portau-solver', komi_solver: 'komi-solver', imports: 'imports', settings: 'settings', diagnostics: 'diagnostics' });
const braton = '/Lotus/Weapons/Tenno/Rifle/BratonPrime';
const dossier = `#search-detail?kind=item&id=${encodeURIComponent(braton)}`;
const cases = [...routes.map(([key, slug]) => [key, `#/${slug}`]), ['dossier', dossier]];
const instant = '2026-12-24T12:00:00.000Z';
const dims = [[360, 800], [390, 844], [768, 1024], [1280, 720], [1920, 1080], [2560, 1440]];
const sha256 = value => createHash('sha256').update(value).digest('hex');
const mod = '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod';
const itemId = `items:${braton}`;
const veteran = JSON.stringify({
    meta: { schemaVersion: 2, createdAtIso: instant, updatedAtIso: instant },
    player: { platform: 'PC', displayName: 'Synthetic Audit Tenno', masteryRank: 32 },
    inventory: { credits: 1000000, platinum: 25, counts: { [itemId]: 1, [`mods:${mod}`]: 6 }, modRanks: { [mod]: 5 }, modRankCounts: { [mod]: { '0': 3, '5': 1 } }, modUnknownRankCounts: { [mod]: 2 } },
    goals: [{ id: 'audit-target', type: 'item', catalogId: itemId, qty: 2, isActive: true, priority: 1, createdAtIso: instant, updatedAtIso: instant }],
    prereqs: { completed: { quest_awakening: true, quest_vors_prize: true } },
    intrinsics: { railjack: { Tactical: 5 }, duviri: { Combat: 5 } },
    modBuilder: { savedBuilds: [{ id: 'audit-braton', name: 'Synthetic Braton', weaponUniqueName: braton, weaponName: 'Braton Prime', slotModUniqueNames: [mod], slotRanks: [5], slotPolarities: ['madurai'], weaponRank: 30, hasCatalyst: true, hasExilus: false, createdAt: instant }], ownedModNames: [] },
});
const options = new Map(process.argv.slice(2).map(arg => arg.replace(/^--/, '').split(/=(.*)/s)));
const engine = options.get('engine') ?? 'chromium';
const browserType = { chromium, firefox, webkit }[engine];
if (!browserType) throw new Error(`Unknown browser engine ${engine}`);
const kinds = options.get('probe') === '320' ? [[320, 800]] : dims;
const selected = options.has('routes') ? new Set(options.get('routes').split(',')) : null;
const selectedCases = options.has('interactions-only') ? [] : selected ? cases.filter(([key]) => selected.has(key)) : cases;
if (!selectedCases.length && !['wave2', 'wave3', 'wave4'].some(wave => options.has(wave))) throw new Error('No matching route or interaction cases.');
const dist = resolve(options.get('dist') || 'dist');
const index = await readFile(resolve(dist, 'index.html'));
const fixture = JSON.parse(await readFile(resolve('src/lib/__tests__/fixtures/world-state-2026-11-11.json'), 'utf8'));
const worldState = { ...fixture, timestamp: instant, apiTimestamp: instant };

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.gz': 'application/gzip', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
    try {
        const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        if (!pathname.startsWith('/Tenno-Hub/')) { res.writeHead(404).end(); return; }
        const file = resolve(dist, pathname.slice('/Tenno-Hub/'.length) || 'index.html');
        if (!file.startsWith(dist + sep)) { res.writeHead(404).end(); return; }
        const metadata = await stat(file);
        if (!metadata.isFile()) { res.writeHead(404).end(); return; }
        res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Content-Length': metadata.size });
        if (req.method === 'HEAD') { res.end(); return; }
        const stream = createReadStream(file);
        res.on('close', () => stream.destroy());
        stream.on('error', () => res.destroy());
        stream.pipe(res);
    } catch { res.writeHead(404).end(); }
});
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const origin = `http://127.0.0.1:${server.address().port}`;
const buildId = index.toString('utf8').match(/<meta name="wfpt-build-id" content="([^"]+)"/)?.[1];
const base = buildId ? `${origin}/Tenno-Hub/?version=${encodeURIComponent(buildId)}` : `${origin}/Tenno-Hub/`;
const receipt = {
    sourceHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    indexHtmlSha256: sha256(index),
    lockfileSha256: sha256(await readFile('package-lock.json')),
    node: process.version,
    engine, fixtureClock: instant,
    veteranSha256: sha256(veteran), worldStateSha256: sha256(JSON.stringify(worldState)),
    sessions: [], cells: [],
};
let browser;
try {
    browser = await browserType.launch({ headless: true, ...(options.has('executable') ? { executablePath: options.get('executable') } : {}) });
    receipt.browser = browser.version();
    if (selectedCases.length > 0) {
        await Promise.all(['beginner', 'veteran'].flatMap(profile => ['dark', 'light'].map(theme => verify(browser, profile, theme))));
    }
    const args = { base, fixture, instant, veteran };
    if (options.has('wave2')) receipt.interactions = await verifyWave2(browser, args);
    if (options.has('wave3')) receipt.interactions = [...(receipt.interactions ?? []), ...(await verifyWave3(browser, args))];
    if (options.has('wave4')) receipt.interactions = [...(receipt.interactions ?? []), ...(await verifyWave4(browser, args, options.get('case')))];
} finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    receipt.cells.sort((a, b) => `${a.profile}:${a.theme}:${a.width}:${a.route}`.localeCompare(`${b.profile}:${b.theme}:${b.width}:${b.route}`));
    const expected = kinds.length * selectedCases.length * 4;
    const passed = receipt.cells.filter(cell => cell.ok).length;
    const output = options.get('out') || 'master-audit-browser.json';
    await writeFile(output, JSON.stringify({ ...receipt, expected, passed }, null, 2) + '\n');
    console.log(`Browser matrix: ${passed}/${expected} passed; ${receipt.cells.length} exercised. Receipt: ${output}`);
    for (const cell of receipt.cells.filter(entry => !entry.ok).slice(0, 16)) console.error(`${cell.profile}/${cell.theme} ${cell.width}x${cell.height} ${cell.route}: ${cell.error ?? JSON.stringify(cell)} `);
    const failures = receipt.interactions?.filter(({ ok }) => !ok) ?? [];
    if (receipt.interactions) console.log(`Wave interactions: ${receipt.interactions.length - failures.length}/${receipt.interactions.length} passed.`);
    for (const { id, error } of failures) console.error(`${id}: ${error}`);
    if (passed !== expected || failures.length) process.exitCode = 1;
}

async function verify(browser, profile, theme) {
    const viewport = { width: kinds[0][0], height: kinds[0][1] };
    const context = await browser.newContext({ viewport, colorScheme: theme });
    try {
        await context.addInitScript(({ themeStartup }) => {
            try {
                if (location.protocol !== 'about:' && !localStorage.getItem('wft_theme_v1')) {
                    localStorage.setItem('wft_theme_v1', themeStartup);
                }
            } catch { /* ignore opaque origins such as about:blank */ }
        }, { themeStartup: theme });
        await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin === origin) return route.continue();
            if (url.origin === 'https://api.warframestat.us' && url.pathname === '/pc') {
                return route.fulfill({ json: worldState, headers: { 'Access-Control-Allow-Origin': '*' } });
            }
            return route.fulfill({ status: 503, body: '', headers: { 'Access-Control-Allow-Origin': '*' } });
        });
        const page = await context.newPage();
        await page.clock.setFixedTime(new Date(instant));
        page.setDefaultTimeout(14_000);
        let issues = [];
        page.on('pageerror', error => issues.push(`page: ${error.message}`));
        page.on('console', message => {
            if (message.type() !== 'error') return;
            const loc = message.location().url;
            if (!loc || loc.startsWith(origin) || /content security policy/i.test(message.text())) issues.push(`console: ${message.text()}`);
        });
        page.on('response', response => {
            if (response.url().startsWith(origin) && response.status() >= 400) issues.push(`HTTP ${response.status()}: ${new URL(response.url()).pathname}`);
        });
        if (profile === 'veteran') {
            await page.goto(`${base}#/imports`, { waitUntil: 'domcontentloaded' });
            await page.getByRole('tab', { name: /Tenno-Hub Backup/ }).filter({ visible: true }).first().click();
            await page.getByPlaceholder(/Paste a Progress Pack here/).fill(veteran);
            await page.getByRole('button', { name: 'Merge from Text' }).click();
            await page.getByText(/Progress Pack merged successfully\./).waitFor();
            receipt.sessions.push({ profile, theme, import: 'applied via UI', bootIssues: issues });
        } else {
            receipt.sessions.push({ profile, theme, import: 'none' });
        }
        for (const [width, height] of kinds) {
            await page.setViewportSize({ width, height });
            for (const [route, hash] of selectedCases) {
                issues = [];
                const started = performance.now();
                const contextInfo = { profile, theme, width, height, route };
                try {
                    if (route === 'dossier') await page.goto('about:blank');
                    await page.goto(base + hash, { waitUntil: 'domcontentloaded' });
                    const ready = route === 'dossier' ? page.getByRole('heading', { name: 'Braton Prime', exact: true }) : page.locator(`[data-active-route="${route}"]`);
                    await ready.first().waitFor();
                    await page.getByText('Loading workspace...', { exact: true }).waitFor({ state: 'hidden' });
                    const surface = route === 'dossier' ? page.getByRole('dialog').first() : ready.first();
                    await surface.getByRole('heading').first().waitFor();
                    const metrics = await surface.evaluate(element => {
                        const root = document.documentElement;
                        const ids = Array.from(document.querySelectorAll('[id]'), node => node.id);
                        const controls = Array.from(element.querySelectorAll('a[href], button, input, select, textarea, [role="button"]')).filter(node => node.getClientRects().length);
                        return { bodyOverflow: root.scrollWidth - root.clientWidth, surfaceOverflow: element.scrollWidth - element.clientWidth, duplicateIds: ids.length - new Set(ids).size, controls: controls.length, theme: root.classList.contains('theme-light') ? 'light' : 'dark' };
                    });
                    const tabletBound = !(options.has('wave1') || options.has('wave4')) || width !== 768 || !['inventory', 'mods', 'arcanes'].includes(route) || metrics.controls < 500;
                    const elapsedMs = Math.round(performance.now() - started);
                    receipt.cells.push({ ...contextInfo, ...metrics, expectedTheme: theme, tabletBound, elapsedMs, issues, ok: metrics.theme === theme && metrics.bodyOverflow <= 1 && metrics.surfaceOverflow <= 1 && metrics.duplicateIds === 0 && tabletBound && issues.length === 0 });
                } catch (error) {
                    receipt.cells.push({ ...contextInfo, ok: false, error: error.message, issues });
                }
            }
        }
        if (options.has('screenshot') && profile === 'veteran' && theme === 'light') await page.screenshot({ path: options.get('screenshot') });
    } catch (error) {
        receipt.sessions.push({ profile, theme, error: error.message });
        console.error(`${profile}/${theme} could not be set up: ${error.message}`);
    } finally { await context.close(); }
}
