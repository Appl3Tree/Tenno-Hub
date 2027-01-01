import { expect, it } from "vitest";
import { buildRouteHash, parseRouteHash } from "../../../app/routeHash";
import { inventoryWeaponTypeFiltersForBrowse, parseSpecialistBrowseParams, serializeSpecialistBrowseParams } from "../specialistReleaseSync";

it("round-trips an Inventory catalog search with its weapon class, ownership, sort and exact release", () => {
    const params = new URLSearchParams("q=Braton+Prime&tab=weapons&sub=primary&own=owned&sort=count-desc&variant=prime&op=exact&patch=u29.10");
    const state = parseSpecialistBrowseParams("inventory", params);
    expect(state).toMatchObject({
        query: "Braton Prime", primaryTab: "weapons", inventorySubtab: "primary", ownershipFilter: "owned",
        sortKey: "count-desc", variantFilters: { prime: "include" }, releaseFilter: { mode: "exact", from: { kind: "release", value: "u29.10" } },
    });
    const hash = buildRouteHash("inventory", serializeSpecialistBrowseParams("inventory", state));
    expect(parseSpecialistBrowseParams("inventory", parseRouteHash(hash)!.params)).toEqual(state);
});

it("preserves In Foundry through Inventory hashes without applying it to Safe to Sell, Mods, or Arcanes", () => {
    const state = parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=warframesVehicles&own=foundry"));
    const hash = buildRouteHash("inventory", serializeSpecialistBrowseParams("inventory", state));
    expect(hash).toBe("#/inventory?tab=warframesVehicles&own=foundry");
    expect(parseSpecialistBrowseParams("inventory", parseRouteHash(hash)!.params).ownershipFilter).toBe("foundry");
    expect(serializeSpecialistBrowseParams("inventory", { ...state, primaryTab: "safeToSell" }).toString()).toBe("tab=safeToSell");
    expect(parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=safeToSell&own=foundry")).ownershipFilter).toBe("all");
    expect(parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=safeToSell&own=owned")).ownershipFilter).toBe("owned");
    expect(parseSpecialistBrowseParams("mods", new URLSearchParams("own=foundry")).ownershipFilter).toBe("all");
    expect(parseSpecialistBrowseParams("arcanes", new URLSearchParams("own=foundry")).ownershipFilter).toBe("all");
});

it("does not apply Secondary's Pistol chip when Back restores the Primary hash", () => {
    const primaryHash = buildRouteHash("inventory", { tab: "weapons", sub: "primary" });
    const secondaryHash = buildRouteHash("inventory", { tab: "weapons", sub: "secondary" });
    const secondary = parseSpecialistBrowseParams("inventory", parseRouteHash(secondaryHash)!.params);
    const localChip = { weaponClass: "secondary", filters: { pistol: "include" } } as const;
    expect(inventoryWeaponTypeFiltersForBrowse(secondary, localChip)).toEqual({ pistol: "include" });

    const restored = parseSpecialistBrowseParams("inventory", parseRouteHash(primaryHash)!.params);
    expect(restored.inventorySubtab).toBe("primary");
    expect(inventoryWeaponTypeFiltersForBrowse(restored, localChip)).toEqual({});
});

it("round-trips Mod taxonomy and polarity filters without copying private Riven searches", () => {
    const state = parseSpecialistBrowseParams("mods", new URLSearchParams("tab=weapons&sub=pistol&xsub=tome&xpol=umbra&q=Galvanized&own=unowned&sort=rank-desc"));
    expect(state.modSubtypeFilters).toEqual({ pistol: "include", tome: "exclude" });
    expect(state.modPolarityFilters).toEqual({ umbra: "exclude" });
    expect(parseSpecialistBrowseParams("mods", serializeSpecialistBrowseParams("mods", state))).toEqual(state);
    const privateState = parseSpecialistBrowseParams("mods", new URLSearchParams("tab=rivens&q=personal+roll&editingRiven=private&id=private"));
    expect(privateState.query).toBe("");
    expect(serializeSpecialistBrowseParams("mods", { ...privateState, query: "personal roll" }).toString()).toBe("tab=rivens");
});

it("redacts unsupported and ephemeral Arcane parameters while preserving valid categories and release filters", () => {
    const state = parseSpecialistBrowseParams("arcanes", new URLSearchParams("q=Energize&cat=warframe,bogus&xcat=amps,warframe&own=owned&sort=count-asc&update=42&from=codex&selected=secret&popover=true&qty=9&account=private"));
    expect(state).toMatchObject({ query: "Energize", categoryFilters: { warframe: "include", amps: "exclude" }, sortKey: "az", releaseFilter: { mode: "family", from: { kind: "family", value: "42" } } });
    const params = serializeSpecialistBrowseParams("arcanes", state);
    expect(Object.fromEntries(params)).toEqual({ q: "Energize", cat: "warframe", xcat: "amps", own: "owned", update: "42" });
    expect(parseSpecialistBrowseParams("arcanes", params)).toEqual(state);
});

it("keeps globally applicable Mod flags but redacts a subtype from the wrong tab", () => {
    const allMods = parseSpecialistBrowseParams("mods", new URLSearchParams("flag=aura&sub=rifle"));
    expect(serializeSpecialistBrowseParams("mods", allMods).toString()).toBe("flag=aura");
    const archwing = parseSpecialistBrowseParams("mods", new URLSearchParams("tab=archwing&sub=archgun,pistol&xsub=melee"));
    expect(archwing.modSubtypeFilters).toEqual({ archgun: "include" });
    expect(serializeSpecialistBrowseParams("mods", archwing).toString()).toBe("tab=archwing&sub=archgun");
});

it("redacts mismatched tabs, unsupported sorts, unknown release IDs and local Inventory state", () => {
    const state = parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=weapons&sub=kavat&sort=rarity-desc&own=missing&op=exact&patch=u999.0&sell=protected&ducatView=ducats&goals=1&selected=private"));
    expect(serializeSpecialistBrowseParams("inventory", state).toString()).toBe("tab=weapons");
    expect(parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=weapons&sort=ducats-desc")).sortKey).toBe("az");
});

it("defaults Ducats vs Plat tab to Ducats/Plat descending and round-trips ducatView and explicit A-Z sort", () => {
    const initial = parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=ducats"));
    expect(initial).toMatchObject({ primaryTab: "ducats", sortKey: "ducats-desc", ducatViewMode: "all", ownershipFilter: "all" });
    expect(serializeSpecialistBrowseParams("inventory", initial).toString()).toBe("tab=ducats");

    const filtered = parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=ducats&ducatView=sell&sort=az&own=unowned"));
    expect(filtered).toMatchObject({ primaryTab: "ducats", ducatViewMode: "sell", sortKey: "az", ownershipFilter: "all" });
    const serialized = serializeSpecialistBrowseParams("inventory", filtered);
    expect(Object.fromEntries(serialized)).toEqual({ tab: "ducats", ducatView: "sell", sort: "az" });
    expect(parseSpecialistBrowseParams("inventory", serialized)).toEqual(filtered);

    const unsupportedSort = parseSpecialistBrowseParams("inventory", new URLSearchParams("tab=ducats&sort=mr-desc"));
    expect(unsupportedSort.sortKey).toBe("ducats-desc");
    expect(serializeSpecialistBrowseParams("inventory", unsupportedSort).toString()).toBe("tab=ducats");
});
