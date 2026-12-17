import { describe, expect, it } from "vitest";
import { resolveVerifiedOfficialIdentity } from "../lib/officialRewardIdentityOverrides";
import { buildZarimanAndDeimosResourceRoutes } from "../lib/zarimanAndDeimosResourceRoutes";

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
        const catalog = Object.fromEntries([quill, ...fish, tumor].map((id) => [id, {}]));
        const routes = buildZarimanAndDeimosResourceRoutes(catalog);
        expect(routes.filter((route) => route.rewardItemId === quill)).toHaveLength(2);
        expect(routes.filter((route) => route.rewardItemId === tumor).map((route) => [route.inputs[0]?.itemId, route.quantityMin]))
            .toEqual(fish.map((id, index) => [id, [2, 4, 6][index]]));
        expect(new Set(routes.map((route) => route.id)).size).toBe(routes.length);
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
