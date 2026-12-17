import { describe, expect, it } from "vitest";
import { buildNamedModIndex, resolveNamedModIdentity } from "../lib/officialRewardIdentityOverrides";

const path = "/Lotus/Upgrades/Mods/Rifle/Example";
const other = "/Lotus/Upgrades/Mods/Rifle/Beginner/Example";
describe("named mod identity crosswalk", () => {
    it("requires an exact path and a unique matching name among catalog candidates", () => {
        const index = buildNamedModIndex({
            [path]: { path, name: "Example" },
            [other]: { path: other, name: "Flawed Example" },
            "/Lotus/Upgrades/Mods/Wrong": { path, name: "Example" },
        });
        expect(resolveNamedModIdentity("Example", ["mods:" + path, "mods:" + other], index))
            .toMatchObject({ id: "mods:" + path, evidence: { source: "overframe", recordPath: path } });
        expect(resolveNamedModIdentity("Example", ["mods:" + other], index)).toBeNull();
        expect(resolveNamedModIdentity("Flawed Example", ["mods:" + other], index)?.id).toBe("mods:" + other);
    });
    it("withholds names shared by distinct candidate paths", () => {
        const index = buildNamedModIndex({ [path]: { path, name: "Example" }, [other]: { path: other, name: "Example" } });
        expect(resolveNamedModIdentity("Example", ["mods:" + path, "mods:" + other], index)).toBeNull();
    });
});
