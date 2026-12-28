import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes, type SharedCatalogPlanArgs } from "../../domain/logic/sharedRequirementCatalog";
import type { RequirementPlanNode } from "../../domain/logic/sharedRequirementEngine";
import { resetFarmingPlannerPreferences, setFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { makeDefaultState } from "../../store/progressPack";
import { useTrackerStore } from "../../store/store";
import Goals from "../Goals";
import { CraftingTreeModal } from "./GoalsTreeView";

const BRONCO = "items:/Lotus/Weapons/Tenno/Pistol/BroncoPrime";
const BRONCO_BP = "items:/Lotus/Types/Recipes/Weapons/BroncoPrimeBlueprint";
const CIPHER = "items:/Lotus/Types/Restoratives/Cipher";
const CIPHER_BP = "items:/Lotus/Types/StoreItems/Consumables/CipherBlueprint";
const HUNDRED_CIPHER_BP = "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint";
const BRYSKO = "items:/Lotus/Powersuits/Brysko/Brysko";
const CORE = "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceHiveDrownedCore";

function planGoal(catalogId: string, qty: number, blueprintId: string, extra: Partial<SharedCatalogPlanArgs> = {}) {
    const recipe = getWfcdRequirementRecipes()[catalogId]?.find((candidate) =>
        candidate.blueprints.some((blueprint) => blueprint.itemId === blueprintId),
    );
    if (!recipe) throw new Error(`Missing recipe ${blueprintId} → ${catalogId}`);
    const plan = buildCatalogSharedRequirementPlan({
        goals: [{ id: "goal", type: "item", catalogId, qty, isActive: true }],
        inventory: { counts: {}, credits: 1_000_000 },
        completedPrereqs: {},
        accessibilityMode: "ignore-prerequisites",
        spoilerProtection: false,
        planPreferenceByItem: { [catalogId]: "craft" },
        preferredRecipeIdByItem: { [catalogId]: recipe.id },
        ...extra,
    });
    return plan.goals[0]!.root;
}

function renderTree(root: RequirementPlanNode, inactivePreview = false): string {
    return renderToStaticMarkup(createElement(CraftingTreeModal, {
        title: root.name, root, inactivePreview, onClose: () => {},
    }));
}

function articleText(markup: string, label: string): string {
    const body = markup.split(`<article aria-label="${label}"`)[1]?.split("</article>")[0];
    if (!body) throw new Error(`Missing tree article: ${label}`);
    return body.slice(body.indexOf(">") + 1).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

// The Node test suite uses a small host DOM for React interactions, as in Handbook's spoiler-reveal test.
class TestNode extends EventTarget {
    readonly ownerDocument: Document;
    readonly nodeType: number;
    readonly tagName: string;
    nodeValue: string | null;
    readonly childNodes: TestNode[] = [];
    readonly style: Record<string, string> = {};
    readonly attributes: Record<string, string> = {};
    parentNode: TestNode | null = null;
    private text = "";

    constructor(ownerDocument: Document, nodeType: number, tagName: string, nodeValue: string | null = null) {
        super();
        this.ownerDocument = ownerDocument;
        this.nodeType = nodeType;
        this.tagName = tagName;
        this.nodeValue = nodeValue;
    }

    get nodeName() { return this.tagName; }
    get firstChild() { return this.childNodes[0] ?? null; }
    get lastChild(): TestNode | null { return this.childNodes.at(-1) ?? null; }
    get options() { return this.childNodes; }
    get textContent(): string { return this.nodeValue ?? (this.childNodes.map((node) => node.textContent).join(" ") || this.text); }
    set textContent(text: string) {
        this.text = text;
        for (const child of this.childNodes) child.parentNode = null;
        this.childNodes.length = 0;
    }

    appendChild(child: TestNode) { return this.insertBefore(child, null); }
    insertBefore(child: TestNode, ref: TestNode | null): TestNode {
        child.parentNode?.removeChild(child);
        child.parentNode = this;
        this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, child);
        return child;
    }
    removeChild(child: TestNode): TestNode {
        this.childNodes.splice(this.childNodes.indexOf(child), 1);
        child.parentNode = null;
        return child;
    }
    setAttribute(name: string, value: string) { this.attributes[name] = String(value); }
    getAttribute(name: string) { return this.attributes[name] ?? null; }
    removeAttribute(name: string) { delete this.attributes[name]; }

    click() {
        const event = Object.assign(new Event("click", { bubbles: true, cancelable: true }), { button: 0 });
        Object.defineProperty(event, "target", { value: this });
        this.dispatchEvent(event);
        for (let node: TestNode | null = this.parentNode; node && !event.cancelBubble; node = node.parentNode) {
            node.dispatchEvent(event);
        }
    }

    *walk(): IterableIterator<TestNode> {
        yield this;
        for (const child of this.childNodes) yield* child.walk();
    }
}

function installInteractionDom() {
    const doc = new EventTarget() as Document;
    const element = (tag: string) => new TestNode(doc, 1, tag.toUpperCase());
    const html = element("html");
    const body = html.appendChild(element("body"));
    const storageValues = new Map<string, string>();
    const localStorage = {
        getItem: (key: string) => storageValues.get(key) ?? null,
        setItem: (key: string, value: string) => { storageValues.set(key, value); },
        removeItem: (key: string) => { storageValues.delete(key); },
    };
    const window = Object.assign(new EventTarget(), { document: doc, localStorage, location: new URL("https://goals.test/"), HTMLIFrameElement: class {} });
    Object.assign(doc, {
        nodeType: 9, defaultView: window, documentElement: html, body, activeElement: body,
        head: html.insertBefore(element("head"), body),
        createElement: element,
        createElementNS: (_namespace: string, tag: string) => element(tag),
        createTextNode: (text: string) => new TestNode(doc, 3, "#text", text),
        createComment: (text: string) => new TestNode(doc, 8, "#comment", text),
    });
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", window);
    vi.stubGlobal("localStorage", localStorage);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    // Fetching media, world state, or acquisition details is not part of the stock interaction.
    vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
    return { body, container: body.appendChild(element("div")) };
}

function readText(node: TestNode): string {
    return node.textContent.replace(/\s+/g, " ").trim();
}

function getNode(root: TestNode, tagName: string, label: string): TestNode {
    const match = [...root.walk()].find((node) => node.tagName === tagName
        && (node.getAttribute("aria-label") ?? readText(node)) === label);
    if (!match) throw new Error(`Missing ${tagName} named ${label}`);
    return match;
}

function bryskoCoreAllocations(dialog: TestNode) {
    return [...dialog.walk()]
        .filter((node) => node.tagName === "ARTICLE" && node.getAttribute("aria-label") === "Hive-Drowned Core")
        .map((node) => readText(node).match(/Need \d+ Have \d+ Left \d+/)?.[0])
        .sort();
}

describe("Goals crafting tree", () => {
    it.each([1, 5])("shows consumed Bronco Prime and reusable Cipher blueprint quantities for a goal of %d", (quantity) => {
        const bronco = renderTree(planGoal(BRONCO, quantity, BRONCO_BP));
        expect(articleText(bronco, "Bronco Prime Blueprint")).toContain(`Blueprint · Consumed Need ${quantity} Have 0 Left ${quantity}`);

        const cipher = renderTree(planGoal(CIPHER, quantity, CIPHER_BP));
        expect(articleText(cipher, "Cipher Blueprint")).toContain("Blueprint · Reusable Need 1 Have 0 Left 1");
        expect(articleText(cipher, "Ferrite")).toContain(`Need ${(400 * quantity).toLocaleString()} Have 0 Left ${(400 * quantity).toLocaleString()}`);
    });

    it("shows the preferred 100x Cipher recipe as one batch for five outputs instead of unioning Cipher alternatives", () => {
        const markup = renderTree(planGoal(CIPHER, 5, HUNDRED_CIPHER_BP));
        expect(articleText(markup, "Cipher")).toContain("Recipe · 100 per craft Need 5 Have 0 Left 5");
        expect(articleText(markup, "100x Cipher Blueprint")).toContain("Blueprint · Reusable Need 1 Have 0 Left 1");
        expect(articleText(markup, "Ferrite")).toContain(`Need ${(36_000).toLocaleString()} Have 0 Left ${(36_000).toLocaleString()}`);
        expect(markup).not.toContain('aria-label="Cipher Blueprint"');
        expect(markup).not.toContain('aria-label="10x Cipher Blueprint"');
        expect(markup).not.toContain('aria-label="Salvage"');
    });

    it("reallocates shared stock in all expanded branches when stepping inventory in an open inactive Brysko preview", async () => {
        const previous = useTrackerStore.getState().state;
        const state = makeDefaultState();
        state.inventory = { ...state.inventory, counts: { [CORE]: 250 }, credits: 1_000_000 };
        state.goals = [{
            id: "inactive-brysko", type: "item", catalogId: BRYSKO, qty: 1, isActive: false,
            createdAtIso: state.meta.createdAtIso, updatedAtIso: state.meta.updatedAtIso,
        }];
        const { body, container } = installInteractionDom();
        const root = createRoot(container as unknown as Element);
        try {
            setFarmingPlannerPreferences({ spoilerProtection: false, accessibilityMode: "ignore-prerequisites" });
            useTrackerStore.setState({ state });
            await act(async () => root.render(createElement(Goals)));
            await act(async () => getNode(container, "BUTTON", "Crafting Tree").click());
            const dialog = getNode(body, "SECTION", "Brysko crafting tree");
            expect(readText(dialog)).toContain("Inactive goal preview");
            expect(readText(getNode(dialog, "ARTICLE", "Brysko Blueprint"))).toContain("Blueprint · Consumed Need 1 Have 0 Left 1");
            await act(async () => getNode(dialog, "BUTTON", "Expand All").click());
            expect(bryskoCoreAllocations(dialog)).toEqual([
                "Need 150 Have 150 Left 0", "Need 200 Have 0 Left 200", "Need 250 Have 100 Left 150",
            ]);
            expect(readText(getNode(dialog, "ARTICLE", "Hive-Drowned Core inventory"))).toContain("350 needed Owned 250 / 600");

            await act(async () => getNode(dialog, "BUTTON", "Increase owned Hive-Drowned Core").click());
            const updatedDialog = getNode(body, "SECTION", "Brysko crafting tree");
            expect(bryskoCoreAllocations(updatedDialog)).toEqual([
                "Need 150 Have 150 Left 0", "Need 200 Have 0 Left 200", "Need 250 Have 101 Left 149",
            ]);
            expect(readText(getNode(updatedDialog, "ARTICLE", "Hive-Drowned Core inventory"))).toContain("349 needed Owned 251 / 600");
        } finally {
            await act(async () => root.unmount());
            useTrackerStore.setState({ state: previous });
            resetFarmingPlannerPreferences();
            vi.unstubAllGlobals();
        }
    });

    it("shows pending output as still unowned in a standalone preview and does not expand recipes for covered units", () => {
        const root = planGoal(CIPHER, 5, CIPHER_BP, {
            inventory: { counts: { [CIPHER]: 2 }, credits: 1_000_000 },
            pendingCrafts: [{ itemId: CIPHER, quantity: 3 }],
        });
        const markup = renderTree(root, true);
        expect(markup).toContain("Inactive goal preview · standalone stock");
        expect(articleText(markup, "Cipher")).toContain("Pending craft Need 5 Have 2 In Foundry 3 Left 0");
        expect(markup).not.toContain("Ready to craft");
        expect(markup).not.toContain('aria-label="Cipher Blueprint"');
    });

    it("renders Waiting on Foundry on Goals when a parent has an unclaimed pending subcomponent and never marks it Ready", async () => {
        const RHINO_PRIME = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
        const RHINO_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeBlueprint";
        const RHINO_NEURO = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetComponent";
        const RHINO_CHASSIS = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisComponent";
        const RHINO_SYSTEMS = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeSystemsComponent";
        const OROKIN_CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";

        const previous = useTrackerStore.getState().state;
        const state = makeDefaultState();
        state.inventory.counts = {
            [RHINO_BP]: 1,
            [RHINO_CHASSIS]: 1,
            [RHINO_SYSTEMS]: 1,
            [OROKIN_CELL]: 3,
        };
        state.inventory.credits = 100_000;
        (state.inventory as typeof state.inventory & { foundryCounts?: Record<string, number> }).foundryCounts = {
            [RHINO_NEURO]: 1,
        };
        state.goals = [{
            id: "goal-rhino-pending-neuro",
            type: "item",
            catalogId: RHINO_PRIME,
            qty: 1,
            isActive: true,
            createdAtIso: "",
            updatedAtIso: "",
        }];
        const { container } = installInteractionDom();
        const root = createRoot(container as unknown as Element);
        try {
            setFarmingPlannerPreferences({ spoilerProtection: false, accessibilityMode: "ignore-prerequisites" });
            useTrackerStore.setState({ state });
            await act(async () => root.render(createElement(Goals)));
            const text = readText(container);
            expect(text).toContain("Rhino Prime");
            expect(text).toContain("Waiting on Foundry");
            expect(text).not.toContain("Ready to craft");
            expect(text).toContain("0 / 1");
            expect(text).toContain("1 left");
            expect(text).not.toContain("Claim when ready");
        } finally {
            await act(async () => root.unmount());
            useTrackerStore.setState({ state: previous });
            resetFarmingPlannerPreferences();
            vi.unstubAllGlobals();
        }
    });

    it("distinguishes fully pending, partially pending, and claimed Cyte-09 GoalCard counts without false left warnings", async () => {
        const CYTE_09 = "items:/Lotus/Powersuits/Frumentarius/Frumentarius";
        const previous = useTrackerStore.getState().state;
        const state = makeDefaultState();
        state.inventory.foundryCounts = { [CYTE_09]: 1 };
        state.goals = [{
            id: "goal-cyte-09-foundry",
            type: "item",
            catalogId: CYTE_09,
            qty: 1,
            isActive: true,
            createdAtIso: "",
            updatedAtIso: "",
        }];
        const { container } = installInteractionDom();
        const root = createRoot(container as unknown as Element);
        try {
            setFarmingPlannerPreferences({ spoilerProtection: false, accessibilityMode: "ignore-prerequisites" });
            useTrackerStore.setState({ state });
            await act(async () => root.render(createElement(Goals)));

            const coveredText = readText(container);
            expect(coveredText).toContain("Cyte-09");
            expect(coveredText).toContain("0 / 1");
            expect(coveredText).toContain("1 in Foundry");
            expect(coveredText).toContain("Claim when ready");
            expect(coveredText).toContain("In Foundry");
            expect(coveredText).not.toContain("1 left");
            expect(coveredText).not.toContain("✓ Done");

            // Quantity 2 with 1 pending in Foundry shows only the 1 uncovered copy as left.
            await act(async () => {
                useTrackerStore.getState().setGoalQty("goal-cyte-09-foundry", 2);
            });
            const partialText = readText(container);
            expect(partialText).toContain("0 / 2");
            expect(partialText).toContain("1 in Foundry");
            expect(partialText).toContain("1 left");
            expect(partialText).not.toContain("2 left");
            expect(partialText).not.toContain("Claim when ready");
            expect(partialText).not.toContain("✓ Done");

            // Direct claim transitions a covered qty-1 pending goal to owned/Done.
            await act(async () => {
                useTrackerStore.getState().setGoalQty("goal-cyte-09-foundry", 1);
                useTrackerStore.getState().claimFoundryItem(CYTE_09);
            });
            const claimedText = readText(container);
            expect(claimedText).toContain("1 / 1");
            expect(claimedText).toContain("✓ Done");
            expect(claimedText).toContain("Ready");
            expect(claimedText).not.toContain("in Foundry");
            expect(claimedText).not.toContain("Claim when ready");
            expect(claimedText).not.toContain("1 left");
        } finally {
            await act(async () => root.unmount());
            useTrackerStore.setState({ state: previous });
            resetFarmingPlannerPreferences();
            vi.unstubAllGlobals();
        }
    });
});
