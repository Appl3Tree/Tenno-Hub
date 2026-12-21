import { describe, expect, it } from "vitest";
import { STAR_CHART_NODES } from "../nodes";
import { PLANET_ENTRY_NODE_IDS } from "../exportRegions";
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

    it("retains Tau positioned nodes and Duviri + Hollvania region catalogs", () => {
        const fornax = STAR_CHART_NODES.filter((n) => n.planetId === "region:tau_fornax" && Boolean(n.pos));
        const perita = STAR_CHART_NODES.filter((n) => n.planetId === "region:tau_perita" && Boolean(n.pos));
        const duviri = STAR_CHART_NODES.filter((n) => n.planetId === "region:duviri");
        const hollvania = STAR_CHART_NODES.filter((n) => n.planetId === "region:hollvania");

        expect(fornax.length).toBeGreaterThanOrEqual(6);
        expect(perita.length).toBeGreaterThanOrEqual(6);
        expect(duviri.length).toBeGreaterThanOrEqual(3);
        expect(hollvania.length).toBeGreaterThanOrEqual(8);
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
