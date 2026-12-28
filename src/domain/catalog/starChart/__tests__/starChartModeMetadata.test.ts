import { describe, expect, it } from "vitest";
import { SOURCE_INDEX } from "../../../../catalog/sources/sourceCatalog";
import { PR } from "../../../ids/prereqIds";
import { normalizeSourceId } from "../../../ids/sourceIds";
import { SY } from "../../../ids/syndicateIds";
import { getActivityOwnableRewardIds } from "../../../../pages/starChart/starChartRewardLoot";
import { STAR_CHART_DATA } from "..";
import {
    getSanctuaryOnslaughtRotation, getStarChartActivitiesForLocation,
    isEliteSanctuaryLoadoutEligible, isStarChartActivityVisible, STAR_CHART_ACTIVITIES,
    type StarChartActivity,
} from "../starChartModeMetadata";

function activity(id: StarChartActivity["id"]): StarChartActivity {
    const row = STAR_CHART_ACTIVITIES.find(candidate => candidate.id === id);
    if (!row) throw new Error(`Missing activity ${id}`);
    return row;
}

const TAU_COMPLETED = {
    [PR.TAU_PROLOGUE_LUA]: true, [PR.TAU_PROLOGUE_VESSEL]: true,
    [PR.TAU_PROLOGUE_ERIS_MORTEM]: true, [PR.TAU_QUEST]: true,
};

describe("activity routes", () => {
    it("leaves no dead navigation targets or acquisition links", () => {
        const planets = new Set(STAR_CHART_DATA.planets.map(planet => planet.id));
        const nodes = new Set(STAR_CHART_DATA.nodes.map(node => node.id));
        const broken: string[] = [];
        for (const row of STAR_CHART_ACTIVITIES) {
            for (const id of row.hostPlanetIds) if (!planets.has(id)) broken.push(`${row.id} → ${id}`);
            for (const id of row.hostNodeIds ?? []) if (!nodes.has(id)) broken.push(`${row.id} → ${id}`);
            if (row.nodeId && !nodes.has(row.nodeId)) broken.push(`${row.id} → ${row.nodeId}`);
            for (const access of row.access) {
                for (const condition of access.conditions ?? []) {
                    if (condition.type === "node_complete" && !nodes.has(condition.nodeId)) broken.push(`${row.id} → ${condition.nodeId}`);
                }
            }
            for (const id of row.sourceIds) if (!SOURCE_INDEX[normalizeSourceId(id)]) broken.push(`${row.id} → ${id}`);
        }
        expect(broken).toEqual([]);
    });

    it("distinguishes preview launch from quest-gated vendor progress", () => {
        const preview = activity("activity:descendia").access.find(route => route.kind === "mission-preview");
        expect(preview?.prereqIds).toEqual([PR.THE_TEACHER]);
        expect(preview?.conditions).toBeUndefined(); // MR10 gates public matchmaking, not every preview launch.
        expect(preview?.note).toContain("not publicly matchmake");
        expect(activity("activity:perita-rebellion").access.some(route => route.kind === "mission-preview")).toBe(true);
        expect(activity("activity:la-cathedrale").access).toEqual([
            expect.objectContaining({ kind: "vendor", prereqIds: [PR.THE_OLD_PEACE] }),
        ]);
        expect(activity("activity:the-guilty").access.every(route => route.kind !== "mission-preview")).toBe(true);
    });

    it("separates the Heist board's Old Mate gate from a Deck 12 summon", () => {
        const [board, walkIn] = activity("activity:exploiter-orb").access;
        expect(board?.prereqIds).toContain(PR.SYNDICATE_SOLARIS_RANK5);
        expect(walkIn?.prereqIds).toEqual([PR.HUB_FORTUNA]);
        expect(walkIn?.note).toContain("Thermia");
    });

    it("does not turn the Conclave queue or rotating Fissures into completion nodes", () => {
        expect(activity("activity:conclave").nodeId).toBeUndefined();
        expect(activity("activity:conclave").hostNodeIds?.some(id => id.includes("annihilation") || id.includes("lunaro"))).toBe(false);
        expect(activity("activity:tau-omnia-fissures").nodeId).toBeUndefined();
        expect(activity("activity:tau-omnia-fissures").hostNodeIds).toContain("node:mr/perita/coral");
    });

    it("links both Icebind and Classroom Supplies to Earth without requiring Elite for the shop", () => {
        const unlocked = { [PR.ANGELS_ZARIMAN]: true, [PR.WHISPERS_WALL]: true };
        const peak = getStarChartActivitiesForLocation("planet:earth", "node:hub/earth/yuvan-peak", unlocked);
        expect(peak.map(row => row.id)).toEqual(expect.arrayContaining(["activity:the-icebind", "activity:melica-classroom-supplies"]));
        expect(getStarChartActivitiesForLocation("region:zariman", "node:hub/zariman/chrysalith", unlocked)).not.toContain(activity("activity:the-icebind"));
        expect(activity("activity:the-icebind").access.map(route => route.prereqIds)).toEqual([
            [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL, PR.SYNDICATE_CAVIA_RANK5],
            [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL, PR.SYNDICATE_HEX_RANK5],
        ]);
        expect(activity("activity:melica-classroom-supplies").access[0]?.prereqIds).toEqual([PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL]);
    });

    it("resolves the relevant Fornax board without listing the neighboring hub's rewards", () => {
        const casino = getStarChartActivitiesForLocation("region:tau_fornax", "node:hub/fornax/lastbloom-lounge", TAU_COMPLETED);
        expect(casino).toContain(activity("activity:fornax-lastbloom-bounties"));
        expect(casino).not.toContain(activity("activity:fornax-manifold-bounties"));
        expect(casino).not.toContain(activity("activity:fornax-rustgarden-bounties"));
        expect(activity("activity:world-seeder-oasis").sourceIds).toContain("data:vendor/tau/catulast/aya");
        expect(activity("activity:natahgasa").access[0]?.conditions).toContainEqual({ type: "syndicate_rank", syndicateId: SY.FORNAX_ALLIANCE, rank: 5 });
        expect(activity("activity:natahgasa").sourceIds).not.toContain("data:vendor/tau/praghasa");
    });

    it("shows each Fornax board's bounty resources and Helamek's wares only at Elder Rustgarden", () => {
        const resources = "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResource";
        const helamekOffer = "items:/Lotus/Types/Items/Emotes/PlatFlipEmote";
        const boards = ["activity:fornax-lastbloom-bounties", "activity:fornax-manifold-bounties", "activity:fornax-rustgarden-bounties"] as const;
        const rewardIds = ["LastbloomSignet", "UniversalAmniotika", "HydraulysticFluid"].map(name => `${resources}${name}`);
        for (const [index, id] of boards.entries()) {
            const rewards = getActivityOwnableRewardIds(activity(id).sourceIds, false);
            expect(rewards.filter(r => rewardIds.includes(r))).toEqual([rewardIds[index]]);
            expect(rewards.filter(r => r === helamekOffer)).toEqual(index === 2 ? [helamekOffer] : []);
        }
    });

    it("requires all earlier Perita missions for Garnet, not just access to the Oasis", () => {
        expect(activity("activity:ancient-thumper").access[0]?.conditions?.map(condition =>
            condition.type === "node_complete" ? condition.nodeId : condition.type)).toEqual([
            "node:mr/perita/olivine", "node:mr/perita/ooid", "node:mr/perita/coral", "node:mr/perita/silica", "node:mr/perita/basalt",
        ]);
        expect(activity("activity:world-seeder-oasis").access[0]?.conditions).toBeUndefined();
    });

    it("conceals names and destinations before the relevant story gates", () => {
        const lastbloom = activity("activity:fornax-lastbloom-bounties");
        expect(isStarChartActivityVisible(lastbloom, { [PR.TAU_QUEST]: true })).toBe(false);
        expect(getStarChartActivitiesForLocation("region:tau_fornax", "node:hub/fornax/lastbloom-lounge", {})).toEqual([]);
        expect(isStarChartActivityVisible(lastbloom, TAU_COMPLETED)).toBe(true);
        expect(isStarChartActivityVisible(lastbloom, {}, false)).toBe(true);
        const duviri = { [PR.DUVIRI_PARADOX]: true, [PR.JUNCTION_SATURN_URANUS]: true };
        expect(isStarChartActivityVisible(activity("activity:the-circuit"), duviri)).toBe(true);
        expect(isStarChartActivityVisible(activity("activity:isleweaver"), duviri)).toBe(false);
        expect(isStarChartActivityVisible(activity("activity:isleweaver"), { ...duviri, [PR.THE_HEX]: true })).toBe(true);
    });
});

describe("Sanctuary Onslaught rules", () => {
    it("gates ESO by the equipped frame and permits only the MR30+ Forma exception", () => {
        expect(isEliteSanctuaryLoadoutEligible(30, 5, 0)).toBe(true);
        expect(isEliteSanctuaryLoadoutEligible(29, 29, 1)).toBe(false);
        expect(isEliteSanctuaryLoadoutEligible(29, 30, 0)).toBe(false);
        expect(isEliteSanctuaryLoadoutEligible(0, 30, 1)).toBe(true);
        expect(isEliteSanctuaryLoadoutEligible(0, 31, 1)).toBe(true);
        expect(activity("activity:sanctuary-onslaught").access[0]?.prereqIds).toEqual([PR.NEW_STRANGE]);
        expect(activity("activity:elite-sanctuary-onslaught").access[0]?.prereqIds).toEqual([PR.NEW_STRANGE, PR.SYSTEM_RANK30_WARFRAME]);
    });

    it("does not award a rotation at zone zero or between checkpoints", () => {
        expect([0, 1, 2, 4, 6, 7, 8, 10, 14, 16].map(getSanctuaryOnslaughtRotation)).toEqual([
            undefined, undefined, "A", "A", "B", undefined, "C", "A", "B", "C",
        ]);
    });
});
