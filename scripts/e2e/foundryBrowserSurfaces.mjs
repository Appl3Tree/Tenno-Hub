import assert from "node:assert/strict";
import { caseRecipeKeys, recipeKey } from "./foundryBrowserCases.mjs";

const number = new Intl.NumberFormat("en-US");
const fmt = (n) => number.format(n);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const normalize = (s) => s.replace(/\s+/g, " ").trim();
const exact = (scope, text) => scope.getByText(text, { exact: true });
const button = (scope, name) => scope.getByRole("button", { name, exact: typeof name === "string" });
const tab = (scope, name) => scope.getByRole("tab", { name: new RegExp(`^${escapeRegex(name)}(?: \\d[\\d,]*)?$`) });
const visible = (locator) => locator.waitFor({ state: "visible" });
const hidden = (locator) => locator.waitFor({ state: "hidden" });
const hrefFor = (path) => `#search-detail?${new URLSearchParams({ kind: "item", id: path })}`;
const decodeItemRef = (url) => {
    const hash = new URL(url, "http://127.0.0.1/").hash;
    if (!hash.startsWith("#search-detail?")) return null;
    const query = new URLSearchParams(hash.slice("#search-detail?".length));
    return query.get("kind") === "item" ? query.get("id") : null;
};

function duration(seconds) {
    if (seconds < 60) return seconds === 0 ? "Instant" : `${seconds}s`;
    if (seconds < 3600) return `${seconds / 60}m`;
    const hours = seconds / 3600;
    return hours % 24 === 0 ? `${hours}h (${hours / 24}d)` : `${hours}h`;
}

async function act(s, locator) {
    if (s.mobile) await locator.tap();
    else await locator.click();
}

async function assertLayout(s) {
    const dims = await s.page.evaluate(() => ({
        windowWidth: window.innerWidth,
        layoutWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        theme: getComputedStyle(document.documentElement).colorScheme,
        light: document.documentElement.classList.contains("theme-light"),
        dark: document.documentElement.classList.contains("theme-dark"),
        touchPoints: navigator.maxTouchPoints,
        coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    }));
    assert.equal(dims.theme, s.theme, "Computed color scheme");
    assert.equal(dims.light, s.theme === "light", "Light theme applied by the app");
    assert.equal(dims.dark, s.theme === "dark", "Dark theme applied by the app");
    assert.equal(dims.coarsePointer, s.mobile, "Touch input emulation");
    assert.equal(dims.windowWidth, s.viewport.width, "CSS viewport width");
    assert.ok(dims.scrollWidth <= dims.layoutWidth + 2, `Page overflow: ${dims.scrollWidth}px in a ${dims.layoutWidth}px layout`);
    return dims;
}

async function go(s, hash) {
    const url = new URL(hash, s.baseUrl).href;
    if (s.page.url() !== url) await s.page.goto(url, { waitUntil: "domcontentloaded" });
}

function dossier(s) {
    return s.page.getByRole("dialog").filter({ has: s.page.locator("#search-detail-title") });
}

async function waitForDossier(s, entry) {
    await s.page.waitForURL((url) => decodeItemRef(url.href) === entry.path);
    const dialog = dossier(s);
    const title = dialog.locator("#search-detail-title");
    if (entry.name) await visible(title.and(exact(dialog, entry.name)));
    else await visible(title);
    const observed = normalize(await title.innerText());
    assert.ok(observed && observed !== "Dossier not found", `Dossier unavailable: ${entry.path}`);
    await visible(dialog.getByRole("tablist", { name: "Codex dossier sections" }));
    return dialog;
}

async function openDossier(s, entry) {
    await go(s, hrefFor(entry.path));
    return await waitForDossier(s, entry);
}

async function openTab(s, scope, name, ready) {
    const target = tab(scope, name);
    const started = performance.now();
    if ((await target.getAttribute("aria-selected")) !== "true") await act(s, target);
    await visible(target.and(scope.getByRole("tab", { selected: true })));
    const panel = scope.getByRole("tabpanel").filter({ has: exact(s.page, ready) });
    await visible(panel);
    return { panel, elapsedMs: Math.round(performance.now() - started) };
}

async function openCraft(s, c) {
    const dialog = await openDossier(s, c.output);
    return await openTab(s, dialog, "Crafting Tree", "Foundry Summary");
}

async function openAcquisition(s, dialog) {
    const target = dialog.getByRole("tab", { name: /^How to Get(?:\s+[\d,]+)?$/ });
    const started = performance.now();
    if ((await target.getAttribute("aria-selected")) !== "true") await act(s, target);
    await visible(target.and(dialog.getByRole("tab", { selected: true })));
    const region = dialog.getByRole("tabpanel").getByRole("region", { name: "Acquisition methods", exact: true });
    s.anchor = region;
    await visible(region.and(s.page.locator('[aria-busy="false"]')));
    const errors = await region.getByRole("alert").allInnerTexts();
    assert.deepEqual(errors, [], "Acquisition route load failed");
    return { region, elapsedMs: Math.round(performance.now() - started) };
}

function batchButtons(panel) {
    return panel.getByRole("group", { name: "Select Foundry recipe batch" }).getByRole("button");
}

async function recipeSelector(s, c) {
    const { panel, elapsedMs } = await openCraft(s, c);
    s.anchor = panel.getByText("Foundry Summary", { exact: true });
    const actual = (await batchButtons(panel).allTextContents()).map(normalize).sort();
    const expected = c.recipes.length > 1 ? c.recipes.map((r) => `${fmt(r.outputQuantity)}× Batch`).sort() : [];
    assert.deepEqual(actual, expected, "Exact active batch buttons (no retired, hidden, or duplicate batches)");
    return { labels: actual, elapsedMs };
}

function requirementOwnedText(section, entry, count) {
    const group = button(section, `Increase owned ${entry.name}`).locator("xpath=../..");
    return group.getByText(new RegExp(`^(?:[\\d,]+ / ${escapeRegex(fmt(count))} owned|Stock unrecorded · Requires ${escapeRegex(fmt(count))})$`)).first();
}

async function verifyTreeRecipe(s, c, r) {
    const { panel, elapsedMs } = await openCraft(s, c);
    s.anchor = exact(panel, "Foundry Summary");
    const start = performance.now();
    if (c.recipes.length > 1) {
        const option = button(panel.getByRole("group", { name: "Select Foundry recipe batch" }), `${fmt(r.outputQuantity)}× Batch`);
        await act(s, option);
        await visible(option.and(panel.locator('[aria-pressed="true"]')));
    }
    const yieldLabel = panel.getByText(/^Batch Yield:/);
    if (r.outputQuantity > 1) await visible(exact(panel, `Batch Yield: ${fmt(r.outputQuantity)}×`));
    else assert.equal(await yieldLabel.count(), 0, "Single-output recipe must not retain a larger batch yield");
    if (r.credits !== null) await visible(exact(panel, `Build Cost: ${fmt(r.credits)} Credits`));
    if (r.seconds !== null) await visible(exact(panel, `Build Time: ${duration(r.seconds)}`));
    const componentTree = panel.getByRole("region", { name: "Component Tree" });
    await visible(componentTree);
    for (const [entry, count] of r.ingredients) await visible(requirementOwnedText(componentTree, entry, count));
    const observed = {
        elapsedMs,
        ...(c.recipes.length > 1 && { switchMs: Math.round(performance.now() - start) }),
        displayedBuildCost: await panel.getByText(/^Build Cost:/).allInnerTexts(),
        displayedBuildTime: await panel.getByText(/^Build Time:/).allInnerTexts(),
        displayedBatchYield: await yieldLabel.allInnerTexts(),
    };
    // Each component card starts with its own row, followed by nested cards.
    // Only the root-level Blueprint control should select the batch's exact ID.
    const directRows = componentTree.locator(":scope > div:nth-child(2) > div > div > div:first-child > div:first-child > div:first-child");
    const blueprint = button(directRows, /(?:^| )Blueprint$/i);
    await visible(blueprint);
    await s.capture();
    await act(s, blueprint);
    await waitForDossier(s, { path: r.blueprintPath });
    return { ...observed, blueprintDestination: r.blueprintPath };
}

async function verifyDeepTree(s, c) {
    const { panel } = await openCraft(s, c);
    const tree = panel.getByRole("region", { name: "Component Tree" });
    s.anchor = tree.getByRole("heading", { name: "Component Tree" });
    const collapse = button(tree, "Collapse All");
    const expand = button(tree, "Expand All");
    const branch = c.deep[0][0];
    await act(s, collapse);
    await hidden(button(tree, `Increase owned ${branch.name}`).first());
    const start = performance.now();
    await act(s, expand);
    for (const [entry, count] of c.deep) await visible(requirementOwnedText(tree, entry, count));
    if (c.plan?.phases[0].resource.path === branch.path) {
        const { have, need, left } = c.plan.phases[0];
        const summaryRow = button(panel, `Increase owned ${branch.name}`).filter({ visible: true }).first().locator("xpath=../..");
        await visible(exact(summaryRow, `Owned ${fmt(have)} / ${fmt(need)} · Need ${fmt(left)}`));
    }
    // Exercise a round trip on the actual tree rather than inferring that its
    // expansion toggle works from the presence of a control.
    const elapsedMs = Math.round(performance.now() - start);
    await act(s, collapse);
    await hidden(button(tree, `Increase owned ${branch.name}`).first());
    const warmStart = performance.now();
    await act(s, expand);
    await visible(requirementOwnedText(tree, branch, c.deep[0][1]));
    return { firstExpansionMs: elapsedMs, reopenedExpansionMs: Math.round(performance.now() - warmStart) };
}

function craftingArticles(region) {
    return region.getByRole("heading", { name: "Foundry crafting", exact: true }).locator("xpath=..").getByRole("article");
}

async function verifyAcquisitionSet(s, c) {
    const { region, elapsedMs } = await openAcquisition(s, await openDossier(s, c.output));
    const cards = craftingArticles(region);
    assert.equal(await cards.count(), c.recipes.length, "Exact count of Foundry recipe cards in How to Get");
    if (!c.recipes.length) {
        assert.equal(await region.getByRole("heading", { name: "Foundry crafting", exact: true }).count(), 0, "Non-Foundry route displayed as crafting");
        assert.equal(await region.getByRole("heading", { name: /Crafted in Foundry/i }).count(), 0, "Non-Foundry route displayed as blueprint acquisition");
    }
    if (c.source) {
        const source = region.getByText(c.source).first();
        await visible(source);
        return { elapsedMs, displayedRoute: normalize(await source.innerText()) };
    }
    return { elapsedMs };
}

async function verifyAcquisitionRecipe(s, c, r) {
    const { region } = await openAcquisition(s, await openDossier(s, c.output));
    const article = craftingArticles(region).filter({ has: s.page.locator(`a[href=${JSON.stringify(hrefFor(r.blueprintPath))}]`) });
    await visible(article);
    await article.scrollIntoViewIfNeeded();
    s.anchor = article;
    const shown = await article.getByRole("link").evaluateAll((links) => links.map((link) => ({
        href: link.href,
        label: link.innerText,
        row: link.closest("div")?.innerText ?? "",
    })));
    const inputs = shown.map(({ href, label }) => {
        const matched = /^(\d[\d,]*)\s*×\s+\S/.exec(normalize(label));
        assert.ok(matched, `Recipe input lacks an explicit count: ${label}`);
        const itemPath = decodeItemRef(href);
        assert.ok(itemPath, `Recipe input does not link to an exact item dossier: ${href}`);
        return [itemPath, Number(matched[1].replaceAll(",", ""))];
    });
    assert.deepEqual(inputs.toSorted(), [[r.blueprintPath, 1], ...r.ingredients.map(([part, count]) => [part.path, count])].toSorted(), "Exact published blueprint and ingredient IDs/counts in the rendered recipe card");
    const blueprint = shown.find(({ href }) => decodeItemRef(href) === r.blueprintPath);
    assert.match(normalize(blueprint.row), new RegExp(`^Blueprint 1 × .+ ${r.consumption}$`, "i"), "Exact blueprint must indicate its consumption rule");
    if (r.credits !== null) await visible(exact(article, `${fmt(r.credits)} Credits`));
    if (r.seconds !== null) await visible(exact(article, duration(r.seconds)));
    if (c.recipes.length > 1) {
        await visible(exact(article, `${fmt(r.outputQuantity)}× Batch`));
        await visible(exact(article, `Yield ${fmt(r.outputQuantity)}×`));
    }
    return { inputs, displayed: normalize(await article.innerText()) };
}

async function verifyNoCraft(s, c) {
    const dialog = await openDossier(s, c.output);
    s.anchor = dialog.locator("#search-detail-title");
    await visible(tab(dialog, "Overview & Stats"));
    assert.equal(await tab(dialog, "Crafting Tree").count(), 0, "Crafting Tree offered for a non-Foundry output");
}

async function verifyActiveBlueprintRoute(s, c, r) {
    const { region } = await openAcquisition(s, await openDossier(s, { path: r.blueprintPath }));
    const route = region.getByText(c.source).first();
    await visible(route);
    return { route: normalize(await route.innerText()) };
}

async function verifyExcludedBlueprint(s, excluded) {
    const dialog = await openDossier(s, { path: excluded.blueprintPath, name: excluded.dossierName });
    const { region } = await openAcquisition(s, dialog);
    assert.equal(await tab(dialog, "Crafting Tree").count(), 0, `Excluded ${excluded.context} blueprint shown as active crafting`);
    assert.equal(await craftingArticles(region).count(), 0, "Excluded blueprint has a rendered recipe card");
    assert.doesNotMatch(normalize(await region.innerText()), excluded.forbiddenSource, "Active drop route attached to the wrong blueprint ID");
    await hidden(tab(dialog, "Used In"));
}

async function verifyUsedIn(s, c, edge) {
    const dialog = await openDossier(s, edge.ingredient);
    s.anchor = dialog.locator("#search-detail-title");
    const usedIn = tab(dialog, "Used In");
    if (edge.count === 0) {
        // The verified negative case has no downstream recipe (not just no
        // exact display-name match in the first page of results).
        await hidden(usedIn);
        return;
    }
    const { panel, elapsedMs } = await openTab(s, dialog, "Used In", "Used In Recipes");
    const scope = panel.getByRole("region", { name: "Used In Recipes" });
    s.anchor = scope.getByRole("heading", { name: "Used In Recipes" });
    await hidden(scope.getByText(/^Scanning Foundry recipes/));
    const consumer = scope.getByRole("button").filter({ has: exact(s.page, c.output.name) });
    if (!(await consumer.isVisible())) {
        const showAll = button(scope, /^Show all \d+$/);
        if (await showAll.isVisible()) await act(s, showAll);
    }
    await visible(consumer);
    const usage = edge.usage ?? "ingredient";
    await visible(exact(consumer, `Needed ${edge.count} per craft · ${usage}`));
    await visible(exact(consumer, `×${edge.count}`));
    s.anchor = consumer;
    await s.capture();
    await act(s, consumer);
    await waitForDossier(s, c.output); // Exact destination, not just a matching label.
    return { elapsedMs, count: edge.count, usage, destination: c.output.path };
}

async function verifySellSafety(s, edge) {
    await go(s, "#/inventory");
    await visible(s.page.getByRole("heading", { name: "Inventory", exact: true }));
    const inventory = s.page.getByLabel("Inventory catalog and results", { exact: true });
    const mode = button(s.page, "Safe to Sell");
    // Switching the mode a second time toggles back to All.
    if ((await mode.getAttribute("aria-pressed")) !== "true") await act(s, mode);
    const search = s.page.getByLabel("Search inventory items", { exact: true });
    await search.fill(edge.ingredient.name);
    const label = edge.ingredient.name;
    const owned = s.mobile ? inventory.getByRole("spinbutton", { name: `${label} count`, exact: true })
        : inventory.getByRole("spinbutton", { name: `Owned quantity for ${label}`, exact: true });
    await visible(owned);
    assert.equal(await owned.inputValue(), "1", "Synthetic stock did not hydrate for the item in Inventory");
    const row = s.mobile ? owned.locator("xpath=../../..")
        : inventory.getByRole("checkbox", { name: `Select ${label}`, exact: true }).locator("xpath=../..");
    const sellBadge = row.getByText(/^(?:PROTECTED|SAFE)$/);
    await visible(sellBadge);
    s.anchor = row;
    if (edge.count > 0) {
        await visible(exact(row, "PROTECTED"));
        await visible(exact(row, s.mobile ? "INGREDIENT" : "WEAPON INGREDIENT"));
        if (!s.mobile) assert.match(await sellBadge.getAttribute("title"), /Weapon Ingredients/, "Item protected for an unrelated reason");
        const filters = s.page.getByRole("region", { name: "Advanced filters", exact: true });
        const toggle = s.page.locator('button[aria-controls="inventory-advanced-filters"]');
        if (!(await filters.isVisible())) await act(s, toggle);
        await act(s, button(filters, "Safe Only"));
        await hidden(owned);
        await act(s, button(filters, "Protected Only"));
        await visible(exact(row, "PROTECTED"));
        await act(s, button(filters, "All Items"));
        await act(s, toggle);
    } else {
        await visible(exact(row, "SAFE"));
        assert.equal(await exact(row, s.mobile ? "INGREDIENT" : "WEAPON INGREDIENT").count(), 0, "Spurious Akvasto weapon recipe protection");
        if (!s.mobile) assert.equal(await exact(row, "Weapon Ingredients").count(), 0, "Spurious Akvasto Weapon Ingredients protection chip");
    }
    const safety = await sellBadge.innerText();
    await s.capture();
    await act(s, s.mobile ? exact(row, label) : button(row, label));
    await waitForDossier(s, edge.ingredient);
    return { item: label, safety, destination: edge.ingredient.path };
}

async function pinGoal(s, c) {
    const dialog = await openDossier(s, c.output);
    await act(s, dialog.locator("summary").filter({ hasText: /^Item actions$/ }));
    await act(s, button(dialog, "Pin goal"));
    await visible(button(dialog, "Remove pinned goal").and(dialog.locator('[aria-pressed="true"]')));
}

async function closeGoalTree(s) {
    const modal = s.page.getByRole("dialog", { name: / crafting tree$/ });
    if (await modal.isVisible()) await act(s, button(modal, "Close"));
    await hidden(modal);
}

async function reportGoal(s, c, phase, have = phase.have) {
    await closeGoalTree(s);
    await go(s, "#/goals");
    const goals = s.page.getByRole("region", { name: "Personal Goals" });
    await visible(button(goals, c.output.name));
    if (phase.qty !== 1 && have === phase.have) {
        const details = button(goals, "Edit / Routes");
        if (await details.isVisible()) await act(s, details);
        const quantity = goals.getByRole("spinbutton", { name: "Goal Qty", exact: true });
        await quantity.fill(String(phase.qty));
        assert.equal(await quantity.inputValue(), String(phase.qty), "Goal quantity did not update via the Goals editor");
    }
    const goalStart = performance.now();
    await act(s, button(goals, "Crafting Tree"));
    const modal = s.page.getByRole("dialog", { name: `${c.output.name} crafting tree`, exact: true });
    await visible(modal);
    s.anchor = modal.getByRole("heading", { name: `${c.output.name} · Crafting Tree`, exact: true });
    await visible(exact(modal, "Stock allocated across active goals"));
    await act(s, button(modal, "Expand All"));
    const tree = modal.locator("section").filter({ has: exact(s.page, "Component Tree") });
    const rootRow = tree.getByRole("article", { name: c.output.name, exact: true }).first();
    await visible(exact(rootRow, `Need ${fmt(phase.qty)}`));
    await visible(exact(rootRow, "Have 0"));
    await visible(exact(rootRow, `Left ${fmt(phase.qty)}`));
    if (c.plan?.recipe?.outputQuantity) {
        await visible(exact(rootRow, `Recipe · ${fmt(c.plan.recipe.outputQuantity)} per craft`));
    }
    const left = Math.max(0, phase.need - have);
    const matchingRows = (names) => tree.getByRole("article", { name: new RegExp(`^(?:${names.map(escapeRegex).join("|")})$`) });
    const resourceRows = matchingRows([phase.resource.name]);
    await visible(resourceRows.first());
    const stats = [];
    for (const row of await resourceRows.all()) {
        const counts = await row.getByText(/^(?:Need|Have|Left) [\d,]+$/).allInnerTexts();
        assert.deepEqual(counts.map((label) => label.split(" ")[0]), ["Need", "Have", "Left"], `No usable Goal Tree demand row for ${phase.resource.name}`);
        stats.push(counts.map((label) => Number(label.split(" ")[1].replaceAll(",", ""))));
    }
    assert.deepEqual(stats.reduce(([a, b, d], [need, got, remaining]) => [a + need, b + got, d + remaining], [0, 0, 0]), [phase.need, have, left], "Goal Tree required/allocated/remaining quantities");
    if (phase.blueprintNeed !== undefined) {
        const bpRow = matchingRows(c.plan.blueprintNames);
        await visible(exact(bpRow, `Need ${fmt(phase.blueprintNeed)}`));
        await visible(exact(bpRow, "Have 1"));
        await visible(exact(bpRow, `Left ${fmt(phase.blueprintNeed - 1)}`));
    } else {
        // Brysko shares stock across three independent component branches.
        assert.deepEqual(stats.map(([needed]) => needed).sort((a, b) => a - b), [150, 200, 250]);
        await visible(exact(matchingRows(["Brysko Blueprint"]), "Need 1"));
    }
    return { qty: phase.qty, have, left, treeOpenMs: Math.round(performance.now() - goalStart), rows: stats };
}

async function reportFarming(s, c, phase) {
    await closeGoalTree(s);
    await act(s, button(s.page, "Open Farming"));
    await s.page.waitForURL((url) => url.hash === "#/farming");
    await visible(s.page.getByRole("heading", { name: "Farming Planner", exact: true }));
    const farmingRegion = s.page.getByRole("region", { name: "Farming", exact: true });
    if (phase.hiddenInFarming) {
        const started = performance.now();
        if (phase.credits !== undefined) await visible(exact(farmingRegion, `Need ${fmt(phase.credits)}`));
        const showHidden = button(farmingRegion, /^Show hidden items \(/);
        if (await showHidden.isVisible()) await act(s, showHidden);
        const hiddenRegion = s.page.getByRole("region", { name: "Locked, unavailable & unknown", exact: true });
        const hiddenRow = exact(hiddenRegion, phase.resource.name).locator("xpath=../..");
        s.anchor = hiddenRow;
        await visible(exact(hiddenRow, `Need ${fmt(phase.left)}`));
        const demandReadyMs = Math.round(performance.now() - started);
        await s.capture();
        if (phase.updateTo !== undefined) {
            await go(s, "#/goals");
            const goals = s.page.getByRole("region", { name: "Personal Goals" });
            await act(s, button(goals, "Crafting Tree"));
            const modal = s.page.getByRole("dialog", { name: `${c.output.name} crafting tree`, exact: true });
            await visible(modal);
            const stillCard = modal.getByRole("article", { name: `${phase.resource.name} inventory`, exact: true });
            await visible(stillCard);
            const delta = phase.updateTo - phase.have;
            assert.ok(delta > 0 && delta <= 5, `Expected small positive stock step for ${phase.resource.name}, got ${delta}`);
            const incBtn = button(stillCard, `Increase owned ${phase.resource.name}`);
            for (let stepIdx = 0; stepIdx < delta; stepIdx++) await act(s, incBtn);
            await visible(exact(stillCard, `Owned ${fmt(phase.updateTo)} / ${fmt(phase.need)}`));
            await visible(exact(stillCard, `${fmt(phase.need - phase.updateTo)} needed`));
            await closeGoalTree(s);
        }
        return { qty: phase.qty, need: phase.need, beforeOwned: phase.have, afterOwned: phase.updateTo ?? phase.have, demandReadyMs, hiddenDisposition: true };
    }
    await act(s, button(s.page, "Targeted Farming"));
    await s.page.getByLabel("Search items or farming sources", { exact: true }).fill(phase.resource.name);
    const targeted = s.page.getByRole("region", { name: "Targeted Farming" });
    const card = exact(targeted, phase.resource.name).locator("xpath=../../..");
    s.anchor = card;
    const started = performance.now();
    await visible(exact(card, `Advances: ${c.output.name}`));
    await visible(exact(card, `${fmt(phase.left)} remaining`));
    const quantity = button(card, `${fmt(phase.have)} / ${fmt(phase.need)}`);
    await visible(quantity);
    if (phase.credits !== undefined) await visible(exact(farmingRegion, `Need ${fmt(phase.credits)}`));
    const demandReadyMs = Math.round(performance.now() - started);
    if (phase.updateTo !== undefined) {
        await act(s, quantity);
        const editor = card.getByRole("spinbutton", { name: "Owned item count", exact: true });
        await editor.fill(String(phase.updateTo));
        await editor.press("Enter");
        await visible(button(card, `${fmt(phase.updateTo)} / ${fmt(phase.need)}`));
        await visible(exact(card, `${fmt(phase.need - phase.updateTo)} remaining`));
    }
    return { qty: phase.qty, need: phase.need, beforeOwned: phase.have, afterOwned: phase.updateTo ?? phase.have, demandReadyMs };
}

// The same actions supply the predeclared matrix and execute it; an exception in
// one surface is reported without skipping the other applicable surfaces.
export function stepsFor(c) {
    const steps = [];
    const keys = caseRecipeKeys(c);
    const add = (id, surface, action, { recipeKeys = keys, capture = true, dispute } = {}) =>
        steps.push({ id, surface, recipeKeys, capture, dispute, action });
    if (c.recipes?.length) {
        add("recipe-selector", "crafting-tree", (s) => recipeSelector(s, c), { capture: false });
        for (const r of c.recipes) {
            const selected = { recipeKeys: [recipeKey(c, r)], dispute: r.dispute };
            add(`tree-${r.outputQuantity}x`, "crafting-tree", (s) => verifyTreeRecipe(s, c, r), selected);
            add(`acquisition-${r.outputQuantity}x`, "how-to-get", (s) => verifyAcquisitionRecipe(s, c, r), selected);
        }
        if (c.deep) add("expand-collapse", "crafting-tree", (s) => verifyDeepTree(s, c));
    } else if (c.recipes) add("no-foundry-tab", "crafting-tree", (s) => verifyNoCraft(s, c));
    if (c.recipes) add("acquisition-set", "how-to-get", (s) => verifyAcquisitionSet(s, c), { capture: !c.recipes.length || Boolean(c.source) });
    if (c.recipes?.length === 1 && c.source) {
        const r = c.recipes[0];
        add("active-blueprint-route", "how-to-get", (s) => verifyActiveBlueprintRoute(s, c, r), { recipeKeys: [recipeKey(c, r)] });
    }
    for (const [index, excluded] of (c.exclusions ?? []).entries()) {
        if (excluded.dossierName) add(`excluded-blueprint-${index + 1}`, "how-to-get", (s) => verifyExcludedBlueprint(s, excluded), { recipeKeys: [recipeKey(c, excluded)] });
    }
    if (c.recipes?.length) {
        const edges = c.reverse ?? c.recipes.map((r) => ({ ingredient: { path: r.blueprintPath }, count: 1, usage: `${r.consumption} blueprint`, recipe: r }));
        for (const [index, edge] of edges.entries()) {
            const options = { recipeKeys: [recipeKey(c, edge.recipe ?? c.recipes[0])] };
            add(`reverse-${index + 1}`, "used-in", (s) => verifyUsedIn(s, c, edge), options);
            if (edge.sell) add(`sell-${index + 1}`, "inventory-safe-to-sell", (s) => verifySellSafety(s, edge), options);
        }
    }
    if (c.plan) {
        add("pin-goal", "goals", (s) => pinGoal(s, c), { capture: false });
        for (const phase of c.plan.phases) {
            add(`goals-qty-${phase.qty}`, "goals", (s) => reportGoal(s, c, phase));
            add(`farming-qty-${phase.qty}`, "farming-planner", (s) => reportFarming(s, c, phase));
            if (phase.updateTo !== undefined) {
                add(`goals-after-stock-edit-${phase.qty}`, "goals", (s) => reportGoal(s, c, phase, phase.updateTo));
            }
        }
    }
    return steps;
}

export { assertLayout };
