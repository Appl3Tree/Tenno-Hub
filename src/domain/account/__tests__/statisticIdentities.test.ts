import { describe, expect, it } from "vitest";
import { resolveStatisticIdentity } from "../statisticIdentities";

describe("account statistic identities", () => {
    it("resolves exact public enemy and ability paths", () => {
        const enemy = "/Lotus/Types/Enemies/CorpusChampions/TeamD/CCTeamDOspreyAvatar";
        expect(resolveStatisticIdentity(enemy, "enemies")).toBe("002-Er");
        expect(resolveStatisticIdentity(enemy, "scans")).toBe("002-Er");
        expect(resolveStatisticIdentity("/Lotus/Powersuits/PowersuitAbilities/HelminthEfficiencyAbility", "abilities"))
            .toBe("Energized Munitions");
        expect(resolveStatisticIdentity(enemy, "abilities")).toBeUndefined();
        expect(resolveStatisticIdentity("constructor", "scans")).toBeUndefined();
    });
});
