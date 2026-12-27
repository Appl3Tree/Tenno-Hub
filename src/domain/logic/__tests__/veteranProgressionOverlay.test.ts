import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { SavedBuildCoverageBody } from "../../../components/VeteranProgressionOverlay";
import { seedCatalogMediaManifest } from "../../catalog/catalogMedia";
import { FULL_CATALOG } from "../../catalog/loadFullCatalog";
import { OVERLEVEL_WEAPON_PATHS } from "../../catalog/overLevelWeapons";
import { PR } from "../../ids/prereqIds";
import {
    SHARD_NOTE_MAX_LENGTH,
    VETERAN_OVERLAY_STORAGE_KEY,
    buildAdversaryWorkloadSummary,
    buildHelminthSubsumeSummary,
    buildSavedLoadoutCoverage,
    exportVeteranOverlayJson,
    getVeteranSpoilerSafeCopy,
    loadVeteranOverlayState,
    resetVeteranOverlayState,
    saveVeteranOverlayState,
} from "../veteranProgressionOverlay";

const MANIFEST_PATH = path.resolve(process.cwd(), "public/data/catalog-media.v1.auto.json.gz");

const bramma = "/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon";
const nukor = "/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Nukor/KuvaNukor";
const ayanga = "/Lotus/Weapons/Grineer/HeavyWeapons/GrnHeavyGrenadeLauncher";
const paracesis = "/Lotus/Weapons/Orokin/BallasSword/BallasSwordWeapon";
const codaHema = "/Lotus/Weapons/Infested/InfestedLich/LongGuns/CodaHema";
const tenetPlasmor = "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor";
const excalibur = "items:/Lotus/Powersuits/Excalibur/Excalibur";
const prime = "items:/Lotus/Powersuits/Excalibur/ExcaliburPrime";
const umbra = "items:/Lotus/Powersuits/Excalibur/ExcaliburUmbra";
const rhino = "items:/Lotus/Powersuits/Rhino/Rhino";
const mag = "items:/Lotus/Powersuits/Mag/Mag";
const banshee = "items:/Lotus/Powersuits/Banshee/Banshee";
const voidrig = "items:/Lotus/Powersuits/EntratiMech/NechroTech";
const uriel = "items:/Lotus/Powersuits/DemonFrame/DemonFrame";
const mausolon = "/Lotus/Weapons/Tenno/Archwing/Primary/ThanoTechArchLongGun/ThanoTechLongGun";
const vinquibus = "/Lotus/Weapons/Tenno/Bayonet/TnBayonetRifleWeapon";

function memoryStorage() {
    const entries = new Map<string, string>();
    return {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem(key: string, value: string) { entries.set(key, value); },
        removeItem(key: string) { entries.delete(key); },
    };
}

describe("Adversary Rank-40 workload", () => {
    it("uses canonical Kuva, Tenet, Coda and Paracesis records and excludes Necramechs", () => {
        const summary = buildAdversaryWorkloadSummary({}, {}, undefined);
        const paths = summary.allItems.map(({ catalogId }) => FULL_CATALOG.recordsById[catalogId].path);
        expect(paths).toHaveLength(OVERLEVEL_WEAPON_PATHS.size);
        expect(new Set(paths)).toEqual(OVERLEVEL_WEAPON_PATHS);
        expect(summary.allItems.map(({ catalogId }) => catalogId)).toEqual(expect.arrayContaining([
            `items:${bramma}`, tenetPlasmor, `items:${codaHema}`, `items:${paracesis}`,
        ]));
        expect(summary.allItems.some(({ catalogId }) => catalogId === voidrig)).toBe(false);
        expect(summary.pendingOverLevelItems).toEqual([]);
    });

    it("separates confirmed Rank 40, Rank 30, and owned unmastered without guessing Forma", () => {
        const summary = buildAdversaryWorkloadSummary({
            mastered: { [bramma]: true, [`items:${nukor}`]: true, [codaHema]: true },
            overLevelMastered: { [`items:${bramma}`]: true },
            xpByItem: { [paracesis]: 800_000, [`items:${ayanga}`]: 449_999 },
        }, { [`items:${nukor}`]: 1, [ayanga]: 1 }, [
            { slot: "secondary", itemType: nukor, polarized: 3 },
            { slot: "heavy", itemType: ayanga, polarized: 0 },
            { slot: "primary", itemType: codaHema, polarized: 7 },
            { slot: "melee", itemType: paracesis, slotPolarities: [{ slot: 0, polarity: "AP_ATTACK" }] },
        ]);
        expect(summary).toMatchObject({ mastered40Count: 1, mastered30Count: 3, rank30MayNeedFormaCount: 2 });
        expect(summary.remainingOverLevelXp).toBe((summary.totalOverLevel - 1) * 1_000);
        expect(summary.allItems.find(({ catalogId }) => catalogId === `items:${bramma}`)).toMatchObject({
            stage: "mastered-40", formaCount: undefined,
        });
        expect(summary.pendingOverLevelItems).toHaveLength(4);
        expect(summary.pendingOverLevelItems).toEqual(expect.arrayContaining([
            expect.objectContaining({ catalogId: `items:${nukor}`, stage: "mastered-30", formaCount: 3, remainingForma: 2 }),
            expect.objectContaining({ catalogId: `items:${codaHema}`, stage: "mastered-30", formaCount: 7, remainingForma: 0 }),
            expect.objectContaining({ catalogId: `items:${paracesis}`, stage: "mastered-30", formaCount: undefined, remainingForma: undefined }),
            expect.objectContaining({ catalogId: `items:${ayanga}`, stage: "owned-unmastered", formaCount: 0, remainingForma: 5 }),
        ]));
    });

    it("does not turn missing equipped data into an observed zero", () => {
        const { pendingOverLevelItems } = buildAdversaryWorkloadSummary({}, { [nukor]: 1 });
        expect(pendingOverLevelItems).toEqual([expect.objectContaining({
            catalogId: `items:${nukor}`,
            stage: "owned-unmastered",
            inventoryCount: 1,
            observedAtSnapshot: false,
            formaCount: undefined,
            remainingForma: undefined,
        })]);
    });

    it("keeps below-Rank-30 equipped snapshot observations in pending workload and distinguishes unrecorded vs recorded-zero inventory", () => {
        const unrecorded = buildAdversaryWorkloadSummary(
            { xpByItem: { [nukor]: 120_000 } },
            {},
            [{ slot: "secondary", itemType: nukor, polarized: 2 }],
        );
        expect(unrecorded.pendingOverLevelItems).toEqual([expect.objectContaining({
            catalogId: `items:${nukor}`,
            stage: "observed-equipped",
            inventoryCount: undefined,
            observedAtSnapshot: true,
            formaCount: 2,
            remainingForma: 3,
        })]);

        const recordedZero = buildAdversaryWorkloadSummary(
            {},
            { [`items:${nukor}`]: 0 },
            [{ slot: "secondary", itemType: nukor, polarized: 1 }],
        );
        expect(recordedZero.pendingOverLevelItems).toEqual([expect.objectContaining({
            catalogId: `items:${nukor}`,
            stage: "observed-equipped",
            inventoryCount: 0,
            observedAtSnapshot: true,
            formaCount: 1,
            remainingForma: 4,
        })]);
    });
});

describe("Helminth subsume checklist", () => {
    it("only lists playable base frames, not Prime, Umbra, Exalted, Necramech, or alternate-form records", () => {
        const excluded = [prime, umbra, voidrig, "items:/Lotus/Powersuits/Excalibur/DoomSword", "items:/Lotus/Powersuits/PowersuitAbilities/Helminth", "items:/Lotus/Powersuits/SiriusOrion/OrionSuit"];
        const ids = new Set(buildHelminthSubsumeSummary({}, {}, excluded).items.map(({ catalogId }) => catalogId));
        expect(ids).toContain(excalibur);
        expect(ids).toContain("items:/Lotus/Powersuits/SiriusOrion/SiriusSuit");
        for (const id of excluded) expect(ids).not.toContain(id);
    });

    it("requires tracked mastery and ownership and keeps checklist entries after ownership is gone", () => {
        const mastery = { mastered: { [excalibur]: true, [mag]: true } };
        const inventory = { [excalibur]: 1, [rhino]: 1 };
        const initial = buildHelminthSubsumeSummary(mastery, inventory, [banshee]);
        const statusById = new Map(initial.items.map((item) => [item.catalogId, item.status]));
        expect(statusById.get(excalibur)).toBe("ready-to-subsume");
        expect(statusById.get(rhino)).toBe("master-first");
        expect(statusById.get(mag)).toBe("not-owned");
        expect(statusById.get(banshee)).toBe("subsumed");

        const after = buildHelminthSubsumeSummary(mastery, { [rhino]: 1 }, [excalibur, banshee]);
        expect(after.items.find(({ catalogId }) => catalogId === excalibur)?.status).toBe("subsumed");
        expect(after.counts).toMatchObject({ subsumed: 2, "ready-to-subsume": 0, "master-first": 1 });
    });
});

it("aggregates saved objectives and flags multi-build weapons independently of ownership and mastery", () => {
    const coverage = buildSavedLoadoutCoverage([
        { name: "Viral", weaponUniqueName: bramma, weaponName: "Kuva Bramma", plannerConfig: { goal: "burst" } },
        { name: "Heat", weaponUniqueName: `items:${bramma}`, weaponName: "Kuva Bramma", plannerConfig: { goal: "burst" } },
        { name: "Scaling", weaponUniqueName: bramma, weaponName: "Kuva Bramma", plannerConfig: { goal: "scaling" } },
        { name: "Primer", weaponUniqueName: nukor, weaponName: "Kuva Nukor" },
    ], { [`items:${bramma}`]: 1 }, { overLevelMastered: { [bramma]: true }, mastered: { [nukor]: true } });
    expect(coverage).toMatchObject({ totalBuilds: 4, distinctWeapons: 2, multiBuildWeaponCount: 1 });
    expect(coverage.weapons[0]).toMatchObject({
        name: "Kuva Bramma", buildCount: 3, isMultiBuild: true, ownedCount: 1, isMastered: true,
        objectives: [{ label: "Burst", count: 2 }, { label: "Scaling", count: 1 }],
        buildNames: ["Viral", "Heat", "Scaling"],
    });
    expect(coverage.weapons[1]).toMatchObject({
        name: "Kuva Nukor", buildCount: 1, isMultiBuild: false, ownedCount: 0, isMastered: false,
        objectives: [{ label: "Objective not saved", count: 1 }],
    });
});

it("resolves Build Planner weapon variants to canonical equipment keys while retaining variant labels", () => {
    const coverage = buildSavedLoadoutCoverage(
        [
            { name: "Railjack", weaponUniqueName: mausolon, weaponName: "Mausolon (Archwing)", plannerConfig: { goal: "burst" } },
            { name: "Heavy Gunner", weaponUniqueName: `${mausolon}::Atmosphere`, weaponName: "Mausolon (Atmosphere)", plannerConfig: { goal: "scaling" } },
            { name: "Rifle Setup", weaponUniqueName: vinquibus, weaponName: "Vinquibus (Primary)", plannerConfig: { goal: "burst" } },
            { name: "Bayonet Setup", weaponUniqueName: `${vinquibus}::Melee`, weaponName: "Vinquibus (Melee)", plannerConfig: { goal: "meleeDps" } },
        ],
        { [`items:${mausolon}`]: 1, [`items:${vinquibus}`]: 2 },
        { mastered: { [`items:${mausolon}`]: true } },
    );

    expect(coverage).toMatchObject({ totalBuilds: 4, distinctWeapons: 2, multiBuildWeaponCount: 2 });
    const mausolonRow = coverage.weapons.find((w) => w.path === mausolon);
    expect(mausolonRow).toMatchObject({
        catalogId: `items:${mausolon}`,
        name: "Mausolon",
        buildCount: 2,
        isMultiBuild: true,
        ownedCount: 1,
        isMastered: true,
        builds: [
            { name: "Railjack", objective: "Burst", variantLabel: "Archwing" },
            { name: "Heavy Gunner", objective: "Scaling", variantLabel: "Atmosphere" },
        ],
        buildNames: ["Railjack (Archwing)", "Heavy Gunner (Atmosphere)"],
    });

    const vinquibusRow = coverage.weapons.find((w) => w.path === vinquibus);
    expect(vinquibusRow).toMatchObject({
        catalogId: `items:${vinquibus}`,
        name: "Vinquibus",
        buildCount: 2,
        isMultiBuild: true,
        ownedCount: 2,
        isMastered: false,
        builds: [
            { name: "Rifle Setup", objective: "Burst", variantLabel: "Primary" },
            { name: "Bayonet Setup", objective: "Melee DPS", variantLabel: "Melee" },
        ],
        buildNames: ["Rifle Setup (Primary)", "Bayonet Setup (Melee)"],
    });
});

describe("veteran spoiler protection", () => {
    beforeAll(() => {
        const raw = zlib.gunzipSync(fs.readFileSync(MANIFEST_PATH)).toString("utf8");
        seedCatalogMediaManifest(JSON.parse(raw));
    });

    it("conceals spoiler-gated weapons and Warframes until their exact quest prerequisite is completed without deleting saved checklist IDs", () => {
        const nukorConcealed = getVeteranSpoilerSafeCopy(`items:${nukor}`, "Kuva Nukor", "Weapon", {
            spoilerProtection: true,
            completedPrereqs: {},
        });
        expect(nukorConcealed).toMatchObject({ concealed: true, label: "Protected Weapon", prereqId: PR.WAR_WITHIN });

        const nukorRevealed = getVeteranSpoilerSafeCopy(`items:${nukor}`, "Kuva Nukor", "Weapon", {
            spoilerProtection: true,
            completedPrereqs: { [PR.WAR_WITHIN]: true },
        });
        expect(nukorRevealed).toMatchObject({ concealed: false, label: "Kuva Nukor" });

        const urielConcealed = getVeteranSpoilerSafeCopy(uriel, "Uriel", "Warframe", {
            spoilerProtection: true,
            completedPrereqs: {},
        });
        expect(urielConcealed).toMatchObject({ concealed: true, label: "Protected Warframe", prereqId: PR.THE_OLD_PEACE });

        const urielRevealed = getVeteranSpoilerSafeCopy(uriel, "Uriel", "Warframe", {
            spoilerProtection: true,
            completedPrereqs: { [PR.THE_OLD_PEACE]: true },
        });
        expect(urielRevealed).toMatchObject({ concealed: false, label: "Uriel" });

        const excaliburSafe = getVeteranSpoilerSafeCopy(excalibur, "Excalibur", "Warframe", {
            spoilerProtection: true,
            completedPrereqs: {},
        });
        expect(excaliburSafe).toMatchObject({ concealed: false, label: "Excalibur" });

        // Saved checklist entries for concealed Warframes remain intact in local storage.
        const storage = memoryStorage();
        const checklist = loadVeteranOverlayState(storage);
        checklist.subsumedWarframeIds = [uriel];
        checklist.shardNotesByWarframe = { [uriel]: "2x Tau Crimson" };
        expect(saveVeteranOverlayState(checklist, storage)).toBe(true);
        expect(loadVeteranOverlayState(storage)).toMatchObject({
            subsumedWarframeIds: [uriel],
            shardNotesByWarframe: { [uriel]: "2x Tau Crimson" },
        });
    });

    it("hides saved build names on concealed weapons at the rendered seam (e.g. shared build copies)", () => {
        const coverage = buildSavedLoadoutCoverage(
            [
                {
                    name: "Kuva Nukor Shared Copy",
                    weaponUniqueName: nukor,
                    weaponName: "Kuva Nukor",
                    plannerConfig: { goal: "burst" },
                },
            ],
            {},
            {},
        );

        const concealedHtml = renderToStaticMarkup(
            createElement(SavedBuildCoverageBody, {
                coverage,
                spoiler: { spoilerProtection: true, completedPrereqs: {} },
            }),
        );
        expect(concealedHtml).toContain("Protected Weapon");
        expect(concealedHtml).toContain("Spoiler-protected progression entry");
        expect(concealedHtml).not.toContain("Kuva Nukor");

        const revealedHtml = renderToStaticMarkup(
            createElement(SavedBuildCoverageBody, {
                coverage,
                spoiler: { spoilerProtection: true, completedPrereqs: { [PR.WAR_WITHIN]: true } },
            }),
        );
        expect(revealedHtml).toContain("Kuva Nukor");
        expect(revealedHtml).toContain("Kuva Nukor Shared Copy");
    });
});

describe("offline veteran checklist storage", () => {
    it("round-trips stock tiers and separate frame notes, exports manual data and resets only the checklist", () => {
        const storage = memoryStorage();
        storage.setItem("unrelated", "keep");
        const checklist = loadVeteranOverlayState(storage);
        checklist.subsumedWarframeIds = [rhino];
        checklist.archonShards.Crimson = { regular: 2, tauforged: 3 };
        checklist.archonShards.Topaz = { regular: 4, tauforged: 1 };
        checklist.shardNotesByWarframe = { [excalibur]: "Reserve two Crimson shards", [prime]: "Try four Topaz" };
        expect(saveVeteranOverlayState(checklist, storage)).toBe(true);
        const reloaded = loadVeteranOverlayState(storage);
        expect(reloaded).toEqual(checklist);
        expect(JSON.parse(exportVeteranOverlayJson(reloaded))).toEqual(checklist);
        expect(resetVeteranOverlayState(storage)).toBe(true);
        expect(storage.getItem(VETERAN_OVERLAY_STORAGE_KEY)).toBeNull();
        expect(storage.getItem("unrelated")).toBe("keep");
        const cleared = loadVeteranOverlayState(storage);
        expect(cleared).toMatchObject({ subsumedWarframeIds: [], shardNotesByWarframe: {}, archonShards: { Crimson: { regular: 0, tauforged: 0 } } });
    });

    it("recovers corrupt JSON and preserves valid entries from a malformed checklist", () => {
        const storage = memoryStorage();
        storage.setItem(VETERAN_OVERLAY_STORAGE_KEY, '{"version":1,');
        expect(JSON.parse(exportVeteranOverlayJson(loadVeteranOverlayState(storage)))).toMatchObject({
            version: 1, subsumedWarframeIds: [], archonShards: { Crimson: { regular: 0, tauforged: 0 } },
        });
        storage.setItem(VETERAN_OVERLAY_STORAGE_KEY, JSON.stringify({
            version: 1,
            subsumedWarframeIds: [prime, rhino, rhino, undefined, "not-a-catalog-id"],
            archonShards: { Crimson: { regular: -2, tauforged: 7 }, Amber: { regular: 1.5 }, Azure: 12 },
            shardNotesByWarframe: { [prime]: "x".repeat(SHARD_NOTE_MAX_LENGTH + 1), [rhino]: 123, [voidrig]: "invalid" },
        }));
        const restored = loadVeteranOverlayState(storage);
        expect(restored.subsumedWarframeIds).toEqual([rhino]);
        expect(restored.archonShards).toMatchObject({
            Crimson: { regular: 0, tauforged: 7 }, Amber: { regular: 0, tauforged: 0 }, Azure: { regular: 0, tauforged: 0 },
        });
        expect(restored.shardNotesByWarframe).toEqual({ [prime]: "x".repeat(SHARD_NOTE_MAX_LENGTH) });
    });

    it("lets guests use an empty checklist when browser storage is blocked and reports failed saves and resets", () => {
        function blocked(): never { throw new Error("Storage is unavailable"); }
        const storage = { getItem: blocked, setItem: blocked, removeItem: blocked };
        const state = loadVeteranOverlayState(storage);
        expect(state.subsumedWarframeIds).toEqual([]);
        expect(saveVeteranOverlayState(state, storage)).toBe(false);
        expect(resetVeteranOverlayState(storage)).toBe(false);
    });
});
