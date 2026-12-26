import { describe, expect, it } from "vitest";
import { resolveVerifiedOfficialIdentity } from "../lib/officialRewardIdentityOverrides";
import { buildZarimanAndDeimosResourceRoutes } from "../lib/zarimanAndDeimosResourceRoutes";
import { buildFishProcessingRoutes } from "../lib/fishProcessingRoutes";

describe("verified resource identities", () => {
    it("keeps the individual Lanthorn separate from its bundle", () => {
        const id = "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB";
        const bundle = "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLanthornBundle";
        const row = { section: "Missions", sourceId: "data:node/deimos/persto", label: "Entrati Lanthorn", chance: 0.05 };
        expect(resolveVerifiedOfficialIdentity(row.label, row, [id, bundle])?.id).toBe(id);
        expect(resolveVerifiedOfficialIdentity(row.label, row, [bundle])).toBeNull();
        expect(resolveVerifiedOfficialIdentity(row.label, { ...row, section: "Keys" }, [id, bundle])).toBeNull();
    });

    it("uses exact fish sizes as inputs and keeps the Quill activities distinct", () => {
        const prefix = "items:/Lotus/Types/Items/Fish/Deimos/";
        const quill = "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanDogTagBounty";
        const fish = ["", "Medium", "Large"].map((suffix) => `${prefix}OrokinRareAFishItem${suffix}`);
        const tumor = `${prefix}FishParts/DeimosGenericSharedFishPartItem`;
        const gill = `${prefix}FishParts/DeimosGenericOrokinFishPartItem`;
        const muscle = `${prefix}FishParts/DeimosInfestedFishCPartItem`;
        const catalog = Object.fromEntries([quill, ...fish, tumor, gill, muscle].map((id) => [id, {}]));
        expect(buildZarimanAndDeimosResourceRoutes(catalog).filter(route => route.rewardItemId === quill)).toHaveLength(2);
        const routes = buildFishProcessingRoutes(catalog);
        expect(routes.some(route => route.rewardItemId === muscle)).toBe(false);
        for (const [index, itemId] of fish.entries()) for (const rewardItemId of [tumor, gill]) {
            expect(routes).toContainEqual(expect.objectContaining({ rewardItemId, inputs: [{ itemId, count: 1 }], quantityMin: [2, 4, 6][index] }));
        }
    });
});

describe("Conclave resource identity", () => {
    it.each([["Salvage", "Salvage", "Salvage1000JunctionReward"],
        ["Polymer Bundle", "PolymerBundle", "PolymerBundle240TutorialQuest"]])(
        "resolves %s only for the reviewed Conclave mission context", (name, base, other) => {
            const prefix = "items:/Lotus/Types/Items/MiscItems/";
            const row = { section: "Missions", sourceId: "data:node/saturn/annihilation",
                label: "600X " + name, gameMode: "Conclave", chance: 0.1265 };
            expect(resolveVerifiedOfficialIdentity(name, row, [prefix + base, prefix + other])?.id).toBe(prefix + base);
            expect(resolveVerifiedOfficialIdentity(name, row, [prefix + other])).toBeNull();
            expect(resolveVerifiedOfficialIdentity(name, { ...row, gameMode: "Defense" }, [prefix + base, prefix + other])).toBeNull();
        });
});
