#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { chromium, firefox, webkit } from "playwright";
import { PERSIST_KEY, PERSIST_VERSION } from "../../src/store/persistence.ts";
import { readAcquisitionDistInputs } from "../lib/acquisitionVisualReceipts.ts";
import {
    ACQUISITION_DIST_MANIFEST_PATH, ACQUISITION_MANIFEST_SHA_META, ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE,
    DOSSIER_PROJECTION_DIST_MANIFEST_PATH, DOSSIER_PROJECTION_MANIFEST_SHA_META,
    isAcquisitionFingerprintPath,
} from "../build/acquisitionPublicAssets.ts";
import {
    acquisitionBucketKey, bucketRequestKey, dossierHash, FIXTURE_EPOCH, getHowToGetPanel,
    HOW_TO_GET_TAB, openE2eContext, startDistServer, SYNTHETIC_OFFICIAL_STATE, SYNTHETIC_WORLD_STATE, waitForDossier,
} from "./verifyAcquisitionVerificationMatrix.mjs";

// node scripts/e2e/verifyDossierWorkbench.mjs
// Optional: DOSSIER_E2E_DIST_DIR (or DIST_DIR), DOSSIER_E2E_OUT, DOSSIER_E2E_SHOTS,
// comma-separated DOSSIER_E2E_ENGINES, DOSSIER_E2E_VIEWPORTS, DOSSIER_E2E_THEMES, DOSSIER_E2E_CASES.
// The default run covers this named matrix, not the exhaustive acquisition manifest.
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const VIEWPORTS = [
    { id: "320x667", width: 320, height: 667, mobile: true },
    { id: "360x800", width: 360, height: 800, mobile: true },
    { id: "390x844", width: 390, height: 844, mobile: true, firstFold: true },
    { id: "430x932", width: 430, height: 932, mobile: true },
    { id: "tablet-768x1024", width: 768, height: 1024, mobile: true },
    { id: "1366x768", width: 1366, height: 768, mobile: false, firstFold: true },
    { id: "landscape-844x390", width: 844, height: 390, mobile: true },
    { id: "200pct-viewport-683x384", width: 683, height: 384, mobile: false, stress: "half-size CSS viewport; not actual browser zoom" },
    { id: "200pct-root-font-1366x768", width: 1366, height: 768, mobile: false, text200: true, stress: "200% CSS root font; fixed-pixel sizing and native browser zoom are not emulated" },
];

// Exact IDs from public/data/codex-index.v1.auto.json.gz and the checked-in
// acquisitionEligibility and dossierCrossRefs tests. Primed is intentionally not in Codex.
const STANDARD = { id: "standard", family: "mod", kind: "mod", path: "/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod", title: "Blunderbuss" };
const FLAWED = { id: "flawed", family: "mod", kind: "mod", path: "/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner", title: "Blunderbuss (Flawed)" };
const PRIMED = { id: "primed", family: "mod", kind: "mod", path: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", title: "Primed Blunderbuss", archive: true };
const ENDO_DELIVERY = { id: "endo-delivery", family: "resource/crafting", kind: "item", path: "/Lotus/Upgrades/Mods/FusionBundles/RareFusionBundle", title: "Rarefusionbundle", archive: true };
const ENDO = { kind: "item", path: "currency:endo", title: "Endo" };
const RELIC = { id: "relic", family: "relic", kind: "item", path: "/Lotus/Types/Game/Projections/T4VoidProjectionKullervoPrimeCBronze", title: "Axi A24 Intact" };
const VAULTED_RELIC = { id: "relic-vaulted", family: "relic", kind: "item", path: "/Lotus/Types/Game/Projections/T4VanguardVaultABronze", title: "Vanguard C1 Intact" };
const RESURGENCE_RELIC = { id: "relic-resurgence", family: "relic", kind: "item", path: "/Lotus/Types/Game/Projections/T1VoidProjectionCalibanPrimeDBronze", title: "Lith E2 Intact" };
const ETERNA = { id: "relic-eterna", family: "relic", kind: "item", path: "/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA", title: "Requiem Eterna Relic" };
const RESOURCE = { id: "resource", family: "resource/crafting", kind: "item", path: "/Lotus/Types/Items/MiscItems/OrokinCell", title: "Orokin Cell" };
const CURRENCY = { id: "currency", family: "resource/crafting", kind: "item", path: "/Lotus/Types/Items/MiscItems/SteelEssence", title: "Steel Essence" };
const BLUEPRINT = { id: "blueprint", family: "resource/crafting", kind: "item", path: "/Lotus/Types/Recipes/Components/FormaBlueprint", title: "Forma Blueprint" };
const FORMA = { kind: "item", path: "/Lotus/Types/Items/MiscItems/Forma", title: "Forma" };
const CIPHER = { kind: "item", path: "/Lotus/Types/Restoratives/Cipher", title: "Cipher" };
const WARFRAME = { id: "warframe", family: "warframe", kind: "item", path: "/Lotus/Powersuits/Excalibur/Excalibur", title: "Excalibur" };
const CYTE = { kind: "item", path: "/Lotus/Powersuits/Frumentarius/Frumentarius", title: "Cyte-09" };
const WEAPON = { id: "weapon", family: "weapon", kind: "item", path: "/Lotus/Weapons/Tenno/Rifle/BratonPrime", title: "Braton Prime" };
const MELEE = { id: "melee", family: "weapon", kind: "item", path: "/Lotus/Weapons/Tenno/Melee/Swords/StalkerTwo/StalkerTwoSmallSword", title: "Broken War" };
const MOD_SET = { id: "mod-set", family: "mod", kind: "mod", path: "/Lotus/Upgrades/Mods/Sets/Vigilante/PrimaryVigilanteArmamentsMod", title: "Vigilante Armaments" };
const AUGMENT = { id: "mod-augment", family: "mod", kind: "mod", path: "/Lotus/Powersuits/Excalibur/SwordOfDoomAugmentCard", title: "Chromatic Blade" };
const ARCANE = { id: "arcane", family: "arcane", kind: "arcane", path: "/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup", title: "Arcane Energize" };
const COMPANION = { id: "companion", family: "companion", kind: "item", path: "/Lotus/Types/Game/CatbrowPet/MirrorCatbrowPetPowerSuit", title: "Adarza Kavat" };
const CLAWS = { id: "claws", family: "companion", kind: "item", path: "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon", title: "Adarza Claws" };
const ALTERNOX_BLUEPRINT = { kind: "item", path: "/Lotus/Types/Recipes/Weapons/AlternoxPrimeBlueprint", title: "Alternox Prime Blueprint" };
const ALTERNOX_PRIME = { kind: "item", path: "/Lotus/Weapons/Tenno/LongGuns/PrimeAlternox/PrimeAlternoxWeapon", title: "Alternox Prime" };

const canonicalId = ({ kind, path: id }) => `${kind === "mod" ? "mods" : "items"}:${id}`;
const hashFor = ({ kind, path: id }) => dossierHash(kind, id);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const routeRows = (panel) => panel.locator("details > summary").filter({ visible: true });
const closeControl = (dialog) => dialog.getByRole("button", { name: "Close catalog inspector", exact: true });
const backControl = (dialog) => dialog.getByRole("button", { name: "Go back to previous item", exact: true });
const visible = (locator) => locator.waitFor({ state: "visible" });
const text = (scope, value) => visible(scope.getByText(value, { exact: true }).filter({ visible: true }));
const region = (scope, name) => scope.getByRole("region", { name, exact: true });

function selectValues(envName, options) {
    if (process.env[envName] === undefined) return options;
    const requested = new Set(process.env[envName].split(",").map(value => value.trim()).filter(Boolean));
    assert(requested.size > 0 && [...requested].every(value => options.includes(value)), `${envName} must select from ${options.join(", ")}`);
    return options.filter(value => requested.has(value));
}

function assertRef(url, expected) {
    const hash = new URL(url, "https://local.invalid/").hash;
    const separator = hash.indexOf("?");
    assert.equal(hash.slice(0, separator), "#search-detail", `Not an exact dossier link: ${url}`);
    const params = new URLSearchParams(hash.slice(separator + 1));
    assert.equal(params.get("kind"), expected.kind, `Wrong dossier kind for ${expected.title}`);
    assert.equal(params.get("id"), expected.path, `Wrong dossier ID for ${expected.title}`);
}

async function exactLink(scope, expected) {
    const link = scope.getByRole("link", { name: expected.title, exact: true });
    await visible(link);
    assertRef(await link.getAttribute("href"), expected);
    return link;
}

async function exactDossier(page, expected) {
    const dialog = await waitForDossier(page, expected.title);
    assertRef(page.url(), expected);
    assert.equal(await page.getByRole("dialog").count(), 1, "Cross-link opened stacked dialogs");
    return dialog;
}

async function openPage(env, hash) {
    await env.page.goto(`${env.dist.base}${hash}`, { waitUntil: "domcontentloaded" });
    if (env.vp.text200 && await env.page.locator("html").evaluate(el => parseFloat(getComputedStyle(el).fontSize) < 32)) {
        // Only a CSS stress condition. No app state, acquisition, identity, or visibility changes.
        await env.page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    }
}

async function goToDossier(env, expected) {
    await openPage(env, hashFor(expected));
    return exactDossier(env.page, expected);
}

async function activate(locator, vp) {
    if (vp.mobile) await locator.tap();
    else await locator.click();
}

async function useTab(dialog, name, vp) {
    const tab = dialog.getByRole("tab", { name });
    await activate(tab, vp);
    assert.equal(await tab.getAttribute("aria-selected"), "true", "The requested dossier tab did not activate");
    const panel = dialog.getByRole("tabpanel");
    await visible(panel);
    return panel;
}

async function scrollTopOf(panel) {
    return panel.evaluate(node => {
        for (let el = node; el instanceof HTMLElement; el = el.parentElement) {
            if (/^(auto|scroll)$/.test(getComputedStyle(el).overflowY)) return el.scrollTop;
        }
        return document.scrollingElement.scrollTop;
    });
}

async function afterPaint(page) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function touchTarget(control, name) {
    await visible(control);
    const box = await control.boundingBox();
    assert(box && box.width >= 43.5 && box.height >= 43.5, `${name} must have a 44×44 CSS px hit target; got ${JSON.stringify(box)}`);
    return { target: name, width: box.width, height: box.height };
}

async function layout(env, dialog) {
    await afterPaint(env.page);
    const metrics = await dialog.evaluate(el => {
        const html = document.documentElement;
        const { innerWidth, innerHeight, visualViewport } = window;
        const panel = [...el.querySelectorAll('[role="tabpanel"]')].find(node => node.getClientRects().length > 0);
        const surfaces = new Set([el, ...el.querySelectorAll("header, section, article, table")]);
        // Include the panel's scrollport wrappers, even if overflow:hidden clips the document check.
        for (let node = panel; node && node !== el; node = node.parentElement) surfaces.add(node);
        const horizontalOverflow = [...surfaces].filter(node => {
            if (!node.getClientRects().length || !node.clientWidth || node.scrollWidth <= node.clientWidth + 1) return false;
            const style = getComputedStyle(node);
            // Purposeful local data-table scrollers are allowed; the dossier body itself is not.
            return !(node !== el && !node.contains(panel) && /^(auto|scroll)$/.test(style.overflowX) && node.querySelector("table"));
        }).map(node => ({ label: node.getAttribute("aria-label") || node.id || node.tagName, client: node.clientWidth, content: node.scrollWidth }));
        const rect = el.getBoundingClientRect();
        return {
            viewportWidth: innerWidth, viewportHeight: innerHeight, viewportScale: visualViewport?.scale ?? 1,
            rootWidth: html.clientWidth, rootContentWidth: html.scrollWidth,
            dialogLeft: rect.left, dialogRight: rect.right, horizontalOverflow,
            rootFontPx: parseFloat(getComputedStyle(html).fontSize), colorScheme: getComputedStyle(html).colorScheme,
            declaredTheme: html.classList.contains("theme-light") ? "light" : html.classList.contains("theme-dark") ? "dark" : null,
            buildId: document.querySelector('meta[name="wfpt-build-id"]')?.content,
        };
    });
    assert.equal(metrics.buildId, env.dist.buildSha, "Rendered page is not the served candidate build");
    assert.equal(metrics.declaredTheme, env.theme, "Rendered theme differs from the requested preference");
    assert.equal(metrics.colorScheme, env.theme, "Browser native controls use the wrong color scheme");
    assert.equal(metrics.viewportWidth, env.vp.width, "Layout viewport silently widened or shrank");
    assert.equal(metrics.viewportHeight, env.vp.height, "Unexpected layout viewport height");
    assert(Math.abs(metrics.viewportScale - 1) < 0.01, "Mobile viewport zoomed out to conceal overflow");
    assert(metrics.rootContentWidth <= metrics.rootWidth + 1, `Document horizontal overflow: ${metrics.rootContentWidth} > ${metrics.rootWidth}`);
    assert(metrics.dialogLeft >= -1 && metrics.dialogRight <= metrics.rootWidth + 1, "Dossier is clipped by the viewport");
    assert.deepEqual(metrics.horizontalOverflow, [], "Horizontal overflow in a dossier surface");
    if (env.vp.text200) assert(metrics.rootFontPx >= 32, "200% root-font stress did not apply");
    return metrics;
}

async function firstFold(control, panel) {
    assert(await scrollTopOf(panel) <= 1, "Dossier was already scrolled before the first-fold check");
    const result = await control.evaluate(el => {
        const rect = el.getBoundingClientRect();
        let top = 0;
        let bottom = visualViewport?.height ?? innerHeight;
        let left = 0;
        let right = visualViewport?.width ?? innerWidth;
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
            const style = getComputedStyle(parent);
            const box = parent.getBoundingClientRect();
            if (style.overflowY !== "visible") {
                top = Math.max(top, box.top + parent.clientTop);
                bottom = Math.min(bottom, box.top + parent.clientTop + parent.clientHeight);
            }
            if (style.overflowX !== "visible") {
                left = Math.max(left, box.left + parent.clientLeft);
                right = Math.min(right, box.left + parent.clientLeft + parent.clientWidth);
            }
        }
        const hit = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
        return { y: rect.top, bottom: rect.bottom, height: rect.height, topClip: top, bottomClip: bottom,
            intact: el.contains(hit) && rect.top >= top - 1 && rect.bottom <= bottom + 1 && rect.left >= left - 1 && rect.right <= right + 1 };
    });
    assert(result.intact, `First actionable acquisition row is not fully visible and unobstructed before scrolling: ${JSON.stringify(result)}`);
    return result;
}

async function exactMetric(scope, value) {
    const metric = scope.getByText(value, { exact: true });
    await visible(metric);
    const style = await metric.evaluate(el => {
        const computed = getComputedStyle(el);
        return [computed.textAlign, computed.fontVariantNumeric];
    });
    assert.equal(style[0], "right", `${value} is not right-aligned`);
    assert.match(style[1], /\btabular-nums\b/, `${value} does not use tabular numerals`);
}

async function standardLead(panel) {
    const lead = routeRows(panel).filter({ hasText: /Lead route/ });
    await text(lead, "Defeat Jackal");
    await exactMetric(lead, "75.88% · per kill");
    await text(lead, "Fossa, Venus · Assassination");
    await text(lead, "Requires Junction: Earth → Venus");
    const jackalRows = routeRows(panel).filter({ has: panel.page().getByText("Defeat Jackal", { exact: true }) });
    assert.equal(await jackalRows.count(), 1, "Exactly one Jackal route must be visible");
    await text(panel, "38 routes");
    return lead;
}

async function flawedPurchase(dialog) {
    const panel = await getHowToGetPanel(dialog);
    const purchase = region(panel, "Purchase route");
    await text(purchase, "Visit Iron Wake on Earth");
    await text(purchase, "Mod Storage Box near Cressa Tal");
    await exactMetric(purchase, "10,000 Cr");
    await text(purchase, "Requires Chains of Harrow");
    assert.doesNotMatch(await panel.textContent(), /Guaranteed reward|Defeat Jackal|75\.88%|Cressa Tel/i);
    assert.equal(await panel.getByRole("button", { name: /^Find routes$/, includeHidden: true }).count(), 0, "A single purchase has a filter toolbar");
    assert.equal(await panel.getByRole("combobox", { includeHidden: true }).count(), 0, "A single purchase has method/sort controls");
    assert.equal(await dialog.locator('a[href*="warframe.market"]').count(), 0, "Flawed mod exposed a trading link");
    return { panel, purchase };
}

async function assertArchive(dialog) {
    const banner = dialog.getByTestId("non-playable-record-banner");
    await text(banner, /Release Status Unverified/);
    await text(banner, /held out of playable catalog until confirmed/);
    assert.equal(await dialog.getByRole("tab", { name: HOW_TO_GET_TAB, includeHidden: true }).count(), 0, "Archive has a playable acquisition tab");
    assert.equal(await dialog.getByRole("heading", { name: /^(?:Collection|Upgrade Cost Calculator)$/, includeHidden: true }).count(), 0, "Archive has collection or rank editor UI");
    assert.equal(await dialog.getByText("Owned rank inventory", { exact: true }).count(), 0, "Archive has a rank editor");
    for (const role of ["button", "link", "combobox", "spinbutton"]) {
        assert.equal(await dialog.getByRole(role, {
            name: /(?:\bowned\b|\brank\b|^R\d+$|pin goal|mastered|build planner|farming planner|warframe\.market)/i, includeHidden: true,
        }).count(), 0, `Archive leaked an ownership, rank, planner, or market ${role}`);
    }
    assert.equal(await dialog.locator('a[href*="warframe.market"], a[href*="#/build-planner"], a[href*="#/farming"]').count(), 0, "Archive leaked an actionable link");
    assert.doesNotMatch(await dialog.textContent(), /Iron Wake|Defeat Jackal|75\.88%|10,000 Cr/i, "Archive rendered a playable sibling's route");
    return banner;
}

async function verifyStandard(env, dialog, snap, result) {
    const panel = await getHowToGetPanel(dialog);
    const lead = await standardLead(panel);
    const find = panel.getByRole("button", { name: "Find routes", exact: true });
    await visible(find);
    assert.equal(await find.getAttribute("aria-expanded"), "false");
    assert.equal(await panel.getByRole("searchbox", { name: "Search routes", exact: true }).count(), 0, "Search controls are not collapsed on open");
    await snap("how-to-get-initial");
    if (env.vp.firstFold) result.firstActionable = {
        title: await firstFold(dialog.getByRole("heading", { name: STANDARD.title, level: 1, exact: true }), panel),
        row: await firstFold(lead, panel),
    };
    if (env.vp.mobile) {
        result.touch.push(await touchTarget(lead, "Lead route"), await touchTarget(find, "Find routes"));
    }
    await activate(find, env.vp);
    const search = panel.getByRole("searchbox", { name: "Search routes", exact: true });
    await visible(search);
    await standardLead(panel); // Opening filters alone cannot hide the lead or change the count.
    for (const name of ["Method", "Sort"]) {
        const control = panel.getByRole("combobox", { name, exact: true });
        assert.equal(await control.count(), 1, `Expected one shared ${name} control`);
        if (env.vp.mobile) result.touch.push(await touchTarget(control, name));
    }
    if (env.vp.mobile) result.touch.push(await touchTarget(search, "Search routes"));
    await search.fill("Arid Butcher");
    const arid = routeRows(panel).filter({ hasText: /Defeat Arid Butcher/ });
    await text(arid, "1.14% · per kill");
    await activate(arid, env.vp);
    await text(arid.locator(".."), "3% enemy mod roll × 37.94% table share = 1.138% per kill");
    await visible(arid.locator("..").getByRole("link", { name: "DE drop table", exact: true }));
    const miss = "no such route e2e";
    await search.fill(miss);
    await text(panel.getByRole("status"), "No routes match the active filters");
    assert.equal(await routeRows(panel).count(), 0, "Nonmatching search kept a route visible");
    const clear = panel.getByRole("button", { name: "Clear filters", exact: true });
    if (env.vp.mobile) {
        result.touch.push(await touchTarget(clear, "Clear filters"));
    } else {
        await clear.scrollIntoViewIfNeeded();
        const box = await clear.boundingBox();
        assert(box, "Clear filters has no hit area");
        const { mouse } = env.page;
        await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await mouse.down();
        await mouse.move(1, box.y + box.height / 2);
        await mouse.up();
        assert.equal(await search.inputValue(), miss, "Cancelling the press cleared the filters");
    }
    await activate(clear, env.vp);
    await standardLead(panel);
    assert.equal(await search.inputValue(), "");
    await search.fill(miss);
    await clear.press("Enter");
    await standardLead(panel);
    assert.equal(await search.inputValue(), "");
    await visible(search.and(env.page.locator(":focus")));
    await layout(env, dialog);
}

async function verifyFlawed(env, dialog, snap, result) {
    const { panel, purchase } = await flawedPurchase(dialog);
    await snap("how-to-get-purchase");
    if (env.vp.firstFold) result.firstActionable = {
        title: await firstFold(dialog.getByRole("heading", { name: FLAWED.title, level: 1, exact: true }), panel),
        row: await firstFold(purchase, panel),
    };
    if (env.vp.mobile) {
        const actions = dialog.locator("header details > summary").filter({ hasText: /^Item actions$/ });
        result.touch.push(await touchTarget(actions, "Item actions"));
        await actions.tap();
        await visible(dialog.getByRole("button", { name: "Copy link", exact: true }));
        await actions.tap();
    }
    const details = purchase.locator("details > summary").filter({ hasText: /Details & sources/ });
    if (env.vp.mobile) result.touch.push(await touchTarget(details, "Details & sources"));
    await activate(details, env.vp);
    await text(purchase, "Price: 10,000 Credits per purchase");
    await text(purchase, "Untradeable.");
    await text(purchase, "Requirements unverified");
    await visible(purchase.locator('a[href="https://www.warframe.com/en/patch-notes/pc/34-0-0"]'));
    await layout(env, dialog);
}

async function verifyPrimed(env, dialog, snap) {
    const banner = await assertArchive(dialog);
    const standard = await exactLink(banner, STANDARD);
    await exactLink(banner, FLAWED);
    await snap("archive-read-only");
    await activate(standard, env.vp);
    await standardLead(await getHowToGetPanel(await exactDossier(env.page, STANDARD)));
}

async function verifyEndoDelivery(env, dialog, snap) {
    const banner = dialog.getByTestId("non-playable-record-banner");
    const link = await exactLink(banner, ENDO);
    assert.equal(await dialog.getByRole("tab", { name: HOW_TO_GET_TAB, includeHidden: true }).count(), 0);
    assert.equal(await dialog.getByRole("button", { name: /pin goal|increase owned/i, includeHidden: true }).count(), 0);
    await snap("reward-delivery-redirect");
    await activate(link, env.vp);
    const target = await exactDossier(env.page, ENDO);
    assert.equal(await target.getByTestId("non-playable-record-banner").count(), 0, "Endo inherited the delivery record restriction");
    await visible(target.getByRole("tab", { name: "Overview & Stats", exact: true }));
    await activate(backControl(target), env.vp);
    await exactLink((await exactDossier(env.page, ENDO_DELIVERY)).getByTestId("non-playable-record-banner"), ENDO);
}

async function verifyRelic(env, dialog, snap, result) {
    const panel = await useTab(dialog, /^Relic Rewards$/, env.vp);
    const rewards = region(panel, "Relic Rewards");
    await text(rewards, "Active");
    await text(rewards, "Relic stock unrecorded");
    const table = rewards.getByRole("table", { name: /^Drop Table/ });
    await visible(table);
    assert.equal(await table.locator("tbody tr").count(), 6, "Incorrect number of Axi A24 reward slots");
    const rare = table.locator("tbody tr").filter({ hasText: ALTERNOX_BLUEPRINT.title });
    await exactLink(rare, ALTERNOX_BLUEPRINT);
    await exactLink(rare, ALTERNOX_PRIME);
    await text(rare, "Rare");
    await text(rare, "100 Ducats");
    await text(rare, "2.0%");
    const refinement = rewards.getByRole("combobox", { name: "Refinement", exact: true });
    assert.equal(await refinement.inputValue(), "Intact");
    await refinement.selectOption("Radiant");
    await text(rare, "10.0%");
    const share = rewards.getByRole("button", { name: "4-Player Share", exact: true });
    if (env.vp.mobile) result.touch.push(await touchTarget(refinement, "Refinement"), await touchTarget(share, "4-Player Share"));
    await activate(share, env.vp);
    assert.equal(await share.getAttribute("aria-pressed"), "true");
    await text(rare, "34.4%");
    await snap("relic-rewards-radiant-share");
}

async function verifyRelicAvailability(env, dialog, snap, result) {
    const rewards = region(await useTab(dialog, /^Relic Rewards$/, env.vp), "Relic Rewards");
    const vaulted = result.case === VAULTED_RELIC.id;
    await text(rewards, vaulted ? "Vaulted" : "Prime Resurgence");
    const table = rewards.getByRole("table", { name: /^Drop Table/ });
    await visible(table);
    assert.equal(await table.locator("tbody tr").count(), 6);
    if (vaulted) {
        const ash = table.getByRole("row").filter({ hasText: "Ash Prime Systems Blueprint" });
        await text(ash, "65 Ducats");
        await text(ash, "11.0%");
    }
    await snap(vaulted ? "vaulted-relic-rewards" : "relic-rewards-synthetic-varzia-offer");
}

async function verifyEterna(env, dialog, snap) {
    const rewards = region(await useTab(dialog, /^Relic Rewards$/, env.vp), "Relic Rewards");
    await text(rewards, "Active");
    await text(rewards, "Unrefinable");
    assert.equal(await rewards.getByRole("combobox", { name: "Refinement", includeHidden: true }).count(), 0);
    const table = rewards.getByRole("table", { name: /^Drop Table/ });
    await visible(table);
    assert.equal(await table.locator("tbody tr").count(), 8);
    assert.equal(await table.getByRole("cell", { name: "12.5%", exact: true }).count(), 8);
    await activate(rewards.getByRole("button", { name: "4-Player Share", exact: true }), env.vp);
    assert.equal(await table.getByRole("cell", { name: "41.4%", exact: true }).count(), 8);
    await snap("eterna-unrefinable-share");
}

async function verifyResource(env, dialog, snap) {
    const panel = await useTab(dialog, /^Used In(?:\s+[\d,]+)?$/, env.vp);
    const planning = region(panel, "Used In & Planning");
    await text(planning.locator('dl[aria-label="Demand Rollup"]'), "Unrecorded");
    const uses = planning.getByRole("list", { name: "Uses", exact: true });
    await planning.getByRole("searchbox", { name: "Search uses", exact: true }).fill("Braton Prime");
    await planning.getByRole("combobox", { name: "Sink / Category", exact: true }).selectOption({ label: "Foundry" });
    await planning.getByRole("combobox", { name: "Sort", exact: true }).selectOption({ label: "Name A–Z" });
    const row = uses.getByRole("listitem").filter({ hasText: WEAPON.title });
    const link = await exactLink(row, WEAPON);
    await text(row, "×10");
    assert.equal(await uses.getByRole("listitem").count(), 1, "Used In search did not isolate the exact Foundry recipe");
    await snap("used-in-filtered");
    if (env.vp.firstFold) {
        await activate(link, env.vp);
        const weapon = await exactDossier(env.page, WEAPON);
        await getHowToGetPanel(weapon);
        await activate(backControl(weapon), env.vp);
        const restored = await exactDossier(env.page, RESOURCE);
        assert.equal(await restored.getByRole("tab", { name: /^Used In(?:\s+[\d,]+)?$/ }).getAttribute("aria-selected"), "true");
        assert.equal(await planning.getByRole("searchbox", { name: "Search uses", exact: true }).inputValue(), "Braton Prime");
        assert.equal(await planning.getByRole("combobox", { name: "Sink / Category", exact: true }).inputValue(), "foundry");
        assert.equal(await planning.getByRole("combobox", { name: "Sort", exact: true }).inputValue(), "name");
        await text(row, "×10");
    }
}

async function verifyCurrency(env, dialog, snap) {
    const panel = await useTab(dialog, /^Used In$/, env.vp);
    const exchange = region(panel, "Spend / Exchange For");
    await exchange.getByRole("combobox", { name: "Vendor", exact: true }).selectOption({ label: "Teshin (Steel Path Honors)" });
    await exchange.getByRole("searchbox", { name: "Search offerings", exact: true }).fill("Primary Arcane");
    const offers = exchange.getByRole("table").locator("tbody tr");
    await exactLink(offers, { kind: "item", path: "/Lotus/Types/Items/MiscItems/WeaponPrimaryArcaneUnlocker", title: "Primary Arcane Adapter" });
    assert.equal(await offers.count(), 1, "Exchange search did not isolate the exact vendor offering");
    await text(offers, "15 Steel Essence");
    await snap("steel-essence-exchange", exchange);
}

async function verifyBlueprint(env, dialog, snap) {
    const panel = await useTab(dialog, /^Used In(?:\s+[\d,]+)?$/, env.vp);
    const craftedProduct = panel.getByRole("heading", { name: "Blueprint → Crafted Product", exact: true }).locator("..");
    const link = await exactLink(craftedProduct, FORMA);
    await snap("blueprint-product-cross-link");
    await activate(link, env.vp);
    const product = await exactDossier(env.page, FORMA);
    const usedIn = await useTab(product, /^Used In(?:\s+[\d,]+)?$/, env.vp);
    const blueprint = usedIn.getByRole("heading", { name: "Crafted Product → Blueprint", exact: true }).locator("..");
    await exactLink(blueprint, BLUEPRINT);
}

async function verifyWarframe(env, dialog, snap) {
    const panel = await useTab(dialog, /^Overview & Stats$/, env.vp);
    await text(region(panel, "Abilities & Passive"), "Slash Dash");
    await text(region(panel, "Helminth Subsumed Ability"), "Radial Blind");
    await exactLink(region(panel, "Exalted Weapons"), { kind: "item", path: "/Lotus/Powersuits/Excalibur/DoomSword", title: "Exalted Blade" });
    await exactLink(region(panel, "Warframe Augment Mods"), { kind: "mod", path: "/Lotus/Powersuits/Excalibur/SwordOfDoomAugmentCard", title: "Chromatic Blade" });
    await snap("warframe-cross-references", region(panel, "Helminth Subsumed Ability"));
}

async function verifyWeapon(env, dialog, snap) {
    const panel = await useTab(dialog, /^Overview & Stats$/, env.vp);
    const incarnon = region(panel, "Incarnon Genesis Adapter & Evolutions");
    await exactLink(incarnon, { kind: "item", path: "/Lotus/Types/Items/MiscItems/IncarnonAdapters/Primary/BratonIncarnonUnlocker", title: "Braton Incarnon Genesis" });
    for (const tier of [2, 3, 4]) await text(incarnon.locator("details > summary"), `Evolution ${tier}`);
    await text(region(panel, "Riven Disposition"), "1.20×");
    const planner = panel.getByRole("link", { name: "Open in Build Planner", exact: true });
    await visible(planner);
    assert.match(await planner.getAttribute("href"), /#\/build-planner\?.+/);
    await snap("weapon-incarnon-cross-references", incarnon);
}

async function verifyMelee(env, dialog, snap) {
    const panel = await useTab(dialog, /^Overview & Stats$/, env.vp);
    const stances = region(panel, "Melee Stance Compatibility & Wiki Combos");
    const crimson = stances.getByRole("listitem").filter({ hasText: "Crimson Dervish" });
    await visible(crimson.getByRole("link", { name: "Crimson Dervish", exact: true }));
    await text(crimson, "Neutral · Twisting Flurry");
    await text(crimson, /^14× damage ·/);
    await visible(region(panel, "Safe-to-Sell / Crafting-Ingredient Warning").getByRole("link", { name: "Used to craft War", exact: true }));
    await snap("melee-stance-cross-references", stances);
}

async function verifyModSet(env, dialog, snap) {
    const panel = await useTab(dialog, /^Overview & Stats$/, env.vp);
    const set = region(panel, "Mod Set Bonus & Sibling Set Mods");
    await text(set, "Vigilante Set");
    await text(set, "6 pieces");
    const cost = region(panel, "Upgrade Cost Calculator");
    const from = cost.getByRole("combobox", { name: "From Rank", exact: true });
    await from.selectOption("3");
    assert.equal(await cost.getByRole("combobox", { name: "To Rank", exact: true }).inputValue(), "5");
    await text(cost, "240 Endo · 11,592 Cr");
    await snap("mod-rank-fusion-cost", cost);
}

async function verifyAugment(env, dialog, snap) {
    const panel = await useTab(dialog, /^Overview & Stats$/, env.vp);
    const compatibility = region(panel, "Compatible Equipment / Exclusive Targets");
    await exactLink(compatibility, WARFRAME);
    await snap("augment-exclusive-targets", compatibility);
}

async function verifyArcane(env, dialog, snap) {
    const panel = await useTab(dialog, /^Overview & Stats$/, env.vp);
    const progression = region(panel, "R0 → R5 Progression");
    const r5 = progression.getByRole("row").filter({ has: env.page.getByRole("rowheader", { name: "R5", exact: true }) });
    await visible(r5.getByRole("cell", { name: "21", exact: true }));
    await text(progression, "21 unranked copies remaining to R5");
    await text(region(panel, "Equip Slot / Compatibility"), "Dissolves for 98 Vosfor per unranked copy");
    await snap("arcane-rank-progression", progression);
}

async function verifyCompanion(env, dialog, snap) {
    const panel = await useTab(dialog, /^Overview & Stats$/, env.vp);
    const weapon = region(panel, "Beast Claws");
    const claws = await exactLink(weapon, CLAWS);
    const precepts = region(panel, "Precept Mods");
    await visible(precepts.getByRole("link", { name: "Cat's Eye", exact: true }));
    await visible(precepts.getByRole("link", { name: "Reflect", exact: true }));
    assert.doesNotMatch(await precepts.textContent(), /Adarza Claws/i, "Companion weapon was misclassified as a precept");
    await snap("companion-weapon-and-precepts", weapon);
    await activate(claws, env.vp);
    await verifyClaws(env, await exactDossier(env.page, CLAWS));
}

async function verifyClaws(_env, dialog, snap) {
    const panel = await getHowToGetPanel(dialog);
    await text(panel, "Beast Companion Weapon");
    await text(panel, /Adarza Kavat/);
    assert.doesNotMatch(await panel.textContent(), /precept mod|Companion Precept/i);
    if (snap) await snap("companion-weapon-acquisition");
}

async function verifyKeyboardAndBack(env, result) {
    const { page } = env;
    const codex = "#/codex?view=list&cat=mods&q=Blunderbuss";
    await openPage(env, codex);
    const main = page.getByRole("main");
    const launcher = main.getByRole("button", { name: /^Inspect Blunderbuss(?: in Codex Dossier)?$/ });
    await visible(launcher);
    assert.equal(await launcher.getAttribute("data-codex-cid"), canonicalId(STANDARD));
    const originHash = new URL(page.url()).hash;
    const codexSearch = main.getByRole("searchbox", { name: "Search all Codex collectibles", exact: true });
    // Codex uses an input with a search label, which can be type=search or type=text.
    const searchInput = codexSearch.or(main.getByRole("textbox", { name: "Search all Codex collectibles", exact: true }));
    assert.equal(await searchInput.inputValue(), "Blunderbuss");
    await launcher.press("Enter");
    const standard = await exactDossier(page, STANDARD);
    await visible(standard.getByRole("tab", { name: "Overview & Stats", exact: true, selected: true }));
    await closeControl(standard).and(page.locator(":focus")).waitFor({ state: "visible" });
    for (const key of ["Tab", "Shift+Tab"]) {
        await page.keyboard.press(key);
        assert.equal(await standard.locator(":focus").count(), 1, `${key} escaped the dossier dialog`);
    }
    const panel = await getHowToGetPanel(standard);
    await standardLead(panel);
    await panel.getByRole("button", { name: "Find routes", exact: true }).press("Enter");
    const search = panel.getByRole("searchbox", { name: "Search routes", exact: true });
    await search.pressSequentially("Blunderbuss");
    const sort = panel.getByRole("combobox", { name: "Sort", exact: true });
    await sort.selectOption({ label: "Source name" });
    await panel.getByRole("button", { name: /^Show all [\d,]+ methods$/ }).press("Enter");
    const countBeforeBack = await routeRows(panel).count();
    assert(countBeforeBack > 12, "Restoration must start with routes beyond the collapsed preview");
    const route = routeRows(panel).last();
    await visible(route);
    await route.scrollIntoViewIfNeeded();
    await afterPaint(page);
    const before = await scrollTopOf(panel);
    assert(before > 20, `Restoration must start from a genuinely scrolled dossier; got ${before}`);

    const acquisitionTab = standard.getByRole("tab", { name: HOW_TO_GET_TAB });
    const overviewTab = standard.getByRole("tab", { name: "Overview & Stats", exact: true });
    await acquisitionTab.focus();
    await afterPaint(page);
    const afterTabFocus = await scrollTopOf(panel);
    assert(Math.abs(before - afterTabFocus) <= 2, `Focusing the tab scrolled its content: ${before} → ${afterTabFocus}`);
    await page.keyboard.press("ArrowRight");
    await visible(overviewTab.and(page.locator(":focus")));
    assert.equal(await overviewTab.getAttribute("aria-selected"), "true", "ArrowRight did not activate Overview & Stats");
    const overview = standard.getByRole("tabpanel", { name: "Overview & Stats", exact: true });
    const variant = await exactLink(region(overview, "Variant Siblings"), FLAWED);
    await variant.scrollIntoViewIfNeeded();
    await variant.focus();
    await afterPaint(page);
    const overviewBefore = await scrollTopOf(overview);
    await page.keyboard.press("Enter");
    const flawed = await exactDossier(page, FLAWED);
    const breadcrumb = flawed.getByRole("navigation", { name: "Breadcrumb", exact: true });
    await text(breadcrumb, FLAWED.title);
    await visible(breadcrumb.getByRole("button", { name: STANDARD.title, exact: true }));
    await flawedPurchase(flawed);
    if (env.vp.mobile) result.touch = [await touchTarget(backControl(flawed), "Back")];
    await backControl(flawed).press("Enter");
    await exactDossier(page, STANDARD);
    await visible(variant.and(page.locator(":focus")));
    assert.equal(await overviewTab.getAttribute("aria-selected"), "true", "Back lost the originating dossier tab");
    const overviewAfter = await scrollTopOf(overview);
    assert(Math.abs(overviewBefore - overviewAfter) <= 2, `Back did not restore Overview scroll: ${overviewBefore} → ${overviewAfter}`);
    await overviewTab.press("ArrowLeft");
    await visible(acquisitionTab.and(page.locator(":focus")));
    await visible(search);
    assert.equal(await search.inputValue(), "Blunderbuss", "Back lost the active acquisition query");
    assert.equal(await sort.inputValue(), "source_asc", "Back lost the deliberate route sort");
    await visible(panel.getByRole("button", { name: "Show fewer methods", exact: true }));
    assert.equal(await routeRows(panel).count(), countBeforeBack, "Back collapsed the expanded route list");
    await afterPaint(page);
    const after = await scrollTopOf(panel);
    assert(Math.abs(before - after) <= 2, `Back did not restore dossier scroll: ${before} → ${after}`);
    result.restoredDossierScroll = { acquisition: { before, after }, overview: { before: overviewBefore, after: overviewAfter } };
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await launcher.and(page.locator(":focus")).waitFor({ state: "visible" });
    assert.equal(new URL(page.url()).hash, originHash, "Escape lost the originating Codex route/filter state");
    assert.equal(await searchInput.inputValue(), "Blunderbuss", "Escape lost the Codex query");
}

async function waitForBucket(page, canonical, origin, type) {
    const key = acquisitionBucketKey(canonical);
    const matches = value => new URL(value.url()).origin === origin && bucketRequestKey(value.url()) === key;
    return type === "request" ? page.waitForRequest(matches) : page.waitForResponse(matches);
}

async function verifyReversedRequests(env, result, release) {
    const { page, dist } = env;
    const oldRequest = waitForBucket(page, canonicalId(STANDARD), dist.origin, "request");
    const oldResponse = waitForBucket(page, canonicalId(STANDARD), dist.origin, "response");
    // These listeners start before navigation and are awaited below. Handle early exit from a failed gate.
    oldRequest.catch(() => {});
    oldResponse.catch(() => {});
    const standard = await goToDossier(env, STANDARD);
    await activate(standard.getByRole("tab", { name: HOW_TO_GET_TAB }), env.vp);
    const pending = await oldRequest;
    await text(standard.getByRole("tabpanel").getByRole("status"), /^Loading acquisition methods/);
    const nextResponse = waitForBucket(page, canonicalId(FLAWED), dist.origin, "response");
    nextResponse.catch(() => {});
    const flawed = await goToDossier(env, FLAWED);
    await activate(flawed.getByRole("tab", { name: HOW_TO_GET_TAB }), env.vp);
    const newer = await nextResponse;
    assert(newer.ok(), `Newer Flawed bucket returned ${newer.status()}`);
    assert.equal(await newer.finished(), null);
    await flawedPurchase(flawed);
    assert.deepEqual(result.requests, [{ phase: "held", path: new URL(pending.url()).pathname }], "Did not hold the original Standard bucket through the newer render");
    result.requests.push({ phase: "newer-rendered", path: new URL(newer.url()).pathname });
    release();
    const older = await oldResponse;
    assert(older.ok(), `Older Standard bucket returned ${older.status()}`);
    assert.equal(await older.finished(), null);
    result.requests.push({ phase: "older-finished", path: new URL(older.url()).pathname });
    await afterPaint(page);
    await flawedPurchase(await exactDossier(page, FLAWED));
    const archive = await goToDossier(env, PRIMED);
    await assertArchive(archive);
    await activate(await exactLink(archive.getByTestId("non-playable-record-banner"), STANDARD), env.vp);
    await standardLead(await getHowToGetPanel(await exactDossier(page, STANDARD)));
    assert.deepEqual(result.requests.map(event => event.phase), ["held", "newer-rendered", "older-finished"]);
}

async function verifyPopulatedDossier(env, result) {
    const { tsImport } = await import("tsx/esm/api");
    const { makeDefaultState } = await tsImport("../../src/store/progressPack.ts", import.meta.url);
    const { PR } = await tsImport("../../src/domain/ids/prereqIds.ts", import.meta.url);
    const state = makeDefaultState();
    state.prereqs.completed[PR.VORS_PRIZE] = true;
    const storeAlias = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
    const primedKey = canonicalId(PRIMED);
    state.inventory = {
        ...state.inventory,
        credits: 12345,
        counts: { ...state.inventory.counts, [storeAlias]: 5, [canonicalId(RESOURCE)]: 0, [primedKey]: 1 },
        quantitySources: { [storeAlias]: "profile", [canonicalId(RESOURCE)]: "manual" },
        modRanks: { ...state.inventory.modRanks, [PRIMED.path]: 5 },
    };
    await env.context.addInitScript(({ key, save }) => {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, save);
    }, { key: PERSIST_KEY, save: JSON.stringify({ version: PERSIST_VERSION - 1, state: { state } }) });

    // Opening a non-default route causes an immediate store write during startup.
    const codexHash = "#/codex?view=list&cat=mods&q=Blunderbuss";
    await openPage(env, codexHash);
    const launcher = env.page.getByRole("main").getByRole("button", { name: "Inspect Blunderbuss in Codex Dossier", exact: true });
    await visible(launcher);
    async function assertMigratedSave() {
        const saved = await env.page.evaluate(key => JSON.parse(localStorage.getItem(key)), PERSIST_KEY);
        assert.equal(saved.version, PERSIST_VERSION);
        assert.equal(saved.state.state.ui.activePage, "codex");
        assert.equal(saved.state.state.inventory.credits, 12345);
        assert.equal(saved.state.state.prereqs.completed[PR.AWAKENING], true);
    }
    await assertMigratedSave();
    await env.page.reload({ waitUntil: "domcontentloaded" });
    await visible(launcher);
    await assertMigratedSave();

    const decrease = (dialog) => dialog.getByRole("button", { name: "Decrease owned count", exact: true });
    async function checkStock(dialog, quantity) {
        await text(dialog.locator("header"), `Owned ${quantity}`);
        assert.equal(await decrease(dialog).isDisabled(), quantity === 0);
        const usedIn = await useTab(dialog, /^Used In(?:\s+[\d,]+)?$/, env.vp);
        await text(usedIn.locator('dl[aria-label="Demand Rollup"] dd').first(), String(quantity));
        const overview = await useTab(dialog, /^Overview & Stats$/, env.vp);
        const collectionCount = overview.getByRole("button", { name: "Decrease Owned Copies", exact: true })
            .locator("xpath=following-sibling::*[1]");
        await text(collectionCount, String(quantity));
    }

    const forma = await goToDossier(env, FORMA);
    await checkStock(forma, 5);
    await activate(decrease(forma), env.vp);
    await checkStock(forma, 4);
    await checkStock(await goToDossier(env, RESOURCE), 0);

    const archive = await goToDossier(env, PRIMED);
    await assertArchive(archive);
    const inventory = await env.page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.state.inventory, PERSIST_KEY);
    assert.equal(inventory.counts[canonicalId(FORMA)], 4);
    assert.equal(inventory.counts[canonicalId(RESOURCE)], 0);
    assert.equal(inventory.counts[primedKey], 1, "Reading an archive must not discard a legacy save entry");
    assert.equal(inventory.modRanks[PRIMED.path], 5, "Reading an archive must not change the saved legacy rank");
    assert(!Object.hasOwn(inventory.counts, storeAlias), "Decrementing the canonical stock left a stale alias balance");
    result.populatedDossier = { legacySaveMigratedBeforeNavigation: true, savedAliasCount: 5, editedCanonicalCount: 4, recordedZero: true, archiveReadOnly: true };
}

async function verifyWarmCache(env, result) {
    const requestPaths = [];
    const watched = new Set([acquisitionBucketKey(canonicalId(STANDARD)), acquisitionBucketKey(canonicalId(FLAWED))]);
    env.page.on("request", request => {
        if (watched.has(bucketRequestKey(request.url()))) requestPaths.push(new URL(request.url()).pathname);
    });
    await standardLead(await getHowToGetPanel(await goToDossier(env, STANDARD)));
    await flawedPurchase(await goToDossier(env, FLAWED));
    assert.deepEqual([...new Set(requestPaths.map(asset => bucketRequestKey(`${env.dist.origin}${asset}`)))].sort(), [...watched].sort(),
        "Warm-cache setup never fetched both real buckets from the running build");
    const populated = requestPaths.length;
    await assertArchive(await goToDossier(env, PRIMED));
    await standardLead(await getHowToGetPanel(await goToDossier(env, STANDARD)));
    await flawedPurchase(await goToDossier(env, FLAWED));
    assert.equal(requestPaths.length, populated, "Exact-ID revisits did not reuse loaded acquisition assets");
    result.acquisitionRequests = { populated, onRevisit: requestPaths.length - populated, assets: [...new Set(requestPaths)] };
}

const FIXTURES = [
    [STANDARD, verifyStandard], [FLAWED, verifyFlawed], [PRIMED, verifyPrimed], [ENDO_DELIVERY, verifyEndoDelivery], [RELIC, verifyRelic],
    [VAULTED_RELIC, verifyRelicAvailability], [RESURGENCE_RELIC, verifyRelicAvailability], [ETERNA, verifyEterna],
    [RESOURCE, verifyResource], [CURRENCY, verifyCurrency], [BLUEPRINT, verifyBlueprint], [WARFRAME, verifyWarframe], [WEAPON, verifyWeapon],
    [MELEE, verifyMelee], [MOD_SET, verifyModSet], [AUGMENT, verifyAugment], [ARCANE, verifyArcane], [COMPANION, verifyCompanion], [CLAWS, verifyClaws],
];
async function verifyFoundryTracking(env, result) {
    const { page, context, vp } = env;
    const { tsImport } = await import("tsx/esm/api");
    const { makeDefaultState } = await tsImport("../../src/store/progressPack.ts", import.meta.url);
    const state = makeDefaultState();
    const key = canonicalId(CIPHER);
    const stock = {
        "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint": 1,
        "items:/Lotus/Types/Items/MiscItems/Ferrite": 36_000,
        "items:/Lotus/Types/Items/MiscItems/Nanospores": 36_000,
    };
    state.inventory = { credits: 100_000, platinum: 0, counts: stock };
    await context.addInitScript(({ key: persistKey, save }) => {
        if (localStorage.getItem(persistKey) === null) localStorage.setItem(persistKey, save);
    }, { key: PERSIST_KEY, save: JSON.stringify({ version: PERSIST_VERSION, state: { state } }) });
    const readInventory = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.state.inventory, PERSIST_KEY);

    const dossier = await goToDossier(env, CIPHER);
    const crafting = await useTab(dossier, /^Crafting Tree$/, vp);
    await activate(crafting.getByRole("button", { name: "100× Batch", exact: true }), vp);
    const tracking = crafting.getByRole("group", { name: /^Foundry tracking/ });
    await activate(tracking.getByRole("button", { name: "Track in Foundry (+100)", exact: true }), vp);
    await text(tracking, "100 in Foundry");
    const queued = await readInventory();
    assert.deepEqual(queued.foundryCounts, { [key]: 100 });
    assert.deepEqual(queued.counts, stock, "Tracking a batch spent or added owned stock");
    assert.equal(queued.credits, state.inventory.credits, "Tracking a batch spent Credits");

    await page.reload({ waitUntil: "domcontentloaded" });
    const restored = await useTab(await exactDossier(page, CIPHER), /^Crafting Tree$/, vp);
    await text(restored.getByRole("group", { name: /^Foundry tracking/ }), "100 in Foundry");

    await openPage(env, "#/inventory?q=Cipher");
    const main = page.getByRole("main");
    await activate(main.getByRole("button", { name: "In Foundry", exact: true }).first(), vp);
    await page.waitForURL(url => new URLSearchParams(url.hash.split("?", 2)[1]).get("own") === "foundry");
    await visible(main.getByText("Cipher", { exact: true }).first());

    // No goal was added: the queue shows actual tracked stock, not goal allocations.
    await openPage(env, "#/farming");
    if (vp.mobile) await activate(main.locator("summary").filter({ hasText: "Planner summary" }), vp);
    const queue = region(main, "Foundry In Progress");
    await text(queue, "Cipher");
    await activate(queue.getByRole("button", { name: /Claim/i }), vp);
    await queue.getByText("Cipher", { exact: true }).waitFor({ state: "hidden" });
    const claimed = await readInventory();
    assert.deepEqual(claimed.foundryCounts, {});
    assert.deepEqual(claimed.counts, { ...stock, [key]: 100 });
    assert.equal(claimed.credits, state.inventory.credits);
    const reopened = await goToDossier(env, CIPHER);
    await text(reopened.locator("header"), "Owned 100");
    result.foundryTracking = { batch: 100, survivesReload: true, visibleWithoutGoals: true, claimed: 100 };
}

async function verifyFoundryGoal(env, result) {
    const { page, context, vp } = env;
    const { tsImport } = await import("tsx/esm/api");
    const { makeDefaultState } = await tsImport("../../src/store/progressPack.ts", import.meta.url);
    const { PR } = await tsImport("../../src/domain/ids/prereqIds.ts", import.meta.url);
    const state = makeDefaultState();
    const key = canonicalId(CYTE);
    const now = new Date(FIXTURE_EPOCH).toISOString();
    state.inventory.counts[key] = 0;
    state.prereqs.completed[PR.THE_HEX] = true;
    state.goals = [{ id: "cyte-foundry", type: "item", catalogId: key, qty: 1, isActive: true, createdAtIso: now, updatedAtIso: now }];
    await context.addInitScript(({ key: persistKey, save }) => {
        if (localStorage.getItem(persistKey) === null) localStorage.setItem(persistKey, save);
    }, { key: PERSIST_KEY, save: JSON.stringify({ version: PERSIST_VERSION, state: { state } }) });

    await openPage(env, "#/codex?q=Cyte-09&cat=warframes&own=missing&goals=1&view=list");
    const main = page.getByRole("main");
    const inspect = main.locator(`[data-codex-cid="${key}"]`);
    const row = main.locator("article").filter({ has: page.locator(`[data-codex-cid="${key}"]`) });
    await text(row, "Missing");
    await text(row, "In Goals");
    await activate(inspect, vp);
    const dossier = await exactDossier(page, CYTE);
    const crafting = await useTab(dossier, /^Crafting Tree$/, vp);
    const tracking = crafting.getByRole("group", { name: "Foundry tracking for Cyte-09" });
    await activate(tracking.getByRole("button", { name: "Track in Foundry", exact: true }), vp);
    await text(tracking, "1 in Foundry");
    await text(crafting, "Recipe Preview · Another Batch");
    assert.equal(await crafting.getByRole("heading", { name: /Still Needed/ }).count(), 0);
    await activate(closeControl(dossier), vp);
    await text(main, "No collectibles match your current Codex filters");

    await activate(main.getByRole("button", { name: /^Filters\b/ }).first(), vp);
    const ownershipFilters = main.getByRole("group", { name: "Ownership filter" });
    await activate(ownershipFilters.getByRole("button", { name: "In Foundry", exact: true }), vp);
    await text(row, "In Foundry");
    assert.equal(await row.getByText("In Goals", { exact: true }).count(), 0, "Queued copies still show an acquisition badge");

    await openPage(env, "#/goals");
    await text(main, "Claim when ready");
    assert.equal(await main.getByText("1 left", { exact: true }).count(), 0);
    assert.equal(await main.getByText("✓ Done", { exact: true }).count(), 0);
    await activate(main.getByRole("button", { name: "Increase Cyte-09 goal quantity", exact: true }), vp);
    await text(main, "1 left");
    assert.equal(await main.getByText("2 left", { exact: true }).count(), 0);
    await activate(main.getByRole("button", { name: "Decrease Cyte-09 goal quantity", exact: true }), vp);
    const reopened = await goToDossier(env, CYTE);
    const claimPanel = await useTab(reopened, /^Crafting Tree$/, vp);
    await activate(claimPanel.getByRole("button", { name: "Claim 1 to Owned", exact: true }), vp);
    await text(reopened.locator("header"), "Owned 1");
    await openPage(env, "#/goals");
    await text(main, "✓ Done");
    const claimed = await page.evaluate(persistKey => JSON.parse(localStorage.getItem(persistKey)).state.state, PERSIST_KEY);
    assert.equal(claimed.inventory.counts[key], 1);
    assert.equal(claimed.inventory.foundryCounts?.[key], undefined);
    assert.equal(claimed.goals.find(goal => goal.id === "cyte-foundry")?.qty, 1, "Claiming lost the pinned goal");
    assert.deepEqual(env.problems, []);
    result.foundryGoal = { excludedFromMissing: true, partialQuantity: 1, claimPreservedGoal: true };
}

async function verifyInventoryParity(env, result) {
    const { page } = env;
    const main = page.getByRole("main");
    const query = "Orokin Cell";
    await openPage(env, "#/inventory");
    await visible(main.getByRole("heading", { name: "Inventory", exact: true }));
    const search = main.getByRole("searchbox", { name: "Search inventory items", exact: true })
        .or(main.getByRole("textbox", { name: "Search inventory items", exact: true }));
    await search.fill(query);
    await page.waitForURL(url => url.hash.startsWith("#/inventory?")
        && new URLSearchParams(url.hash.slice("#/inventory?".length)).get("q") === query);
    const inventoryHash = new URL(page.url()).hash;
    const rowTrigger = env.vp.mobile
        ? main.getByText(query, { exact: true }).first()
        : main.getByRole("button", { name: query, exact: true }).first();
    await visible(rowTrigger);
    await activate(rowTrigger, env.vp);
    const cellDossier = await exactDossier(page, RESOURCE);
    const panel = await getHowToGetPanel(cellDossier);
    await text(panel, "Defeat Corrupted Vor");
    await exactMetric(panel, "50% · per kill");
    const usedInPanel = await useTab(cellDossier, /^Used In(?:\s+[\d,]+)?$/, env.vp);
    const planning = region(usedInPanel, "Used In & Planning");
    await text(planning.locator('dl[aria-label="Demand Rollup"]'), "Unrecorded");
    await planning.getByRole("searchbox", { name: "Search uses", exact: true }).fill("Braton Prime");
    const bratonLink = await exactLink(planning.getByRole("list", { name: "Uses", exact: true }), WEAPON);
    await activate(bratonLink, env.vp);
    const weaponDossier = await exactDossier(page, WEAPON);
    const breadcrumb = weaponDossier.getByRole("navigation", { name: "Breadcrumb", exact: true });
    await visible(breadcrumb.getByRole("button", { name: "Orokin Cell", exact: true }));
    await activate(backControl(weaponDossier), env.vp);
    await exactDossier(page, RESOURCE);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(new URL(page.url()).hash, inventoryHash, "Closing the dossier lost the exact Inventory URL");
    assert.equal(await search.inputValue(), query, "Closing the dossier lost the Inventory search");
    result.inventoryParity = { resourceOpened: true, crossLinked: true, returnedToInventory: true };
}

async function createPriorBuildFixture(distDir) {
    const tempRoot = await mkdtemp(path.join(os.tmpdir(), "tenno-two-build-"));
    const oldDir = path.join(tempRoot, "dist-prev");
    const userDataDir = path.join(tempRoot, "profile");
    const mediaRoot = path.join(distDir, "media");
    await cp(distDir, oldDir, {
        recursive: true,
        filter: (src) => src !== mediaRoot && !src.startsWith(`${mediaRoot}${path.sep}`),
    });
    const assetsDir = path.join(oldDir, "assets");
    const manifestChunkName = fs.readdirSync(assetsDir).find(name => /^acquisitionAssetManifest-.*\.js$/.test(name));
    assert(manifestChunkName, "Missing built acquisitionAssetManifest chunk in dist/assets");
    const acquisitionManifestFile = path.join(oldDir, ACQUISITION_DIST_MANIFEST_PATH);
    const dossierManifestFile = path.join(oldDir, DOSSIER_PROJECTION_DIST_MANIFEST_PATH);
    const acquisitionManifestBytes = await readFile(acquisitionManifestFile);
    const dossierManifestBytes = await readFile(dossierManifestFile);
    const manifest = JSON.parse(acquisitionManifestBytes);
    const dossierManifest = JSON.parse(dossierManifestBytes);
    const currentVersion = manifest.manifestVersion;
    assert.equal(dossierManifest.acquisitionManifestVersion, currentVersion);
    const flawedBucket = acquisitionBucketKey(canonicalId(FLAWED));
    const currentAsset = manifest.assets.buckets[flawedBucket];
    assert(currentAsset, `Missing exact route bucket ${flawedBucket}`);
    const currentBucketFile = path.join(oldDir, currentAsset.path);
    // A second, valid immutable asset with the same payout facts and different bytes.
    const previousPayload = gunzipSync(await readFile(currentBucketFile)).toString("utf8") + "\n";
    const previousBytes = gzipSync(previousPayload);
    const previousDigest = digest(previousBytes);
    const previousAsset = { ...currentAsset,
        path: `data/acquisition-fp/buckets/${flawedBucket}.${previousDigest.slice(0, 12)}.json.gz`,
        sha256: previousDigest, uncompressedSha256: digest(previousPayload), bytes: previousBytes.length };
    assert.notEqual(previousAsset.path, currentAsset.path);
    await writeFile(path.join(oldDir, previousAsset.path), previousBytes);
    await rm(currentBucketFile);
    manifest.assets.buckets[flawedBucket] = previousAsset;
    const { dispositions, routes, quarantine, buckets, currencyRewards } = manifest.assets;
    const sortedValues = (record) => Object.keys(record).sort().map(key => record[key]);
    const previousVersion = digest([dispositions, routes, quarantine, ...sortedValues(buckets), ...sortedValues(currencyRewards)]
        .map(asset => asset.sha256 + asset.uncompressedSha256).join("")).slice(0, 16);
    manifest.manifestVersion = previousVersion;
    dossierManifest.acquisitionManifestVersion = previousVersion;
    const previousManifest = JSON.stringify(manifest);
    const previousDossierManifest = JSON.stringify(dossierManifest);
    await writeFile(acquisitionManifestFile, previousManifest);
    await writeFile(dossierManifestFile, previousDossierManifest);

    const renamedChunks = new Map();
    let updatedProjectionBinding = false;
    let updatedBucketChunk;
    // Reconstruct the changed shard from the published manifest, not from the JS it will test.
    const pack = ({ sha256, uncompressedSha256, bytes }) => Buffer.from(sha256 + uncompressedSha256, "hex").toString("base64") + " " + bytes;
    const descriptor = JSON.stringify(pack(currentAsset));
    const firstKey = Number(flawedBucket) - Number(flawedBucket) % ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE;
    const packed = Object.fromEntries(Object.entries(buckets)
        .filter(([key]) => Number(key) >= firstKey && Number(key) < firstKey + ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE)
        .map(([key, asset]) => [key, pack(asset)]));
    const previousShardStamp = digest(JSON.stringify(packed));
    packed[flawedBucket] = pack(currentAsset);
    const currentShardStamp = digest(JSON.stringify(packed));
    assert.notEqual(currentShardStamp, previousShardStamp);
    for (const file of fs.readdirSync(assetsDir)) {
        if (!file.endsWith(".js")) continue;
        const full = path.join(assetsDir, file);
        const raw = await readFile(full, "utf8");
        let code = raw.replaceAll(JSON.stringify(currentVersion), JSON.stringify(previousVersion));
        if (file === manifestChunkName) {
            assert.notEqual(code, raw, "The compiled acquisition manifest is missing its version");
            assert(!raw.includes(descriptor), "A bucket descriptor was eagerly bundled in the acquisition manifest");
            assert(raw.includes(currentShardStamp), "The compiled acquisition manifest does not bind the expected shard");
        } else if (code !== raw) {
            updatedProjectionBinding = true;
        }
        if (raw.includes(descriptor)) {
            assert(!updatedBucketChunk, `Duplicate compiled descriptor for bucket ${flawedBucket}`);
            assert(raw.includes(currentShardStamp), "Missing stamp in route checksum shard");
            updatedBucketChunk = file;
            code = code.replace(descriptor, JSON.stringify(pack(previousAsset)));
        }
        code = code.replaceAll(currentShardStamp, previousShardStamp);
        if (code === raw) continue;
        const nextName = file.replace(/\.js$/, "-prev0001.js");
        await writeFile(path.join(assetsDir, nextName), code, "utf8");
        await rm(full);
        renamedChunks.set(file, nextName);
    }
    assert(updatedProjectionBinding, "Missing compiled dossier projection version");
    assert(updatedBucketChunk, `Missing exact descriptor for bucket ${flawedBucket}`);
    // Change importer URLs transitively so the prior build cannot prime the current JS URLs.
    let discovered = true;
    while (discovered) {
        discovered = false;
        for (const file of fs.readdirSync(assetsDir)) {
            if (!file.endsWith(".js") || file.endsWith("-prev0001.js")) continue;
            const full = path.join(assetsDir, file);
            let raw = await readFile(full, "utf8");
            let touchesRenamed = false;
            for (const [prev, next] of renamedChunks) {
                if (raw.includes(prev)) {
                    raw = raw.replaceAll(prev, next);
                    touchesRenamed = true;
                }
            }
            if (!touchesRenamed) continue;
            const nextName = file.replace(/\.js$/, "-prev0001.js");
            await writeFile(path.join(assetsDir, nextName), raw, "utf8");
            await rm(full);
            renamedChunks.set(file, nextName);
            discovered = true;
        }
    }
    for (const file of fs.readdirSync(assetsDir)) {
        if (!file.endsWith("-prev0001.js")) continue;
        const full = path.join(assetsDir, file);
        let raw = await readFile(full, "utf8");
        let changed = false;
        for (const [prev, next] of renamedChunks) {
            if (raw.includes(prev)) {
                raw = raw.replaceAll(prev, next);
                changed = true;
            }
        }
        if (changed) await writeFile(full, raw, "utf8");
    }

    const indexPath = path.join(oldDir, "index.html");
    let html = await readFile(indexPath, "utf8");
    const currentSha = html.match(/<meta\s+name="wfpt-build-id"\s+content="([^"<>]+)"/i)?.[1];
    assert(currentSha, "Missing wfpt-build-id in dist/index.html");
    const oldSha = digest(`${currentSha}:${previousVersion}`).slice(0, currentSha.length);
    html = html.replaceAll(currentSha, oldSha);
    html = html.replace(/const rHash = "([a-f0-9_]+)"\.slice\(rIdx \* 12, rIdx \* 12 \+ 12\);/, (original, table) => {
        const offset = Number(flawedBucket) * 12;
        assert.equal(table.slice(offset, offset + 12), currentAsset.sha256.slice(0, 12), "Wrong Flawed preload table slot");
        const previousTable = table.slice(0, offset) + previousDigest.slice(0, 12) + table.slice(offset + 12);
        return original.replace(table, previousTable);
    });
    assert(html.includes(previousDigest.slice(0, 12)), "The prior fixture did not bind Flawed's preload to its own snapshot");
    for (const [name, original, replacement] of [
        [ACQUISITION_MANIFEST_SHA_META, acquisitionManifestBytes, previousManifest],
        [DOSSIER_PROJECTION_MANIFEST_SHA_META, dossierManifestBytes, previousDossierManifest],
    ]) {
        const marker = `name="${name}" content="${digest(original)}"`;
        assert(html.includes(marker), `Missing valid ${name} in current build`);
        html = html.replace(marker, `name="${name}" content="${digest(replacement)}"`);
    }
    for (const [prev, next] of renamedChunks) html = html.replaceAll(prev, next);
    await writeFile(indexPath, html, "utf8");
    const oldIdentity = readAcquisitionDistInputs(oldDir).identity;
    return { tempRoot, oldDir, userDataDir, oldSha, currentSha, oldIdentity, flawedBucket,
        oldFp: previousDigest.slice(0, 12), newFp: currentAsset.sha256.slice(0, 12),
        currentShardFile: updatedBucketChunk, previousShardFile: renamedChunks.get(updatedBucketChunk) };
}

async function verifyTwoBuildPersistent(browserType, vp, theme, distDir, result) {
    const fixture = await createPriorBuildFixture(distDir);
    let activeRoot = fixture.oldDir;
    const served = [];
    const server = http.createServer((req, res) => {
        const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
        const subpath = "/Tenno-Hub/";
        const rel = pathname.startsWith(subpath) ? pathname.slice(subpath.length) : pathname.slice(1);
        let root = activeRoot;
        if (rel.startsWith("media/")) root = distDir;
        // Retain the prior immutable JS chunks for the rolling-deployment case, but not
        // its old data body. Otherwise Vite's chunk recovery reloads before the old reader runs.
        if (rel.startsWith("assets/") && rel.endsWith("-prev0001.js")) root = fixture.oldDir;
        const file = path.resolve(root, rel || "index.html");
        const relative = path.relative(root, file);
        if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
            || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
            served.push({ status: 404, rel });
            res.writeHead(404, { "Cache-Control": "no-store" }).end("Not found");
            return;
        }
        const ext = path.extname(file);
        const immutable = (rel.startsWith("assets/") || isAcquisitionFingerprintPath(rel)) && !rel.endsWith("manifest.json");
        res.setHeader("Cache-Control", immutable ? "public, max-age=31536000, immutable" : "no-cache, no-store, must-revalidate");
        if (ext === ".js") res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        else if (ext === ".css") res.setHeader("Content-Type", "text/css; charset=utf-8");
        else if (ext === ".html") res.setHeader("Content-Type", "text/html; charset=utf-8");
        else if (ext === ".gz") {
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader("Content-Encoding", "gzip");
        }
        served.push({ status: 200, rel });
        fs.createReadStream(file).on("error", err => res.destroy(err)).pipe(res);
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    let context;
    try {
        await mkdir(fixture.userDataDir, { recursive: true });
        context = await browserType.launchPersistentContext(fixture.userDataDir, {
            headless: true,
            viewport: { width: vp.width, height: vp.height },
            hasTouch: vp.mobile,
            isMobile: vp.mobile && browserType.name() !== "firefox",
            colorScheme: theme,
            locale: "en-US",
            timezoneId: "UTC",
            reducedMotion: "reduce",
            serviceWorkers: "block",
        });
        // Never install context.route("**/*") here: Playwright disables the HTTP disk cache whenever
        // network routing is active. Stub only external World State fetches in-page so immutable
        // same-origin assets truly use the persistent browser HTTP cache across builds.
        await context.addInitScript(({ selectedTheme, allowedOrigin, worldState, officialState }) => {
            window.localStorage.setItem("wft_theme_v1", selectedTheme);
            const nativeFetch = window.fetch.bind(window);
            window.fetch = (input, init) => {
                const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
                const parsed = new URL(rawUrl, window.location.href);
                if (parsed.origin === allowedOrigin || parsed.protocol === "blob:" || parsed.protocol === "data:") {
                    return nativeFetch(input, init);
                }
                if (parsed.hostname === "api.warframestat.us" && /^\/pc\/?$/.test(parsed.pathname)) {
                    return Promise.resolve(new Response(JSON.stringify(worldState), {
                        status: 200,
                        headers: { "content-type": "application/json" },
                    }));
                }
                if (/^api(?:-[a-z0-9]+)?\.warframe\.com$/i.test(parsed.hostname) && parsed.pathname === "/cdn/worldState.php") {
                    return Promise.resolve(new Response(JSON.stringify(officialState), {
                        status: 200,
                        headers: { "content-type": "application/json" },
                    }));
                }
                return Promise.reject(new TypeError(`Blocked external fetch in offline E2E: ${parsed.href}`));
            };
        }, {
            selectedTheme: theme,
            allowedOrigin: origin,
            worldState: SYNTHETIC_WORLD_STATE,
            officialState: SYNTHETIC_OFFICIAL_STATE,
        });
        const page = context.pages()[0] ?? await context.newPage();
        await page.clock.setFixedTime(FIXTURE_EPOCH);

        // Phase 1: Load Build A in a warm persistent profile; open Standard only so Flawed bucket stays unfetched.
        await page.goto(`${origin}/Tenno-Hub/?version=${encodeURIComponent(fixture.oldSha)}${hashFor(STANDARD)}`, { waitUntil: "domcontentloaded" });
        assert.equal(await page.locator('meta[name="wfpt-build-id"]').getAttribute("content"), fixture.oldSha);
        await standardLead(await getHowToGetPanel(await exactDossier(page, STANDARD)));

        // Phase 2: Atomic origin deploy to Build B while Build A tab is still open (old-app / new-data skew).
        activeRoot = distDir;
        await page.evaluate(hash => { window.location.hash = hash; }, hashFor(FLAWED));
        const skewedFlawed = await exactDossier(page, FLAWED);
        assert.equal(await page.locator('meta[name="wfpt-build-id"]').getAttribute("content"), fixture.oldSha,
            "The stale-tab check must run on Build A, not a freshly navigated Build B document");
        const skewedPanel = await getHowToGetPanel(skewedFlawed);
        await visible(skewedPanel.getByRole("alert"));
        await text(skewedPanel.getByRole("alert"), "Acquisition methods could not be loaded completely");
        assert.doesNotMatch(await skewedFlawed.textContent(), /Defeat Jackal|75\.88%|Release Status Unverified|10,000 (?:Cr|Credits)/i);
        assert(served.some(entry => entry.status === 404 && entry.rel.includes(`${fixture.flawedBucket}.${fixture.oldFp}.json.gz`)),
            "Old-app/new-origin transition did not reject missing old-fingerprint bucket");

        const standardBucketRel = served.find(entry => entry.status === 200
            && entry.rel.includes(`data/acquisition-fp/buckets/${acquisitionBucketKey(canonicalId(STANDARD))}.`))?.rel;
        const cssAssetRel = served.find(entry => entry.status === 200 && /^assets\/main-.*\.css$/.test(entry.rel))?.rel;
        assert(standardBucketRel, "Build A never fetched Standard Blunderbuss's immutable acquisition bucket");
        assert(cssAssetRel, "Build A never fetched the immutable main CSS asset");

        // Phase 3: Reload into Build B in the same warm persistent browser profile (with real HTTP disk cache + localStorage warm).
        const servedBeforePhase3 = served.length;
        await page.goto(`${origin}/Tenno-Hub/${hashFor(FLAWED)}`, { waitUntil: "domcontentloaded" });
        await page.waitForURL(url => url.searchParams.get("version") === fixture.currentSha);
        assert.equal(await page.locator('meta[name="wfpt-build-id"]').getAttribute("content"), fixture.currentSha);
        await flawedPurchase(await exactDossier(page, FLAWED));
        assert(served.slice(servedBeforePhase3).some(entry => entry.status === 200 && entry.rel.includes(`${fixture.flawedBucket}.${fixture.newFp}.json.gz`)),
            "Warm persistent reload did not fetch Build B's fingerprinted Flawed bucket");

        // Phase 4: Cross-link to Standard & Primed, then Back navigation and reload in Build B.
        const overview = await useTab(await exactDossier(page, FLAWED), "Overview & Stats", vp);
        await activate(await exactLink(region(overview, "Variant Siblings"), STANDARD), vp);
        await standardLead(await getHowToGetPanel(await exactDossier(page, STANDARD)));
        const servedAfterSwap = served.slice(servedBeforePhase3);
        const reusedStandardBucket = !servedAfterSwap.some(entry => entry.rel === standardBucketRel);
        const reusedCssAsset = !servedAfterSwap.some(entry => entry.rel === cssAssetRel);
        assert(reusedStandardBucket || reusedCssAsset,
            `Persistent HTTP cache did not reuse any unchanged immutable asset across the Build A -> Build B swap (${standardBucketRel}, ${cssAssetRel})`);
        await activate(backControl(await exactDossier(page, STANDARD)), vp);
        await exactDossier(page, FLAWED);
        await page.reload({ waitUntil: "domcontentloaded" });
        await flawedPurchase(await exactDossier(page, FLAWED));
        await page.goto(`${origin}/Tenno-Hub/?version=${encodeURIComponent(fixture.currentSha)}${hashFor(PRIMED)}`, { waitUntil: "domcontentloaded" });
        await assertArchive(await exactDossier(page, PRIMED));

        // Now deliberately serve a valid Build A checksum shard at its Build B URL.
        // Route interception is installed only after the real persistent-cache assertions.
        const mixed = await context.newPage();
        let injectedShard = false;
        await mixed.route(`**/assets/${fixture.currentShardFile}`, route => {
            injectedShard = true;
            return route.fulfill({ path: path.join(fixture.oldDir, "assets", fixture.previousShardFile), contentType: "text/javascript" });
        });
        await mixed.goto(`${origin}/Tenno-Hub/${hashFor(FLAWED)}`, { waitUntil: "domcontentloaded" });
        const mixedPanel = await getHowToGetPanel(await exactDossier(mixed, FLAWED));
        await text(mixedPanel.getByRole("alert"), "Acquisition checksum shard does not match this build.");
        assert(injectedShard, "The mixed-build check did not serve the previous checksum shard");
        assert.doesNotMatch(await mixedPanel.textContent(), /Cressa Tal|10,000 (?:Cr|Credits)|Defeat Jackal/i);
        await mixed.close();

        result.twoBuildPersistent = {
            fixtureKind: "synthetic-route-fingerprint-skew",
            syntheticBuildId: fixture.oldSha,
            syntheticArtifactSha256: fixture.oldIdentity.buildArtifactSha256,
            candidateBuildSha: fixture.currentSha,
            oldFlawedFp: fixture.oldFp,
            newFlawedFp: fixture.newFp,
            reusedImmutableStandardBucketFromHttpCache: reusedStandardBucket,
            reusedImmutableCssFromHttpCache: reusedCssAsset,
            skewExplicitAlertVerified: true,
            warmReloadTransitionVerified: true,
            mixedChecksumShardRejected: true,
        };
    } finally {
        if (context) await context.close();
        await new Promise(resolve => server.close(resolve));
        await rm(fixture.tempRoot, { recursive: true, force: true });
    }
}

const JOURNEYS = ["keyboard-back", "reversed-requests", "failed-preload", "warm-cache", "inventory-parity", "populated-dossier", "foundry-tracking", "foundry-goal", "two-build-persistent"];
const BROWSER_ENGINES = { chromium, webkit, firefox };

async function createEnvironment(browser, dist, vp, theme, intercept) {
    const blockedOrigins = new Set();
    const { context, page } = await openE2eContext(browser, dist, vp, theme, {
        onBlockedRequest: url => blockedOrigins.add(url.origin), intercept,
    });
    const problems = [];
    page.on("pageerror", error => problems.push(error.message));
    page.on("response", response => {
        if (new URL(response.url()).origin === dist.origin && response.status() >= 400) {
            problems.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);
        }
    });
    page.on("console", message => {
        // The deliberately blocked non-fixture internet requests are not app diagnostics.
        if (message.type() === "error" && !/^Failed to load resource\b/.test(message.text())) {
            problems.push(message.text());
        }
    });
    return { context, page, dist, vp, theme, blockedOrigins, problems };
}

async function recordCase(report, fields, run) {
    const result = { ...fields, renderedPassed: false };
    report.records.push(result);
    try {
        await run(result);
        result.renderedPassed = true;
        console.log(`PASS ${fields.engine}/${fields.viewport}/${fields.theme}/${fields.case}`);
    } catch (error) {
        result.error = String(error.stack ?? error);
        console.error(`FAIL ${fields.engine}/${fields.viewport}/${fields.theme}/${fields.case}: ${error.message}`);
    }
    return result;
}

async function runFixture(env, item, verify, result, report, shotsDir) {
    const problemIndex = env.problems.length;
    const dialog = await goToDossier(env, item);
    await visible(dialog.getByRole("tab", { name: "Overview & Stats", exact: true, selected: true }));
    if (!item.archive) await getHowToGetPanel(dialog);
    result.touch = [];
    const initial = await layout(env, dialog);
    // Capture before interaction scrolls or otherwise moves the first fold. Cross-reference
    // views can supply their actual feature as an anchor if that feature is below the fold.
    let capture;
    const snap = async (view, anchor) => {
        assert(!capture, "A visual case must name one exact view");
        if (anchor) await anchor.scrollIntoViewIfNeeded();
        await layout(env, dialog);
        const bytes = await env.page.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
        const captureSha256 = digest(bytes);
        const caseKey = digest(JSON.stringify([report.buildArtifactSha256, report.dataFingerprintSha256, report.worldStateFixtureSha256,
            result.engine, result.engineVersion, result.viewport, result.theme, result.canonicalId, view]));
        const capturePath = path.join(shotsDir, `${caseKey.slice(0, 24)}-${captureSha256.slice(0, 24)}.png`);
        await writeFile(capturePath, bytes);
        capture = {
            caseId: `${result.canonicalId}|${result.engine}|${result.viewport}|${result.theme}`,
            caseKey, view, capturePath, captureSha256, capturedAtUtc: new Date().toISOString(),
            canonicalId: result.canonicalId, engine: result.engine, engineVersion: result.engineVersion,
            viewport: result.viewport, theme: result.theme, buildSha: report.buildSha,
            buildArtifactSha256: report.buildArtifactSha256, dataFingerprintSha256: report.dataFingerprintSha256,
            dispositionsSha256: report.dispositionsSha256, codexIndexSha256: report.codexIndexSha256,
            renderedPassed: false, visualVerdict: "pending", visuallyInspectedPassed: false,
        };
        report.visualCases.push(capture);
    };
    await verify(env, dialog, snap, result);
    if (env.vp.mobile) {
        // Some cases follow a cross-link; use the still-open single inspector, not the stale name.
        const active = env.page.getByRole("dialog");
        result.touch.push(await touchTarget(closeControl(active), "Close catalog inspector"));
        result.touch.push(await touchTarget(active.getByRole("tab", { selected: true }), "Selected dossier tab"));
    }
    assert.deepEqual(env.problems.slice(problemIndex), [], "Browser or local asset failures");
    assert(capture, "No real browser screenshot for this dossier case");
    capture.renderedPassed = true;
    result.layout = initial;
}

async function main() {
    const engines = process.env.DOSSIER_E2E_ENGINES === undefined ? ["chromium", "webkit"]
        : selectValues("DOSSIER_E2E_ENGINES", Object.keys(BROWSER_ENGINES));
    const themeList = selectValues("DOSSIER_E2E_THEMES", ["dark", "light"]);
    const viewportIds = selectValues("DOSSIER_E2E_VIEWPORTS", VIEWPORTS.map(vp => vp.id));
    const selectedCases = selectValues("DOSSIER_E2E_CASES", [...FIXTURES.map(([item]) => item.id), ...JOURNEYS]);
    const viewports = VIEWPORTS.filter(vp => viewportIds.includes(vp.id));
    const journeyViewports = viewports.filter(vp => vp.firstFold);
    if (!journeyViewports.length) journeyViewports.push(viewports[0]);
    const distDir = path.resolve(process.env.DOSSIER_E2E_DIST_DIR || process.env.DIST_DIR || path.join(ROOT, "dist"));
    const { identity, manifest, paths } = readAcquisitionDistInputs(distDir);
    const outDir = process.env.DOSSIER_E2E_OUT ? path.dirname(path.resolve(process.env.DOSSIER_E2E_OUT)) : await mkdtemp(path.join(os.tmpdir(), "tenno-dossier-e2e-"));
    const outFile = path.resolve(process.env.DOSSIER_E2E_OUT || path.join(outDir, "dossier-workbench.json"));
    const shotsDir = path.resolve(process.env.DOSSIER_E2E_SHOTS || path.join(outDir, "screenshots"));
    await mkdir(shotsDir, { recursive: true });
    await mkdir(path.dirname(outFile), { recursive: true });
    const dist = await startDistServer(distDir);
    const report = {
        schemaVersion: 1,
        scope: "representative exact-ID dossier matrix; not catalog exhaustive",
        visualReview: "not performed; captures are pending individual review",
        ...identity,
        assetManifestVersion: manifest.manifestVersion, servedDataPaths: paths,
        worldStateFixtureSha256: digest(JSON.stringify([SYNTHETIC_WORLD_STATE, SYNTHETIC_OFFICIAL_STATE])),
        syntheticClock: new Date(FIXTURE_EPOCH).toISOString(), basePath: "/Tenno-Hub/",
        host: { platform: process.platform, arch: process.arch },
        selection: { engines, themes: themeList, viewports, cases: selectedCases, journeyViewports: journeyViewports.map(vp => vp.id) },
        records: [], visualCases: [], contactSheets: [], infrastructureErrors: [], blockedExternalOrigins: [],
    };
    const blockedExternalOrigins = new Set();
    const launchers = BROWSER_ENGINES;
    try {
        for (const engine of engines) {
            let browser;
            try {
                browser = await launchers[engine].launch({ headless: true });
                const engineVersion = browser.version();
                for (const vp of viewports) for (const theme of themeList) {
                    const fields = { engine, engineVersion, viewport: vp.id, theme };
                    const fixtures = FIXTURES.filter(([item]) => selectedCases.includes(item.id));
                    if (fixtures.length) {
                        const env = await createEnvironment(browser, dist, vp, theme);
                        try {
                            for (const [item, verify] of fixtures) {
                                await recordCase(report, { ...fields, case: item.id, canonicalId: canonicalId(item), family: item.family },
                                    result => runFixture(env, item, verify, result, report, shotsDir));
                            }
                        } finally {
                            for (const origin of env.blockedOrigins) blockedExternalOrigins.add(origin);
                            await env.context.close();
                        }
                    }
                    if (!journeyViewports.includes(vp)) continue;
                    for (const name of JOURNEYS.filter(journey => selectedCases.includes(journey))) {
                        await recordCase(report, { ...fields, case: name, canonicalId: canonicalId(STANDARD) }, async result => {
                            const gate = Promise.withResolvers();
                            const oldBucket = acquisitionBucketKey(canonicalId(STANDARD));
                            let releasedRoute;
                            if (name === "reversed-requests") result.requests = [];
                            let bucketAttempts = 0;
                            const intercept = name === "reversed-requests" ? async (route, url) => {
                                if (bucketRequestKey(url) !== oldBucket || result.requests.length) return false;
                                result.requests.push({ phase: "held", path: url.pathname });
                                releasedRoute = gate.promise.then(() => route.continue());
                                await releasedRoute;
                                return true;
                            } : name === "failed-preload" ? async (route, url) => {
                                if (bucketRequestKey(url) !== oldBucket || ++bucketAttempts !== 1) return false;
                                await route.abort("failed");
                                return true;
                            } : undefined;
                            if (name === "two-build-persistent") {
                                await verifyTwoBuildPersistent(launchers[engine], vp, theme, distDir, result);
                                return;
                            }
                            const env = await createEnvironment(browser, dist, vp, theme, intercept);
                            try {
                                if (name === "keyboard-back") await verifyKeyboardAndBack(env, result);
                                else if (name === "reversed-requests") await verifyReversedRequests(env, result, gate.resolve);
                                else if (name === "inventory-parity") await verifyInventoryParity(env, result);
                                else if (name === "populated-dossier") await verifyPopulatedDossier(env, result);
                                else if (name === "foundry-tracking") await verifyFoundryTracking(env, result);
                                else if (name === "foundry-goal") await verifyFoundryGoal(env, result);
                                else if (name === "failed-preload") {
                                    await env.page.addInitScript(bucket => {
                                        const original = window.fetch;
                                        const causes = window.__acqTestFetchCauses = [];
                                        window.fetch = (input, init) => {
                                            const url = new URL(input instanceof Request ? input.url : input, location.href);
                                            if (url.origin === location.origin && url.pathname.includes(`/acquisition-fp/buckets/${bucket}.`)) {
                                                causes.push(document.currentScript?.textContent?.includes("__wfEarlyAcquisitionFetch") ? "bootstrap" : "runtime");
                                            }
                                            return original.call(window, input, init);
                                        };
                                    }, oldBucket);
                                    const panel = await getHowToGetPanel(await goToDossier(env, STANDARD));
                                    await text(panel, "75.88% · per kill");
                                    assert.equal(bucketAttempts, 2, "A failed speculative request must recover on one verified reload");
                                    result.fetchCauses = await env.page.evaluate(() => window.__acqTestFetchCauses);
                                    assert.deepEqual(result.fetchCauses, ["bootstrap", "runtime"], "Must abort the HTML preload, not the initial runtime fetch");
                                    result.bucketAttempts = bucketAttempts;
                                } else await verifyWarmCache(env, result);
                                assert.deepEqual(env.problems, [], "Browser or local asset failures");
                            } finally {
                                gate.resolve();
                                try {
                                    await releasedRoute;
                                } finally {
                                    for (const origin of env.blockedOrigins) blockedExternalOrigins.add(origin);
                                    await env.context.close();
                                }
                            }
                        });
                    }
                }
            } catch (error) {
                report.infrastructureErrors.push({ engine, error: String(error.stack ?? error) });
                console.error(`FAIL ${engine} infrastructure: ${error.message}`);
            } finally {
                if (browser) await browser.close();
            }
        }
    } finally {
        await new Promise(resolve => dist.server.close(resolve));
        report.blockedExternalOrigins = [...blockedExternalOrigins].sort();
        report.generatedAtUtc = new Date().toISOString();
        report.renderedPassedCount = report.records.filter(record => record.renderedPassed).length;
        report.renderedFailedCount = report.records.length - report.renderedPassedCount;
        report.visuallyInspectedPassedCount = 0;
        report.visuallyInspectedPendingCount = report.visualCases.length;
        await writeFile(outFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }
    console.log(`${report.renderedPassedCount}/${report.records.length} browser cases passed; ${report.visualCases.length} captures pending visual inspection. ${outFile}`);
    if (report.infrastructureErrors.length || report.renderedFailedCount || !report.records.length) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    main().catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
}
