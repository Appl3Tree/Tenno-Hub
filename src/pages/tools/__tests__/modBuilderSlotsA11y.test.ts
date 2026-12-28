// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getArcanesForWeapon, type ArcaneEntry } from "../../../domain/catalog/arcaneCatalog";
import { getModsForWeapon, type ModEntry } from "../../../domain/catalog/modCatalog";
import { getWeaponCatalog } from "../../../domain/catalog/weaponCatalog";
import ModBuilder from "../ModBuilder";
import { ArcaneSlot, ModSlot } from "../modBuilderPanels";
import { decodeSharedBuild, parseSharedBuildFromHash, type SharedBuildPayloadV2 } from "../modBuilderShare";

// Artwork is not part of slot interaction; keep the test independent of asset fetches.
vi.mock("../../../components/media/CatalogThumb", () => ({ CatalogThumb: () => null }));

const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime")!;
const mods = getModsForWeapon(weapon);
const serration = mods.find((entry) => entry.name === "Serration" && entry.fusionLimit === 10)!;
const cold = mods.find((entry) => entry.name === "Cryo Rounds" && entry.fusionLimit === 5)!;
const arcane = getArcanesForWeapon(weapon).find((entry) => entry.name === "Primary Merciless")!;

function EditableSlots() {
    const [selectedMod, setMod] = useState<ModEntry | null>(null);
    const [rank, setRank] = useState(3);
    const [polarity, setPolarity] = useState("naramon");
    const [excluded, setExcluded] = useState(false);
    const [selectedArcane, setArcane] = useState<ArcaneEntry | null>(null);
    const [arcaneRank, setArcaneRank] = useState(0);
    return [
        createElement(ModSlot, {
            key: "mod", index: 0, mod: selectedMod, rank, slotPolarity: polarity,
            compatMods: [serration], usedGroups: new Set<string>(), ownedUniqueNames: new Set<string>(), onlyOwned: false,
            excluded: new Set(excluded ? [serration.uniqueName] : []), onChange: (_, entry) => setMod(entry),
            onRankChange: (_, value) => setRank(value), onPolarityChange: (_, value) => setPolarity(value),
            onToggleExclude: () => setExcluded((value) => !value), effDrain: 4,
        }),
        createElement(ArcaneSlot, {
            key: "arcane", label: "Arcane Enhancement", arcane: selectedArcane, rank: arcaneRank,
            onChange: setArcane, onRankChange: setArcaneRank, availableArcanes: [arcane],
        }),
    ];
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function button(name: string): HTMLButtonElement {
    const found = Array.from(container.querySelectorAll("button")).find((element) =>
        element.getAttribute("aria-label") === name || element.textContent?.trim() === name);
    if (!found) throw new Error(`Missing button: ${name}`);
    return found;
}

function labelControl<T extends HTMLInputElement | HTMLSelectElement>(label: string, selector: string): T {
    const found = Array.from(container.querySelectorAll("label")).find((element) =>
        element.firstElementChild?.textContent?.trim() === label || element.textContent?.trim() === label);
    const control = found?.querySelector<T>(selector) ?? found?.parentElement?.querySelector<T>(selector);
    if (!control) throw new Error(`Missing control for label: ${label}`);
    return control;
}

async function press(name: string) {
    await act(async () => button(name).click());
}

async function escape() {
    await act(async () => { document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
}

describe("Build Planner keyboard and named actions", () => {
    it("equips and excludes independently, with named rank, polarity and clear controls", async () => {
        await act(async () => root.render(createElement(EditableSlots)));
        await press("Add mod to Slot 1");
        expect(document.activeElement?.getAttribute("aria-label")).toBe("Search mods for Slot 1");
        const equip = button("Equip Serration in Slot 1");
        const exclude = button("Exclude Serration from optimizer");
        expect(equip.parentElement).toBe(exclude.parentElement);
        expect(container.querySelectorAll('button :is(button,[role="button"],input,a)')).toHaveLength(0);
        await press("Exclude Serration from optimizer");
        expect(exclude.getAttribute("aria-pressed")).toBe("true");
        expect(button("Add mod to Slot 1").getAttribute("aria-expanded")).toBe("true");
        await press("Equip Serration in Slot 1");
        const select = button("Change mod in Slot 1: Serration");
        expect(select.getAttribute("aria-expanded")).toBe("false");
        expect(document.activeElement).toBe(select);

        await press("Change rank for Slot 1: Serration");
        const slider = container.querySelector<HTMLInputElement>('input[type="range"][aria-label="Slot 1: Serration rank"]');
        expect(slider?.value).toBe("3");
        expect(document.activeElement).toBe(slider);
        await escape();
        expect(document.activeElement).toBe(button("Change rank for Slot 1: Serration"));

        await press("Change Slot 1 polarity");
        await press("Madurai");
        expect(button("Change Slot 1 polarity").title).toBe("Current polarity: Madurai");
        await press("Clear Slot 1: Serration");
        expect(document.activeElement).toBe(button("Add mod to Slot 1"));
    });

    it("makes Arcane selection and removal separate native keyboard targets", async () => {
        await act(async () => root.render(createElement(EditableSlots)));
        const add = button("Add Arcane");
        expect(add.tabIndex).toBe(0);
        await press("Add Arcane");
        expect(document.activeElement?.getAttribute("aria-label")).toBe("Search arcanes");
        await escape();
        expect(document.activeElement).toBe(add);
        expect(add.getAttribute("aria-expanded")).toBe("false");
        await press("Add Arcane");
        await press("Equip Primary Merciless");
        const change = button("Change Arcane: Primary Merciless");
        const remove = button("Remove Arcane: Primary Merciless");
        expect(remove.parentElement).toBe(change.parentElement);
        expect(remove.tabIndex).toBe(0);
        await press("Remove Arcane: Primary Merciless");
        expect(document.activeElement).toBe(button("Add Arcane"));
    });

    it("loads V2 scoring and capacity settings, then swaps ranked mods without dragging", async () => {
        const payload: SharedBuildPayloadV2 = {
            v: 2, w: weapon.uniqueName, a: 0, wr: 21, mr: 18, c: true, e: true,
            sp: ["madurai", "vazarin"], stp: "", exp: "naramon",
            ms: [[serration.uniqueName, 4], [cold.uniqueName, 2]], st: null, ex: null,
            ar: [arcane.uniqueName, 2], arcaneStats: false, obj: "windowDps",
            target: {
                enabled: true, faction: "Corpus", headshotRatePercent: 32, useCustomStats: true,
                baseStats: { health: 2500, shields: 600, overguard: 80, armor: 40 }, scalingFaction: "corpus",
                scaleByLevel: true, baseLevel: 12, currentLevel: 75, toxinBypassesShields: false,
                enemyShieldGateHitMode: "weakspot", isSteelPath: true, statusImmunities: ["tau"],
            },
            cond: { conditionalMode: "custom", externalConditionalStacks: 3, externalStatusTypes: ["impact"] },
        };
        const code = `u2.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
        window.history.replaceState(null, "", `/?session=private-query#/build-planner?b=${code}`);
        await act(async () => root.render(createElement(ModBuilder)));
        expect(container.textContent).toContain("Viewing shared build (Braton Prime)");
        expect(button("Include Arcane stats").getAttribute("aria-pressed")).toBe("false");
        expect(button("Change Exilus polarity").title).toBe("Current polarity: Naramon");
        await press("Options ▾");
        expect(labelControl<HTMLInputElement>("Weapon Rank", "input").value).toBe("21");
        expect(labelControl<HTMLInputElement>("Mastery Rank", "input").value).toBe("18");
        expect(labelControl<HTMLInputElement>("Base Shields", "input").value).toBe("600");
        expect(labelControl<HTMLInputElement>("Current level", "input").value).toBe("75");
        expect(labelControl<HTMLInputElement>("Maintained stacks per effect", "input").value).toBe("3");
        expect(container.querySelector<HTMLInputElement>('#planner-headshot-rate')?.value).toBe("32");
        expect(container.querySelector<HTMLSelectElement>('select[aria-label="Hit behavior during enemy Shield Gate"]')?.value).toBe("weakspot");

        const clipboard = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
        await press("Share / Export ▾");
        await press("Copy Share Link");
        await vi.waitFor(() => expect(clipboard).toHaveBeenCalledOnce());
        const sharedUrl = new URL(clipboard.mock.calls[0][0]);
        expect(sharedUrl.search).toBe("");
        const roundTrip = await decodeSharedBuild(parseSharedBuildFromHash(sharedUrl.hash)!);
        expect(roundTrip).toMatchObject({
            v: 2, w: payload.w, wr: 21, mr: 18, ms: [[serration.uniqueName, 4], [cold.uniqueName, 2], null, null, null, null, null, null],
            arcaneStats: false, exp: "naramon", obj: "windowDps", target: payload.target, cond: payload.cond,
        });
        await act(async () => { button("Share / Export ▴").focus(); });
        await escape();

        const from = labelControl<HTMLSelectElement>("Move mod from slot", "select");
        const to = labelControl<HTMLSelectElement>("Move mod to slot", "select");
        await act(async () => { from.value = "0"; from.dispatchEvent(new Event("change", { bubbles: true })); });
        expect(Array.from(to.options, (option) => option.text)).toContain("Slot 8");
        expect(Array.from(to.options, (option) => option.text)).not.toContain("Exilus");
        await act(async () => { to.value = "1"; to.dispatchEvent(new Event("change", { bubbles: true })); });
        await press("Move / Swap Mod");
        expect(container.querySelector('[role="group"][aria-label="Reorder mods"] [role="status"]')?.textContent).toBe("Moved Serration to Slot 2.");
        expect(button("Change rank for Slot 2: Serration").textContent).toContain("4/10");
        expect(button("Change rank for Slot 1: Cryo Rounds").textContent).toContain("2/5");
        expect(button("Change Slot 1 polarity").title).toBe("Current polarity: Madurai");
    });

    it("places the share-code form in a native Tab disclosure, never an ARIA menu", async () => {
        await act(async () => root.render(createElement(ModBuilder)));
        await press("Share / Export ▾");
        expect(container.textContent).toContain("exclude personal inventory");
        await press("Import Code");
        const input = labelControl<HTMLInputElement>("Paste share link or code", "input");
        expect(input.form?.querySelector('button[type="submit"]')?.textContent).toBe("Load Build");
        expect(input.closest('[role="menu"]')).toBeNull();
        expect(document.activeElement).toBe(input);
        await escape();
        expect(input.isConnected).toBe(false);
        expect(document.activeElement).toBe(button("Share / Export ▾"));

        await press("Share / Export ▾");
        await press("Import Code");
        const legacyInput = labelControl<HTMLInputElement>("Paste share link or code", "input");
        const legacy = { v: 1, w: weapon.uniqueName, a: 0, c: false, e: false, ms: [[serration.uniqueName, 2]] };
        const code = `u1.${Buffer.from(JSON.stringify(legacy)).toString("base64url")}`;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(legacyInput, code);
            legacyInput.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await press("Load Build");
        expect(container.textContent).toContain("Legacy V1 link: weapon rank");
        expect(container.textContent).toContain("conditional settings were not shared");
        expect(button("Change rank for Slot 1: Serration").textContent).toContain("2/10");

        // WebKit/Safari does not focus <button> on pointer click, so clicking Load Build
        // fires blur with relatedTarget === null while pointerdown is inside the popover.
        await press("Share / Export ▾");
        await press("Import Code");
        const webkitInput = labelControl<HTMLInputElement>("Paste share link or code", "input");
        const loadBtn = button("Load Build");
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(webkitInput, code);
            webkitInput.dispatchEvent(new Event("input", { bubbles: true }));
            loadBtn.dispatchEvent(new Event("pointerdown", { bubbles: true }));
            webkitInput.dispatchEvent(new FocusEvent("blur", { bubbles: true, relatedTarget: null }));
        });
        expect(loadBtn.isConnected).toBe(true);
        await press("Load Build");
        expect(container.textContent).toContain("Legacy V1 link: weapon rank");
    });
});
