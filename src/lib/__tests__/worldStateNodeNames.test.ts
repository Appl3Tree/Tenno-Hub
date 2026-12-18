import { afterEach, describe, expect, it, vi } from "vitest";
import chartNodes from "../../../external/warframe-items/raw/Node.json";
import worldStateNodes from "../../../external/warframestat-api/solNodes.json";
import generatedNames from "../../data/_generated/world-state-node-names.auto.json";
import { PR } from "../../domain/ids/prereqIds";
import { getWorldStateAlertRegion, getWorldStateNodeRegion, normalizeWorldStateNodeFields, prepareWorldStateNodeNames, resolveWorldStateFaction, resolveWorldStateNode } from "../worldStateNodeNames";
import { filterWorldStateNodeContent, getVisibleWorldStateAlerts } from "../worldStateVisibility";
import type { WorldStateAlert, WorldStateData } from "../worldStateCache";

const alert = (node: string): WorldStateAlert => ({
    id: node, node: resolveWorldStateNode(node), nodeRegion: getWorldStateNodeRegion(node),
    description: "", activation: "", expiry: "", missionType: "Survival", faction: "",
    reward: "", credits: 0, items: [],
});

describe("world-state node identities", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("resolves the Fornax alert and distinguishes Tau locations", () => {
        expect(resolveWorldStateNode("TauNode124")).toBe("Survival (Fornax)");
        expect(resolveWorldStateFaction("FC_TAU_SENTIENT", "TauNode124")).toBe("Fornax Drowners");
        expect(resolveWorldStateNode("TauNode153")).toBe("Garnet (Perita)");
        expect(resolveWorldStateNode("SolNode16")).toBe("Augustus (Mars)");
        expect(resolveWorldStateNode("SolNode26")).toBe("Lith (Earth)");
        expect(resolveWorldStateNode("UnknownNode999")).toBe("Unknown node (UnknownNode999)");
        expect(resolveWorldStateNode("Cambria (Earth)", "SolNode79")).toBe("Cambria (Earth)");
        expect(resolveWorldStateNode("", "TauNode124")).toBe("Survival (Fornax)");
    });

    it("covers every named upstream identity, including hubs, events and Railjack", () => {
        const names: Record<string, string> = generatedNames;
        for (const [id, entry] of Object.entries(worldStateNodes)) {
            if (id !== "SolNode0") expect(names[id], id).toBeTruthy();
            expect(entry.value, id).toBeTruthy();
        }
        for (const node of chartNodes) {
            const system = node.systemName === "FORNAX" ? "Fornax" : node.systemName;
            expect(names[node.uniqueName], node.uniqueName).toBe(`${node.name} (${system})`);
        }
        expect(resolveWorldStateNode("CrewBattleNode530")).toBe("Kasio's Rest (Saturn)");
        expect(resolveWorldStateNode("SettlementNode1")).toBe("Roche (Phobos)");
        expect(resolveWorldStateNode("ClanNode18")).toBe("Akkad (Eris Mortem)");
    });

    it("normalizes nested mission fields and refreshes newly introduced IDs", async () => {
        const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("warframe-items")
            ? [{ uniqueName: "TauNode9999", name: "New Mission", systemName: "FORNAX" }]
            : { TauNode9999: { value: "Old Label (Fornax)" } })));
        vi.stubGlobal("fetch", fetchMock);
        const payload = { alerts: [{ mission: { node: "TauNode9999" } }], missions: { nodes: ["SolNode26", "CrewBattleNode530"] } };
        await prepareWorldStateNodeNames(payload);
        normalizeWorldStateNodeFields(payload);
        expect(payload).toEqual({ alerts: [{ mission: { node: "New Mission (Fornax)" } }], missions: { nodes: ["Lith (Earth)", "Kasio's Rest (Saturn)"] } });
        expect(getWorldStateNodeRegion("TauNode9999")).toBe("tau");
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("keeps Tau and Duviri alerts hidden until their chart prerequisites are complete", () => {
        const alerts = [alert("TauNode124"), alert("SolNode236"), alert("SolNode16")];
        const prologue = {
            [PR.TAU_PROLOGUE_LUA]: true,
            [PR.TAU_PROLOGUE_VESSEL]: true,
            [PR.TAU_PROLOGUE_ERIS_MORTEM]: true,
        };
        expect(getVisibleWorldStateAlerts(alerts, prologue).map((item) => item.id)).toEqual(["SolNode16"]);
        const unlocked = { ...prologue, [PR.TAU_QUEST]: true, [PR.DUVIRI_PARADOX]: true, [PR.JUNCTION_SATURN_URANUS]: true };
        expect(getVisibleWorldStateAlerts(alerts, unlocked)).toHaveLength(3);
        expect(getVisibleWorldStateAlerts(alerts, { [PR.TAU_QUEST]: true }).map((item) => item.id)).toEqual(["SolNode16"]);
        expect(getWorldStateNodeRegion("TauNode999")).toBe("tau");
        expect(getWorldStateNodeRegion("The Circuit")).toBe("duviri");
        expect(getWorldStateAlertRegion("", undefined, "FC_TAU_SENTIENT")).toBe("tau");
    });

    it("keeps resolved mission locations hidden across World State views", () => {
        const data = {
            alerts: [alert("TauNode124")],
            fissures: [{ node: "Survival (Fornax)", nodeKey: "TauNode124" }, { node: "Lith (Earth)", nodeKey: "SolNode26" }],
            invasions: [], events: [], sortie: null, archonHunt: null, archimedeas: [],
            syndicateMissions: [{ nodes: ["The Circuit (Duviri)"] }], sentientOutposts: null,
            arbitration: null, kuva: [], voidTrader: null, voidTraders: [], vaultTrader: null, duviriCycle: { state: "Joy" },
        } as unknown as WorldStateData;
        const locked = filterWorldStateNodeContent(data, {});
        expect(locked.fissures).toHaveLength(1);
        expect(locked.alerts).toHaveLength(0);
        expect(locked.syndicateMissions).toHaveLength(0);
        expect(locked.duviriCycle).toBeNull();
        const unlocked = filterWorldStateNodeContent(data, {
            [PR.TAU_PROLOGUE_LUA]: true, [PR.TAU_PROLOGUE_VESSEL]: true, [PR.TAU_PROLOGUE_ERIS_MORTEM]: true,
            [PR.TAU_QUEST]: true, [PR.DUVIRI_PARADOX]: true, [PR.JUNCTION_SATURN_URANUS]: true,
        });
        expect(unlocked).toBe(data);
    });
});
