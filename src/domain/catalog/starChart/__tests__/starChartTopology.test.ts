import { describe, expect, it } from "vitest";
import { isStarChartDisplayNode } from "../../../logic/starChartProgression";
import { STAR_CHART_NODES, STAR_CHART_SOURCE_ID_TO_NODE_ID } from "../nodes";
import { PLANET_ENTRY_NODE_IDS } from "../exportRegions";
import { FORNAX_ROUTES, getFornaxRotation } from "../fornaxRotation";
import { STAR_CHART_PLANETS } from "../planets";
import { STAR_CHART_NODE_TOPOLOGY, deriveStarChartNodeLockState } from "../starChartTopology";

const ORIGIN_AND_PROXIMA_BODIES = [
    "planet:earth",
    "planet:venus",
    "planet:mercury",
    "planet:mars",
    "planet:deimos",
    "planet:phobos",
    "planet:ceres",
    "planet:jupiter",
    "planet:europa",
    "planet:saturn",
    "planet:uranus",
    "planet:neptune",
    "planet:pluto",
    "planet:eris",
    "planet:sedna",
    "region:lua",
    "region:kuva_fortress",
    "region:void",
    "region:zariman",
    "region:earth_proxima",
    "region:venus_proxima",
    "region:saturn_proxima",
    "region:neptune_proxima",
    "region:pluto_proxima",
    "region:veil_proxima",
    "region:uranus_proxima",
] as const;

describe("STAR_CHART_NODE_TOPOLOGY integrity", () => {
    const nodeById = new Map(STAR_CHART_NODES.map((node) => [node.id, node]));

    it("references only valid STAR_CHART_NODES with in-bounds coordinates and valid same-planet edges", () => {
        const entries = Object.entries(STAR_CHART_NODE_TOPOLOGY);
        expect(entries.length).toBeGreaterThanOrEqual(250);

        for (const [nodeId, topo] of entries) {
            const node = nodeById.get(nodeId);
            expect(node, `Topology key ${nodeId} must exist in STAR_CHART_NODES`).toBeDefined();
            expect(Number.isFinite(topo.pos.x)).toBe(true);
            expect(Number.isFinite(topo.pos.y)).toBe(true);
            expect(Math.abs(topo.pos.x)).toBeLessThanOrEqual(1);
            expect(Math.abs(topo.pos.y)).toBeLessThanOrEqual(1);

            for (const targetId of topo.edges) {
                expect(targetId, `Self-loop on ${nodeId}`).not.toBe(nodeId);
                const target = nodeById.get(targetId);
                expect(target, `Edge target ${targetId} from ${nodeId} must exist`).toBeDefined();
                expect(
                    target?.planetId,
                    `Edge ${nodeId} (${node?.planetId}) -> ${targetId} (${target?.planetId}) must stay on same planet`,
                ).toBe(node?.planetId);
            }
        }
    });

    it("provides connected progression-oriented layouts for all 19 Origin System bodies and 7 Proxima regions", () => {
        for (const planetId of ORIGIN_AND_PROXIMA_BODIES) {
            const planetNodes = STAR_CHART_NODES.filter((n) => n.planetId === planetId);
            const positioned = planetNodes.filter((n) => Boolean(n.pos));
            const connected = planetNodes.filter((n) => Array.isArray(n.edges) && n.edges.length > 0);
            const minimumPositioned = planetId === "region:uranus_proxima" ? 3 : 5;
            const minimumConnected = planetId === "region:uranus_proxima"
                ? 0
                : planetId === "region:zariman" ? 1 : 4;
            expect(positioned.length, `${planetId} should have positioned nodes`).toBeGreaterThanOrEqual(minimumPositioned);
            expect(connected.length, `${planetId} should have connected mission-chain edges`).toBeGreaterThanOrEqual(minimumConnected);
        }
    });

    it.each([
        ["2026-12-15T01:59:59.999Z", "A", "2026-12-15T02:00:00.000Z"],
        ["2026-12-15T02:00:00.000Z", "B", "2026-12-15T04:00:00.000Z"],
        ["2026-12-31T23:59:59.999Z", "B", "2027-01-01T00:00:00.000Z"],
        ["2027-01-01T00:00:00.000Z", "A", "2027-01-01T02:00:00.000Z"],
    ])("starts the correct Fornax rotation at %s", (now, activeSet, nextAt) => {
        expect(getFornaxRotation(Date.parse(now))).toEqual({ activeSet, nextAt: Date.parse(nextAt) });
    });

    it("maps each Fornax tag to a distinct direction and rotation, without merging completion with rewards", () => {
        const fornax = STAR_CHART_NODES.filter((node) => node.planetId === "region:tau_fornax");
        const hubs = fornax.filter((node) => node.nodeType === "hub");
        expect(Object.fromEntries(hubs.map((node) => [node.sourceUniqueName, node.id]))).toEqual({
            FornaxCasinoHub: "node:hub/fornax/lastbloom-lounge",
            FornaxDocksHub1: "node:hub/fornax/manifold-90-bf",
            FornaxJunkyardHub2: "node:hub/fornax/elder-rustgarden",
        });
        const missions = fornax.filter((node) => node.nodeType !== "hub");
        expect(missions).toHaveLength(12);
        expect(Object.fromEntries(missions.map((node) => {
            const route = FORNAX_ROUTES[node.id];
            const from = nodeById.get(route.fromHubId)?.name;
            const to = nodeById.get(route.toHubId)?.name;
            return [node.sourceUniqueName, [route.set, from, to, node.missionType, node.masteryExp, route.rewardNodeId]];
        }))).toEqual({
            TauNode102: ["A", "Lastbloom Lounge", "Manifold 90-BF", "Assassination", 250, "node:mr/fornax/assassination"],
            TauNode104: ["A", "Lastbloom Lounge", "Manifold 90-BF", "Void Cascade", 150, "node:mr/fornax/void-cascade"],
            TauNode112: ["A", "Lastbloom Lounge", "Elder Rustgarden", "Mayhem", 150, "node:mr/fornax/mayhem"],
            TauNode124: ["A", "Lastbloom Lounge", "Elder Rustgarden", "Survival", 150, "node:mr/fornax/survival"],
            TauNode122: ["A", "Manifold 90-BF", "Lastbloom Lounge", "Spy", 150, "node:mr/fornax/spy"],
            TauNode120: ["A", "Manifold 90-BF", "Elder Rustgarden", "Racket", 150, "node:mr/fornax/racket"],
            TauNode103: ["B", "Elder Rustgarden", "Manifold 90-BF", "Assassination", 0, "node:mr/fornax/assassination"],
            TauNode105: ["B", "Elder Rustgarden", "Manifold 90-BF", "Void Cascade", 0, "node:mr/fornax/void-cascade"],
            TauNode113: ["B", "Manifold 90-BF", "Lastbloom Lounge", "Mayhem", 0, "node:mr/fornax/mayhem"],
            TauNode125: ["B", "Manifold 90-BF", "Elder Rustgarden", "Survival", 0, "node:mr/fornax/survival"],
            TauNode123: ["B", "Elder Rustgarden", "Lastbloom Lounge", "Spy", 0, "node:mr/fornax/spy"],
            TauNode121: ["B", "Elder Rustgarden", "Lastbloom Lounge", "Racket", 0, "node:mr/fornax/racket"],
        });
        expect(STAR_CHART_SOURCE_ID_TO_NODE_ID.TauNode102).toBe("node:mr/fornax/assassination");
        expect(STAR_CHART_SOURCE_ID_TO_NODE_ID.TauNode103).toBe("node:fornax/elder-rustgarden-to-manifold-90-bf-assassination");
        expect(fornax.flatMap((node) => node.edges)).toEqual([]);
        expect(fornax.reduce((xp, node) => xp + (node.masteryExp ?? 0), 0)).toBe(1_000);
    });

    it("opens both Oasis and Ooid after Olivine, and requires all five preceding missions for Garnet", () => {
        const perita = STAR_CHART_NODES.filter((node) => node.planetId === "region:tau_perita");
        const olivine = "node:mr/perita/olivine";
        const ooid = "node:mr/perita/ooid";
        const coral = "node:mr/perita/coral";
        const silica = "node:mr/perita/silica";
        const basalt = "node:mr/perita/basalt";
        const garnet = "node:mr/perita/garnet";
        const oasis = "node:hub/perita/world-seeder-oasis";
        const entries = PLANET_ENTRY_NODE_IDS["region:tau_perita"];
        expect(STAR_CHART_SOURCE_ID_TO_NODE_ID.PeritaHub).toBe(oasis);
        expect(nodeById.get(olivine)?.edges).toEqual([oasis, ooid]);
        expect(deriveStarChartNodeLockState(perita, {}, entries)).toEqual({
            [olivine]: false, [oasis]: true, [ooid]: true, [coral]: true, [silica]: true, [basalt]: true, [garnet]: true,
        });
        expect(deriveStarChartNodeLockState(perita, { [olivine]: true }, entries)).toMatchObject({
            [oasis]: false, [ooid]: false, [coral]: true,
        });
        const preceding = { [olivine]: true, [ooid]: true, [coral]: true, [silica]: true, [basalt]: true };
        expect(deriveStarChartNodeLockState(perita, { ...preceding, [coral]: false }, entries)[garnet]).toBe(true);
        expect(deriveStarChartNodeLockState(perita, preceding, entries)[garnet]).toBe(false);
        expect(perita.reduce((xp, node) => xp + (node.masteryExp ?? 0), 0)).toBe(1_000);
        expect(nodeById.get(garnet)?.masteryExp).toBe(250);
    });

    it("keeps Tau routes, activity variants and hubs out of the 27,569 Origin mastery pool", () => {
        const tracked = STAR_CHART_NODES.filter((node) => node.isTrackedForCompletion && isStarChartDisplayNode(node));
        expect(tracked.some((node) => node.planetId.startsWith("region:tau_") || node.nodeType === "hub")).toBe(false);
        expect(tracked.reduce((xp, node) => xp + (node.masteryExp ?? 0), 0)).toBe(27_569);
    });

    it.each([
        ["SolNode850", "legacyte-harvest", "Köbinn West", "Legacyte Harvest"],
        ["SolNode851", "hell-scrub-scaldra", "Mischta Ramparts", "Hell-Scrub"],
        ["SolNode852", "hell-scrub-techrot", "Old Konderuk", "Hell-Scrub"],
        ["SolNode853", "exterminate-scaldra", "Mausoleum East", "Exterminate"],
        ["SolNode854", "exterminate-techrot", "Rhu Manor", "Exterminate"],
        ["SolNode855", "faceoff-squad-vs-squad", "Lower Vehrvod", "Faceoff (Single Squad)"],
        ["SolNode856", "assassinate-h-09-tank", "Victory Plaza", "Assassination"],
        ["SolNode857", "faceoff-single-squad", "Vehrvod District", "Faceoff (Squad vs. Squad)"],
        ["SolNode858", "solstice-square", "Solstice Square", "Stage Defense"],
    ])("resolves %s without renaming the historical 1999 source ID", (tag, token, name, missionType) => {
        const id = `node:mr/hollvania/${token}`;
        expect(STAR_CHART_SOURCE_ID_TO_NODE_ID[tag]).toBe(id);
        expect(nodeById.get(id)).toMatchObject({ name, missionType, tileset: "Höllvania" });
    });

    it("keeps mode aliases and cached reward joins separate from 1999 district labels", () => {
        expect(STAR_CHART_SOURCE_ID_TO_NODE_ID["1999Hub"]).toBe("node:hub/hollvania/central-mall");
        expect(nodeById.get("node:mr/hollvania/faceoff-squad-vs-squad")).toMatchObject({
            sourceName: "Faceoff: Squad VS Squad", sourceMissionType: "Faceoff",
        });
        expect(nodeById.get("node:mr/hollvania/solstice-square")?.sourceMissionType).toBe("Defense");
        expect(nodeById.get("node:mr/hollvania/exterminate-techrot")?.sourceName).toBe("Exterminate: Techrot");
        const cache = nodeById.get("node:mr/hollvania/exterminate-techrot-(caches)");
        expect(cache?.name).toBe("Rhu Manor (Caches)");
        expect(cache?.sourceUniqueName).toBeUndefined();
    });

    it.each([
        ["SolNode250", "recall-hunhullus", "The Perita Rebellion", 65, 70],
        ["SolNode251", "recall-dactolyst", "The Perita Rebellion", 65, 70],
        ["SolNode252", "recall-vanguard", "The Perita Rebellion", 65, 70],
        ["SolNode253", "descend", "The Descendia", 65, 65],
        ["SolNode254", "descend-from-maries-sanctuary", "The Descendia", 72, 72],
        ["SolNode255", "descend-from-lyons-sanctuary", "The Descendia", 79, 79],
        ["SolNode256", "roathes-oblivion", "The Descendia", 86, 86],
        ["SolNode257", "the-guilty", "The Guilty", 165, 170],
    ] as const)("uses the exact Dark Refractory identity and base band for %s", (tag, token, missionType, minEnemyLevel, maxEnemyLevel) => {
        const id = `node:mr/dark-refractory-deimos/${token}`;
        expect(STAR_CHART_SOURCE_ID_TO_NODE_ID[tag]).toBe(id);
        expect(nodeById.get(id)).toMatchObject({ missionType, minEnemyLevel, maxEnemyLevel, edges: [] });
    });

    it("resolves standalone Sanctuary selections while retaining the export's hidden flag", () => {
        expect(nodeById.get(STAR_CHART_SOURCE_ID_TO_NODE_ID.SolNode801)).toMatchObject({
            name: "Sanctuary Onslaught", missionType: "Sanctuary Onslaught", minEnemyLevel: 20, maxEnemyLevel: 30, isHiddenNode: true,
        });
        expect(nodeById.get(STAR_CHART_SOURCE_ID_TO_NODE_ID.SolNode802)).toMatchObject({
            name: "Elite Sanctuary Onslaught", missionType: "Elite Sanctuary Onslaught", sourceMissionType: "Sanctuary Onslaught",
            minEnemyLevel: 60, maxEnemyLevel: 70, isHiddenNode: true,
        });
    });

    it("gives selectable locations app-only IDs without stealing game tags or surfacing Duviri reward rows", () => {
        expect(STAR_CHART_PLANETS.find((planet) => planet.id === "region:tau_natahgasa")?.selectable).toBe(true);
        expect(nodeById.get("node:hub/tau/natahgasa")).toMatchObject({ planetId: "region:tau_natahgasa", nodeType: "hub" });
        expect(nodeById.get("node:hub/tau/natahgasa")?.sourceUniqueName).toBeUndefined();
        expect(nodeById.get("node:hub/earth/yuvan-peak")).toMatchObject({ planetId: "planet:earth", nodeType: "hub" });
        expect(nodeById.get("node:hub/earth/yuvan-peak")?.sourceUniqueName).toBeUndefined();
        expect(nodeById.get("node:duviri/isleweaver")?.sourceUniqueName).toBeUndefined();
        expect(STAR_CHART_SOURCE_ID_TO_NODE_ID.SolNode236).toBe("node:duviri/experience");
        expect(STAR_CHART_NODES.filter((node) => node.planetId === "region:duviri" && isStarChartDisplayNode(node))
            .map((node) => node.id).sort()).toEqual([
            "node:duviri/experience", "node:duviri/isleweaver", "node:duviri/lone_story", "node:mr/duviri/the-circuit",
        ]);
    });

    it.each([
        ["region:tau_fornax", 15], ["region:tau_perita", 7], ["region:tau_natahgasa", 1], ["region:duviri", 4],
        ["region:hollvania", 10], ["region:dark_refractory_deimos", 9], ["region:sanctuary", 2],
    ] as const)("places every chart selection on %s at distinct in-bounds points", (id, count) => {
        const positioned = STAR_CHART_NODES.filter((node) => node.planetId === id && node.pos);
        expect(positioned).toHaveLength(count);
        for (const [i, node] of positioned.entries()) {
            const { x, y } = node.pos!;
            expect(Math.hypot(x, y), node.id).toBeLessThanOrEqual(1);
            for (let j = 0; j < i; j++) {
                const other = positioned[j];
                expect(Math.hypot(x - other.pos!.x, y - other.pos!.y), `${node.id} vs ${other.id}`).toBeGreaterThan(0.20);
            }
        }
    });

    it("derives node locks from topology adjacency and completion while keeping entry nodes open", () => {
        const sample = [
            { id: "a", edges: ["b"] },
            { id: "b", edges: ["c"] },
            { id: "c", edges: [] },
        ];

        expect(deriveStarChartNodeLockState(sample, {})).toEqual({
            a: false,
            b: true,
            c: true,
        });

        expect(deriveStarChartNodeLockState(sample, { a: true })).toEqual({
            a: false,
            b: false,
            c: true,
        });

        expect(deriveStarChartNodeLockState(sample, { c: true })).toEqual({
            a: false,
            b: false,
            c: false,
        });

        const noTopology = [
            { id: "x", edges: [] },
            { id: "y", edges: [] },
        ];
        expect(deriveStarChartNodeLockState(noTopology, {})).toEqual({
            x: false,
            y: false,
        });
    });

    it("keeps DE standalone Uranus Proxima entries unlocked", () => {
        const uranusProxima = STAR_CHART_NODES.filter((n) => n.planetId === "region:uranus_proxima");
        expect(uranusProxima).toHaveLength(3);
        expect(deriveStarChartNodeLockState(uranusProxima, {})).toEqual({
            "node:mr/uranus-proxima/the-kuva-wytch": false,
            "node:mr/uranus-proxima/scorias-angel": false,
            "node:hub/uranus-proxima/pontis-tower": false,
        });
    });

    it("enforces >= 0.20 unit-disk spacing, authoritative Junction placement, and entry-driven locks", () => {
        for (const planetId of ORIGIN_AND_PROXIMA_BODIES) {
            const positioned = STAR_CHART_NODES.filter((n) => n.planetId === planetId && Boolean(n.pos) && !n.isHiddenNode);
            for (let i = 0; i < positioned.length; i++) {
                for (let j = i + 1; j < positioned.length; j++) {
                    const p1 = positioned[i]!.pos!;
                    const p2 = positioned[j]!.pos!;
                    const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
                    expect(dist, `${planetId}: ${positioned[i]!.id} vs ${positioned[j]!.id}`).toBeGreaterThanOrEqual(0.20);
                }
            }
        }

        expect(nodeById.get("node:junction_europa_saturn")?.planetId).toBe("planet:jupiter");
        expect(nodeById.get("node:junction_europa_saturn")?.name).toBe("Saturn Junction");
        expect(nodeById.get("node:junction_ceres_jupiter")?.planetId).toBe("planet:deimos");
        expect(nodeById.get("node:hub/deimos/sanctum-anatomica")?.planetId).toBe("planet:deimos");
        expect(nodeById.get("node:hub/hollvania/central-mall")?.planetId).toBe("region:hollvania");

        const earth = STAR_CHART_NODES.filter((n) => n.planetId === "planet:earth" && Boolean(STAR_CHART_NODE_TOPOLOGY[n.id]));
        const earthLocks = deriveStarChartNodeLockState(earth, {}, PLANET_ENTRY_NODE_IDS["planet:earth"]);
        expect(earthLocks["node:mr/earth/e-prime"]).toBe(false);
        expect(earthLocks["node:hub/earth/strata-relay"]).toBe(false);
        expect(earthLocks["node:hub/earth/iron-wake"]).toBe(false);
        expect(earthLocks["node:mr/earth/mariana"]).toBe(true);
    });
});
