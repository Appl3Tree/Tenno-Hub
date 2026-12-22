import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog.js";
import { getCanonicalCatalogId } from "../src/domain/catalog/catalogIdentity.js";
import { getCatalogSearchEntries } from "../src/domain/search/globalSearch.js";
import { SY } from "../src/domain/ids/syndicateIds.js";
import { STAR_CHART_PLANETS } from "../src/domain/catalog/starChart/planets.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface IndependentCatalogEntryRecord {
    canonicalId: string;
    rawPathOrKey: string;
    displayName: string;
    entityKind:
        | "item"
        | "mod"
        | "arcane"
        | "riven_template"
        | "modset"
        | "relic_base"
        | "enemy"
        | "codex_scan"
        | "ability"
        | "quest"
        | "challenge"
        | "syndicate"
        | "currency"
        | "focus_school"
        | "star_chart_body";
    category: string;
    sources: string[];
    aliases: string[];
    inCodex: boolean;
    inSearch: boolean;
    inInventory: boolean;
    baselineState:
        | "dedicated_wfcd_art"
        | "local_bundled_art"
        | "generic_blank_blueprint"
        | "generic_shared_component"
        | "dead_upstream_filename"
        | "missing_no_image_field";
    baselineDetail: string;
}

export interface DisplaySurfaceInventoryEntry {
    surfaceId: string;
    routeSlug: string;
    overlayOrTab: string;
    viewMode: string;
    responsiveBranch: "desktop" | "mobile" | "both";
    entryRole: string;
    placementDecision: "render_artwork" | "deliberate_prose_or_compact_control_exception";
    baselineRenderer: string;
    baselineStatus: "working_partial" | "defective_missing_or_generic" | "text_only_missing_slot" | "deliberate_exception";
    baselineDefectSummary: string;
    sourceFileRef: string;
}

const DISPLAY_SURFACES: readonly DisplaySurfaceInventoryEntry[] = [
    {
        surfaceId: "SURF-SEARCH-PALETTE-ROWS",
        routeSlug: "global_shell",
        overlayOrTab: "CatalogSearchPalette",
        viewMode: "popover_list",
        responsiveBranch: "both",
        entryRole: "quick_search_result",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(xs) + resolveCatalogMedia",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "200ms + 450ms + 1500ms idle delay; no blueprint composition; generic blueprint.png; misses recipe resultType.",
        sourceFileRef: "src/components/search/CatalogSearchPalette.tsx:462",
    },
    {
        surfaceId: "SURF-NOTIFICATIONS-REWARDS",
        routeSlug: "global_shell",
        overlayOrTab: "NotificationBell (Urgent / Alerts / Invasions)",
        viewMode: "drawer_list",
        responsiveBranch: "both",
        entryRole: "live_reward_item",
        placementDecision: "render_artwork",
        baselineRenderer: "NONE",
        baselineStatus: "text_only_missing_slot",
        baselineDefectSummary: "Urgent rewards, goal-matched live items, alerts, and invasion battle pay render text-only.",
        sourceFileRef: "src/app/layout/NotificationBell.tsx:375",
    },
    {
        surfaceId: "SURF-DOSSIER-HEADER-AND-HERO",
        routeSlug: "search_detail",
        overlayOrTab: "#search-detail Overview & Header",
        viewMode: "modal_hero_and_header",
        responsiveBranch: "both",
        entryRole: "inspected_entity_hero",
        placementDecision: "render_artwork",
        baselineRenderer: "Raw <img> + getSearchEntityImageUrl + Blueprint.webp",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Hits mutable GitHub master raw URL; Blueprint.webp (150x124) clips corner text under object-cover; double-stamps blueprint.png; dead Enemy filenames.",
        sourceFileRef: "src/pages/SearchDetail.tsx:1976,2320",
    },
    {
        surfaceId: "SURF-DOSSIER-CRAFTING-AND-USED-IN",
        routeSlug: "search_detail",
        overlayOrTab: "#search-detail Crafting Tree & Used In tabs",
        viewMode: "tree_and_list",
        responsiveBranch: "both",
        entryRole: "ingredient_and_output_row",
        placementDecision: "render_artwork",
        baselineRenderer: "DossierCatalogThumb",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Double-stamps blueprint.png over Blueprint.webp; misses ExportRecipes resultType.",
        sourceFileRef: "src/pages/SearchDetail.tsx:686,1165,2802,2930",
    },
    {
        surfaceId: "SURF-DOSSIER-HOW-TO-GET",
        routeSlug: "search_detail",
        overlayOrTab: "#search-detail How to Get tab (shared ItemAcquisitionMethods)",
        viewMode: "route_and_recipe_cards",
        responsiveBranch: "both",
        entryRole: "acquisition_recipe_relic_vendor",
        placementDecision: "render_artwork",
        baselineRenderer: "NONE",
        baselineStatus: "text_only_missing_slot",
        baselineDefectSummary: "AcquisitionCraftingMethods, AcquisitionRouteList, VoidSurplusRewards, and GroupedSourceList render text-only.",
        sourceFileRef: "src/components/acquisition/AcquisitionCraftingMethods.tsx:23",
    },
    {
        surfaceId: "SURF-CODEX-GRID",
        routeSlug: "codex",
        overlayOrTab: "Unified Codex Grid View",
        viewMode: "virtual_grid",
        responsiveBranch: "both",
        entryRole: "collectible_card",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(lg) + resolveCatalogMedia",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "1,357 blueprints show faint empty blueprint.png (e.g. Brysko/Dabormu BP); part BPs lack blueprint backing or show monograms; 450ms+1500ms idle delay.",
        sourceFileRef: "src/components/codex/CodexResultViews.tsx:342",
    },
    {
        surfaceId: "SURF-CODEX-LIST-AND-GROUP-CHILDREN",
        routeSlug: "codex",
        overlayOrTab: "Unified Codex List View & Grouped Children",
        viewMode: "virtual_list_and_nested",
        responsiveBranch: "both",
        entryRole: "collectible_row",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(md/xs) + resolveCatalogMedia",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Same generic blueprint.png, missing part BP composition, and artificial idle delay.",
        sourceFileRef: "src/components/codex/CodexResultViews.tsx:238,528",
    },
    {
        surfaceId: "SURF-CODEX-BULK-GOALS-MODAL",
        routeSlug: "codex",
        overlayOrTab: "CodexBulkGoalsModal (Will Be Added & Skipped)",
        viewMode: "modal_list",
        responsiveBranch: "both",
        entryRole: "goal_candidate_row",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(sm) on addable; NONE on skipped",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Skipped candidates omit thumbnails; addable blueprints lack blueprint composition.",
        sourceFileRef: "src/components/codex/CodexBulkGoalsModal.tsx:225,310",
    },
    {
        surfaceId: "SURF-INVENTORY-DESKTOP-ROWS",
        routeSlug: "inventory",
        overlayOrTab: "Inventory Virtualized Table",
        viewMode: "virtual_table",
        responsiveBranch: "desktop",
        entryRole: "inventory_row",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(sm) + ALL_BY_UNIQUE[r.path]?.imageName",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "100x Cipher Blueprint & 4x 100x Squad Restore Blueprints render '10'; Ash/Prime BPs show blank blueprint.png; part BPs show 'AS'.",
        sourceFileRef: "src/pages/inventory/inventoryTableSection.tsx:931",
    },
    {
        surfaceId: "SURF-INVENTORY-MOBILE-CARDS",
        routeSlug: "inventory",
        overlayOrTab: "Inventory Mobile Cards",
        viewMode: "virtual_cards",
        responsiveBranch: "mobile",
        entryRole: "inventory_card",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(md) + ALL_BY_UNIQUE[r.path]?.imageName",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Identical to desktop: misses ExportRecipes outputs and blueprint/part composition.",
        sourceFileRef: "src/pages/inventory/inventoryTableSection.tsx:468",
    },
    {
        surfaceId: "SURF-INVENTORY-DETAIL-PANEL",
        routeSlug: "inventory",
        overlayOrTab: "InventoryDetailPanel (Hero, Components, Abilities, Recipe Uses, Goal Needs)",
        viewMode: "detail_drawer",
        responsiveBranch: "both",
        entryRole: "detail_hero_and_related_items",
        placementDecision: "render_artwork",
        baselineRenderer: "Raw <img> via getEntityImageUrl on hero; NONE on components/abilities/uses",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Hero lacks blueprint composition & onError recovery; components, Warframe abilities, weapon recipe uses, and goal needs are text-only.",
        sourceFileRef: "src/pages/inventory/inventoryDetailPanel.tsx:227,423,655,734",
    },
    {
        surfaceId: "SURF-MODS-DESKTOP-AND-MOBILE",
        routeSlug: "mods",
        overlayOrTab: "Mods Table, Mobile Cards, Rivens Tab & CustomRivenModal",
        viewMode: "virtual_table_cards_and_modal",
        responsiveBranch: "both",
        entryRole: "mod_and_riven_entry",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(xs/md) on standard mods; NONE on Rivens & CustomRivenModal weapon picker",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Name-fallback collision risk on duplicate mod names; custom Rivens, Riven stacks, and Riven weapon picker are text-only.",
        sourceFileRef: "src/pages/Mods.tsx:1840,1942,2126",
    },
    {
        surfaceId: "SURF-ARCANES-DESKTOP-AND-MOBILE",
        routeSlug: "arcanes",
        overlayOrTab: "Arcanes Table & Mobile Cards",
        viewMode: "virtual_table_and_cards",
        responsiveBranch: "both",
        entryRole: "arcane_entry",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(xs/md) + ALL_ARCANES_BY_NAME[entry.name]",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Looks up by display name instead of path (collides on Arcane Fury / Steadfast; misses 22 Base/Tektolyst paths).",
        sourceFileRef: "src/pages/Arcanes.tsx:740,874",
    },
    {
        surfaceId: "SURF-DASHBOARD-MASTERY-FOCUS-AND-LIVE",
        routeSlug: "dashboard",
        overlayOrTab: "CommandDeck Mastery, MissionFocus Goals & LiveActivitiesCard Rewards",
        viewMode: "cards_and_tabs",
        responsiveBranch: "both",
        entryRole: "featured_item_and_live_reward",
        placementDecision: "render_artwork",
        baselineRenderer: "ItemThumb (object-cover, null when signed out) on CommandDeck; NONE on MissionFocus & LiveActivitiesCard",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Signed-out users get 1-letter category initials on CommandDeck; object-cover crops weapons; active goals & live Archon/Steel Path/Circuit/Alert/Invasion rewards are text-only.",
        sourceFileRef: "src/pages/dashboard/CommandDeck.tsx:26",
    },
    {
        surfaceId: "SURF-WORLD-STATE-VENDORS-ROTATIONS-DESCENDIA",
        routeSlug: "world-state",
        overlayOrTab: "Baro, Varzia, Darvo, Weekly Vendors, Steel Path, Circuit, Bounties, Alerts, Invasions, 1999 Calendar & Descendia",
        viewMode: "tabs_and_modals",
        responsiveBranch: "both",
        entryRole: "vendor_offering_and_rotation_reward",
        placementDecision: "render_artwork",
        baselineRenderer: "NONE",
        baselineStatus: "text_only_missing_slot",
        baselineDefectSummary: "Zero thumbnails across all World State traders, rotations, bounties, alerts, invasions, 1999 Calendar, and Descendia spoils.",
        sourceFileRef: "src/pages/WorldState.tsx:1251,2741,2898",
    },
    {
        surfaceId: "SURF-GOALS-CARDS-PICKER-REQUIREMENTS-TREES",
        routeSlug: "goals",
        overlayOrTab: "GoalCard, Add Goal Picker, Requirements Tab, Combined Tab & CraftingTreeModal",
        viewMode: "cards_picker_table_and_tree",
        responsiveBranch: "both",
        entryRole: "goal_and_ingredient_entry",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(sm) on GoalCard only; NONE on Picker, Requirements, Combined & Tree modals",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "GoalCard lacks blueprint composition; Add Goal Picker, ReqItemRow, Combined shopping list, and CraftingTreeModal are text-only.",
        sourceFileRef: "src/pages/Goals.tsx:96,559,842",
    },
    {
        surfaceId: "SURF-MASTERY-PLANNER",
        routeSlug: "mastery",
        overlayOrTab: "Mastery Rank Planner (4 tabs)",
        viewMode: "cards",
        responsiveBranch: "both",
        entryRole: "mastery_equipment_entry",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(md) + resolveCatalogMedia",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Delayed by 450ms+1500ms idle timer; misses Beast Claws / Exalted Lizzie / Sevagoth's Shadow.",
        sourceFileRef: "src/pages/Mastery.tsx:181",
    },
    {
        surfaceId: "SURF-PREREQUISITES-QUESTS-AND-UNLOCKS",
        routeSlug: "prereqs",
        overlayOrTab: "Prerequisites (Quests, Side Quests, Segments, Hubs, Systems)",
        viewMode: "cards",
        responsiveBranch: "both",
        entryRole: "quest_and_unlock_entry",
        placementDecision: "render_artwork",
        baselineRenderer: "NONE",
        baselineStatus: "text_only_missing_slot",
        baselineDefectSummary: "All 50 WFCD Quests and Orbiter Segments have verified WFCD icons yet Prerequisites renders text-only.",
        sourceFileRef: "src/pages/Prerequisites.tsx:250",
    },
    {
        surfaceId: "SURF-SYNDICATES-GRID-OFFERINGS-SIMARIS",
        routeSlug: "syndicates",
        overlayOrTab: "SyndicatesGrid, SyndicateDetailsModal (Sacrifices & Offerings) & SimarisSynthesisModal",
        viewMode: "grid_and_modals",
        responsiveBranch: "both",
        entryRole: "syndicate_emblem_offering_and_target",
        placementDecision: "render_artwork",
        baselineRenderer: "Local PNG on 21/24 syndicates; CatalogThumb on offerings/sacrifices; NONE on Simaris targets",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Fornax Alliance, Cleaving Glaive, and Nightcap lack iconFile; sacrifices use name-only lookup; offerings lack blueprint composition; Simaris targets are text-only.",
        sourceFileRef: "src/components/syndicates/SyndicatesGrid.tsx:173",
    },
    {
        surfaceId: "SURF-CHALLENGES-GRID",
        routeSlug: "challenges",
        overlayOrTab: "Challenges Achievement Grid",
        viewMode: "grid",
        responsiveBranch: "both",
        entryRole: "challenge_badge",
        placementDecision: "render_artwork",
        baselineRenderer: "Local PNG (src/assets/challenges/*.png)",
        baselineStatus: "working_partial",
        baselineDefectSummary: "219/219 visible challenges match local PNGs, but lacks onError guard.",
        sourceFileRef: "src/pages/Challenges.tsx:350",
    },
    {
        surfaceId: "SURF-ACCOUNT-PROFILE-TABS",
        routeSlug: "account-profile",
        overlayOrTab: "Account Profile (Equipment, Enemies, Scans, Abilities, Death Marks, Overview Honoria)",
        viewMode: "tables_and_cards",
        responsiveBranch: "both",
        entryRole: "profile_stat_and_scan_entry",
        placementDecision: "render_artwork",
        baselineRenderer: "NONE",
        baselineStatus: "text_only_missing_slot",
        baselineDefectSummary: "Equipment, Enemies, Codex Scans, Warframe Abilities, and Death Marks have exact Lotus paths/tags yet render zero artwork.",
        sourceFileRef: "src/pages/AccountProfile.tsx:1066,1113",
    },
    {
        surfaceId: "SURF-STAR-CHART-MAP-DROPS-AND-JUNCTIONS",
        routeSlug: "star-chart",
        overlayOrTab: "StarChartMap Planets, Node Drop Tables & Junction Rewards",
        viewMode: "svg_map_and_inspector",
        responsiveBranch: "both",
        entryRole: "planet_and_drop_reward",
        placementDecision: "render_artwork",
        baselineRenderer: "Local WebP/SVG on planets; CatalogThumb(xs) on drops; NONE on Junction rewards",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Drop table blueprints/relics lack blueprint/refinement art; Junction completion rewards are text-only.",
        sourceFileRef: "src/pages/starChart/StarChartMap.tsx:2146,2461,2509",
    },
    {
        surfaceId: "SURF-FARMING-REQUIREMENTS",
        routeSlug: "farming",
        overlayOrTab: "Farming Planner (Ready/In-Progress, Targeted, Overlap & FarmRightNowPanel)",
        viewMode: "cards_and_groups",
        responsiveBranch: "both",
        entryRole: "farming_target_and_currency",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb(sm/xs) on main items; NONE on FarmRightNowPanel, Relic pills & Currency chips",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "Blueprints lack product/part composition; FarmRightNowPanel targets and expanded route children are text-only.",
        sourceFileRef: "src/pages/Requirements.tsx:663,792,1619,1845",
    },
    {
        surfaceId: "SURF-RELIC-PLANNER-ALL-TABS",
        routeSlug: "relic-planner",
        overlayOrTab: "Relics Goals Tab, RelicFarming Tab, RelicRewardName Popover & VoidTraceCalc Tab",
        viewMode: "cards_tables_and_popover",
        responsiveBranch: "both",
        entryRole: "relic_and_reward_entry",
        placementDecision: "render_artwork",
        baselineRenderer: "CatalogThumb on Goals tab only; NONE on Farming, Popover & VoidTraceCalc",
        baselineStatus: "defective_missing_or_generic",
        baselineDefectSummary: "RELIC_ERA_FALLBACK_IMAGES points at 404 filenames; ignores refinement state; reward Prime BPs/parts lack blueprint backing; Farming/Popover/VoidTraceCalc have 0 thumbs.",
        sourceFileRef: "src/pages/Relics.tsx:158,273",
    },
    {
        surfaceId: "SURF-BUILD-PLANNER",
        routeSlug: "build-planner",
        overlayOrTab: "WeaponSelector, ModSlots/Picker, ArcaneSlots/Picker, RivenPicker, ExclusionList, SavedBuilds, OwnedMods & Compare",
        viewMode: "interactive_builder_and_pickers",
        responsiveBranch: "both",
        entryRole: "weapon_mod_arcane_riven_slot",
        placementDecision: "render_artwork",
        baselineRenderer: "NONE",
        baselineStatus: "text_only_missing_slot",
        baselineDefectSummary: "Zero weapon, mod, arcane, or Riven thumbnails anywhere in Build Planner.",
        sourceFileRef: "src/pages/tools/modBuilderPanels.tsx:202,482,632",
    },
    {
        surfaceId: "SURF-DELIBERATE-EXCEPTIONS",
        routeSlug: "handbook,intrinsics,portau-solver,komi-solver,imports,settings,diagnostics",
        overlayOrTab: "Prose articles, geometric Intrinsic rings, mini-game boards, system/import/settings controls",
        viewMode: "prose_and_system_ui",
        responsiveBranch: "both",
        entryRole: "non_catalog_or_inline_prose",
        placementDecision: "deliberate_prose_or_compact_control_exception",
        baselineRenderer: "SVG rings / mini-game SVG / clean prose",
        baselineStatus: "deliberate_exception",
        baselineDefectSummary: "Recorded deliberate exception per Master Prompt §3: preserve readable prose in Handbook, geometric discipline rings in Intrinsics, mini-game boards in Portau/Komi, and non-catalog system controls in Imports/Settings/Diagnostics.",
        sourceFileRef: "src/pages/Handbook.tsx:1",
    },
];

async function main() {
    const wfcdSync = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/.last-sync.json"), "utf8"));
    const peSync = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-public-export-plus/raw/.last-sync.json"), "utf8"));

    const treeRes = await fetch(`https://api.github.com/repos/WFCD/warframe-items/git/trees/${wfcdSync.sourceCommitSha}?recursive=1`);
    const treeJson = (await treeRes.json()) as { tree?: Array<{ type: string; path: string }> };
    const wfcdFiles = new Set(
        (treeJson.tree ?? [])
            .filter((t) => t.type === "blob" && t.path.startsWith("data/img/"))
            .map((t) => t.path.slice("data/img/".length)),
    );

    const allRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/All.json"), "utf8")) as Array<Record<string, unknown>>;
    const allByPath = new Map<string, Record<string, unknown>>();
    for (const r of allRaw) {
        if (typeof r.uniqueName === "string" && r.uniqueName) {
            allByPath.set(r.uniqueName, r);
        }
        if (Array.isArray(r.components)) {
            for (const c of r.components) {
                if (c && typeof c === "object" && typeof (c as Record<string, unknown>).uniqueName === "string") {
                    const cu = String((c as Record<string, unknown>).uniqueName);
                    if (!allByPath.has(cu)) allByPath.set(cu, c as Record<string, unknown>);
                }
            }
        }
    }

    const codexDoc = JSON.parse(
        zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "public/data/codex-index.v1.auto.json.gz"))).toString("utf8"),
    ) as { entries: Array<{ cid: string; path: string; name: string; cat: string }> };
    const codexSet = new Set(codexDoc.entries.map((e) => e.cid));

    const searchEntries = getCatalogSearchEntries();
    const searchPaths = new Set(searchEntries.map((s) => s.id));

    const entries = new Map<string, IndependentCatalogEntryRecord>();
    const reverseAliasToCanonical: Record<string, string> = {};
    const excludedNonPlayerRecords: Array<{ id: string; reason: string }> = [];

    const classifyBaseline = (imgName: string | undefined, hasLocalAsset = false): { state: IndependentCatalogEntryRecord["baselineState"]; detail: string } => {
        if (hasLocalAsset) return { state: "local_bundled_art", detail: "local_asset" };
        if (!imgName) return { state: "missing_no_image_field", detail: "no_imageName" };
        if (!wfcdFiles.has(imgName)) return { state: "dead_upstream_filename", detail: imgName };
        if (imgName === "blueprint.png") return { state: "generic_blank_blueprint", detail: imgName };
        if (/^Generic(?:Warframe|Gun|Weapon|Component|LandingCraft|Archwing)/i.test(imgName)) {
            return { state: "generic_shared_component", detail: imgName };
        }
        return { state: "dedicated_wfcd_art", detail: imgName };
    };

    // 1. FULL_CATALOG records (reconciling aliases)
    for (const rec of Object.values(FULL_CATALOG.recordsById)) {
        const canonicalId = String(getCanonicalCatalogId(rec.id));
        if (canonicalId !== String(rec.id)) {
            reverseAliasToCanonical[String(rec.id)] = canonicalId;
        }
        if (!rec.isDisplayable) {
            excludedNonPlayerRecords.push({
                id: String(rec.id),
                reason: rec.displayAliasOf ? `alias_of:${rec.displayAliasOf}` : "non_displayable_catalog_record",
            });
            continue;
        }
        const colonIdx = canonicalId.indexOf(":");
        const prefix = colonIdx >= 0 ? canonicalId.slice(0, colonIdx) : "items";
        const pathStr = colonIdx >= 0 ? canonicalId.slice(colonIdx + 1) : canonicalId;
        const rawWfcd = allByPath.get(pathStr);
        const imgName = typeof rawWfcd?.imageName === "string" ? rawWfcd.imageName.trim() : undefined;
        const isArcane = rec.categories.includes("Arcanes") || pathStr.includes("/CosmeticEnhancers/");
        const entityKind: IndependentCatalogEntryRecord["entityKind"] =
            prefix === "rivens"
                ? "riven_template"
                : prefix === "modsets"
                    ? "modset"
                    : isArcane
                        ? "arcane"
                        : prefix === "mods"
                            ? "mod"
                            : "item";

        // Skip duplicate item<->mod mirrors already represented by their canonical counterpart in Codex
        if (isArcane && prefix === "mods" && FULL_CATALOG.recordsById[`items:${pathStr}` as never]) {
            reverseAliasToCanonical[canonicalId] = `items:${pathStr}`;
            continue;
        }
        if (!isArcane && prefix === "items" && FULL_CATALOG.recordsById[`mods:${pathStr}` as never]) {
            reverseAliasToCanonical[canonicalId] = `mods:${pathStr}`;
            continue;
        }

        const base = classifyBaseline(imgName);
        entries.set(canonicalId, {
            canonicalId,
            rawPathOrKey: pathStr,
            displayName: rec.displayName,
            entityKind,
            category: rec.categories[0] ?? String(rawWfcd?.category ?? "Misc"),
            sources: ["FULL_CATALOG"],
            aliases: [],
            inCodex: codexSet.has(canonicalId),
            inSearch: searchPaths.has(pathStr),
            inInventory: prefix === "items",
            baselineState: base.state,
            baselineDetail: base.detail,
        });
    }

    // 2. Search entries not already in FULL_CATALOG (Enemies, Quests, Nodes, etc.)
    for (const s of searchEntries) {
        const prefixedItem = `items:${s.id}`;
        const prefixedMod = `mods:${s.id}`;
        const existingKey = entries.has(prefixedItem)
            ? prefixedItem
            : entries.has(prefixedMod)
                ? prefixedMod
                : reverseAliasToCanonical[prefixedItem] ?? reverseAliasToCanonical[prefixedMod];
        if (existingKey && entries.has(existingKey)) {
            const existing = entries.get(existingKey)!;
            if (!existing.sources.includes("CatalogSearch")) existing.sources.push("CatalogSearch");
            existing.inSearch = true;
            continue;
        }
        const rawWfcd = allByPath.get(s.id);
        const cat = String(rawWfcd?.category ?? s.category ?? "Misc");
        if (cat === "Node") {
            excludedNonPlayerRecords.push({ id: s.id, reason: "star_chart_mission_node_represented_by_planet" });
            continue;
        }
        const imgName = typeof rawWfcd?.imageName === "string" ? rawWfcd.imageName.trim() : undefined;
        const kind: IndependentCatalogEntryRecord["entityKind"] =
            cat === "Enemy" ? "enemy" : cat === "Quests" ? "quest" : s.kind === "mod" ? "mod" : s.kind === "arcane" ? "arcane" : "item";
        const cid = `${kind}:${s.id}`;
        const base = classifyBaseline(imgName);
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: s.id,
            displayName: s.name,
            entityKind: kind,
            category: cat,
            sources: ["CatalogSearch"],
            aliases: [s.id],
            inCodex: false,
            inSearch: true,
            inInventory: false,
            baselineState: base.state,
            baselineDetail: base.detail,
        });
    }

    // 3. Base Relics (data:relic/<era>/<code>)
    const relicsLean = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/_generated/relics-lean.auto.json"), "utf8")) as Array<{
        tier?: string;
        relicName?: string;
        state?: string;
    }>;
    for (const r of relicsLean) {
        if (r.state && r.state !== "Intact") continue;
        const era = String(r.tier ?? "").trim().toLowerCase();
        const code = String(r.relicName ?? "").trim().toLowerCase();
        if (!era || !code) continue;
        const cid = `data:relic/${era}/${code}`;
        if (entries.has(cid)) continue;
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: cid,
            displayName: `${r.tier} ${r.relicName} Relic`,
            entityKind: "relic_base",
            category: "Relics",
            sources: ["RelicsCatalog"],
            aliases: [],
            inCodex: false,
            inSearch: false,
            inInventory: false,
            baselineState: "dead_upstream_filename",
            baselineDetail: `${era}-intact.png (404 in RELIC_ERA_FALLBACK_IMAGES before meta hydration)`,
        });
    }

    // 4. WFCD Enemies & Codex Scan Identities (Account Profile)
    const enemiesRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/Enemy.json"), "utf8")) as Array<Record<string, unknown>>;
    for (const en of enemiesRaw) {
        const u = String(en.uniqueName ?? "");
        if (!u) continue;
        const cid = `enemy:${u}`;
        if (entries.has(cid)) {
            entries.get(cid)!.sources.push("AccountProfile:Enemies");
            continue;
        }
        const imgName = typeof en.imageName === "string" ? en.imageName : undefined;
        const base = classifyBaseline(imgName);
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: u,
            displayName: String(en.name ?? u),
            entityKind: "enemy",
            category: "Enemy",
            sources: ["AccountProfile:Enemies"],
            aliases: [u],
            inCodex: false,
            inSearch: searchPaths.has(u),
            inInventory: false,
            baselineState: base.state,
            baselineDetail: base.detail,
        });
    }

    const scanIdentities = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/_generated/codex-scan-identities.auto.json"), "utf8")) as Record<
        string,
        { displayName?: string; kind?: string }
    >;
    for (const [scanPath, meta] of Object.entries(scanIdentities)) {
        if (entries.has(`enemy:${scanPath}`) || entries.has(`items:${scanPath}`)) continue;
        const cid = `scan:${scanPath}`;
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: scanPath,
            displayName: meta.displayName ?? scanPath,
            entityKind: "codex_scan",
            category: meta.kind ?? "codex-object",
            sources: ["AccountProfile:Scans"],
            aliases: [scanPath],
            inCodex: false,
            inSearch: false,
            inInventory: false,
            baselineState: "missing_no_image_field",
            baselineDetail: "no_scan_icon_wired",
        });
    }

    // 5. Warframe Abilities (Warframes.json abilities[] + ExportAbilities)
    const warframesRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/Warframes.json"), "utf8")) as Array<Record<string, unknown>>;
    for (const wf of warframesRaw) {
        const abilities = Array.isArray(wf.abilities) ? (wf.abilities as Array<Record<string, unknown>>) : [];
        for (const ab of abilities) {
            const u = String(ab.uniqueName ?? "");
            if (!u) continue;
            const cid = `ability:${u}`;
            if (entries.has(cid)) continue;
            const imgName = typeof ab.imageName === "string" ? ab.imageName : undefined;
            const base = classifyBaseline(imgName);
            entries.set(cid, {
                canonicalId: cid,
                rawPathOrKey: u,
                displayName: String(ab.name ?? u),
                entityKind: "ability",
                category: "Abilities",
                sources: ["Warframes.abilities", "AccountProfile:Abilities", "InventoryDetail:Abilities"],
                aliases: [u],
                inCodex: false,
                inSearch: false,
                inInventory: false,
                baselineState: base.state,
                baselineDetail: `${base.detail} (not rendered in UI)`,
            });
        }
    }

    // 6. Quests (Quests.json)
    const questsRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/Quests.json"), "utf8")) as Array<Record<string, unknown>>;
    for (const q of questsRaw) {
        const u = String(q.uniqueName ?? "");
        if (!u) continue;
        const cid = `quest:${u}`;
        if (entries.has(cid)) continue;
        const imgName = typeof q.imageName === "string" ? q.imageName : undefined;
        const base = classifyBaseline(imgName);
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: u,
            displayName: String(q.name ?? u),
            entityKind: "quest",
            category: "Quests",
            sources: ["Prerequisites:Quests", "Quests.json"],
            aliases: [u],
            inCodex: false,
            inSearch: searchPaths.has(u),
            inInventory: false,
            baselineState: base.state,
            baselineDetail: base.detail,
        });
    }

    // 7. Challenges (visible)
    const chalsObj = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/_generated/challenges-lean.auto.json"), "utf8")) as Record<
        string,
        { uniqueName: string; name?: string; icon?: string; hidden?: boolean }
    >;
    const localChalSet = new Set(fs.readdirSync(path.join(ROOT, "src/assets/challenges")).map((f) => f.toLowerCase()));
    for (const c of Object.values(chalsObj)) {
        if (c.hidden || !c.name) continue;
        const cid = `challenge:${c.uniqueName}`;
        const baseFile = (c.icon ?? "").split("/").pop()?.toLowerCase() ?? "";
        const hasLocal = Boolean(baseFile && localChalSet.has(baseFile));
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: c.uniqueName,
            displayName: c.name,
            entityKind: "challenge",
            category: "Challenges",
            sources: ["Challenges"],
            aliases: [c.uniqueName],
            inCodex: false,
            inSearch: false,
            inInventory: false,
            baselineState: hasLocal ? "local_bundled_art" : "missing_no_image_field",
            baselineDetail: hasLocal ? baseFile : "missing_challenge_png",
        });
    }

    // 8. Canonical Syndicates (24)
    const syndSrc = fs.readFileSync(path.join(ROOT, "src/components/syndicates/syndicateData.ts"), "utf8");
    const localSyndSet = new Set(fs.readdirSync(path.join(ROOT, "src/assets/syndicates")));
    for (const [key, syndId] of Object.entries(SY)) {
        const blockRe = new RegExp(`SY\\.${key}[\\s\\S]{0,360}?(?:iconFile:\\s*"([^"]+)")?`);
        const match = syndSrc.match(blockRe);
        const iconFile = match?.[1];
        const hasLocal = Boolean(iconFile && localSyndSet.has(iconFile));
        entries.set(`syndicate:${syndId}`, {
            canonicalId: `syndicate:${syndId}`,
            rawPathOrKey: syndId,
            displayName: key,
            entityKind: "syndicate",
            category: "Syndicates",
            sources: ["Syndicates"],
            aliases: [syndId],
            inCodex: false,
            inSearch: false,
            inInventory: false,
            baselineState: hasLocal ? "local_bundled_art" : "missing_no_image_field",
            baselineDetail: hasLocal ? iconFile! : "missing_syndicate_iconFile",
        });
    }

    // 9. Abstract Currencies & Focus Schools
    const currencies = [
        ["currency:credits", "Credits"],
        ["currency:platinum", "Platinum"],
        ["currency:endo", "Endo"],
        ["currency:regal-aya", "Regal Aya"],
        ["currency:nightwave-cred", "Nightwave Cred"],
        ["currency:judgement-points", "Judgement Points"],
        ["currency:standing", "Syndicate Standing"],
    ] as const;
    for (const [cid, label] of currencies) {
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: cid,
            displayName: label,
            entityKind: "currency",
            category: "Currencies",
            sources: ["Farming", "Syndicates", "WorldState"],
            aliases: [],
            inCodex: false,
            inSearch: false,
            inInventory: false,
            baselineState: "missing_no_image_field",
            baselineDetail: "abstract_currency_text_only",
        });
    }

    const focusSchools = [
        ["focus:AP_ATTACK", "Madurai"],
        ["focus:AP_DEFENSE", "Vazarin"],
        ["focus:AP_TACTIC", "Naramon"],
        ["focus:AP_POWER", "Zenurik"],
        ["focus:AP_WARD", "Unairu"],
    ] as const;
    for (const [cid, label] of focusSchools) {
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: cid,
            displayName: label,
            entityKind: "focus_school",
            category: "FocusSchools",
            sources: ["AccountProfile"],
            aliases: [],
            inCodex: false,
            inSearch: false,
            inInventory: false,
            baselineState: "local_bundled_art",
            baselineDetail: "src/assets/polarities/*_Pol.svg",
        });
    }

    // 10. Star Chart Planets & Regions with dedicated map art
    const publicPlanets = new Set(fs.readdirSync(path.join(ROOT, "public/planets")).map((f) => f.toLowerCase()));
    for (const p of STAR_CHART_PLANETS) {
        const cid = `starchart:${p.id}`;
        const slug = p.name.replace(/\s+/g, "_").toLowerCase();
        const hasArt = publicPlanets.has(`${slug}.webp`) || publicPlanets.has(`${slug}.svg`) || p.id.startsWith("hub:");
        entries.set(cid, {
            canonicalId: cid,
            rawPathOrKey: p.id,
            displayName: p.name,
            entityKind: "star_chart_body",
            category: p.kind,
            sources: ["StarChart"],
            aliases: [p.id],
            inCodex: false,
            inSearch: false,
            inInventory: false,
            baselineState: hasArt ? "local_bundled_art" : "missing_no_image_field",
            baselineDetail: p.kind,
        });
    }

    // Populate reverse aliases onto canonical records
    for (const [aliasId, targetCid] of Object.entries(reverseAliasToCanonical)) {
        const rec = entries.get(targetCid);
        if (rec && !rec.aliases.includes(aliasId)) rec.aliases.push(aliasId);
    }

    const allEntries = [...entries.values()].sort((a, b) => a.canonicalId.localeCompare(b.canonicalId));
    const byEntityKind: Record<string, number> = {};
    const byBaselineState: Record<string, number> = {};
    const byKindAndState: Record<string, Record<string, number>> = {};

    for (const e of allEntries) {
        byEntityKind[e.entityKind] = (byEntityKind[e.entityKind] ?? 0) + 1;
        byBaselineState[e.baselineState] = (byBaselineState[e.baselineState] ?? 0) + 1;
        byKindAndState[e.entityKind] ??= {};
        byKindAndState[e.entityKind][e.baselineState] = (byKindAndState[e.entityKind][e.baselineState] ?? 0) + 1;
    }

    const outDir = path.join(ROOT, "scripts/data/catalog-media");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
        path.join(outDir, "baseline-entry-inventory.v1.json.gz"),
        zlib.gzipSync(
            JSON.stringify(
                {
                    schemaVersion: 1,
                    baselineCommitSha: "0552192621f053bcdec10bbf5691245371027041",
                    deployedPagesBuildId: "ad15602a",
                    upstreamCommits: {
                        warframeItems: wfcdSync.sourceCommitSha,
                        publicExportPlus: peSync.sourceCommitSha,
                    },
                    totalExpectedCanonicalEntries: allEntries.length,
                    totalReverseAliases: Object.keys(reverseAliasToCanonical).length,
                    totalAuditedExclusions: excludedNonPlayerRecords.length,
                    byEntityKind,
                    byBaselineState,
                    byKindAndState,
                    entries: allEntries,
                    reverseAliasToCanonical,
                    excludedNonPlayerRecords,
                },
                null,
                2,
            ),
            { level: 9 },
        ),
    );

    const evidenceDir = path.join(ROOT, "docs/product/evidence");
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(
        path.join(evidenceDir, "catalog-entry-inventory.baseline.json"),
        `${JSON.stringify(
            {
                schemaVersion: 1,
                generatedAt: "2026-12-22T17:00:00.000Z",
                baselineCommitSha: "0552192621f053bcdec10bbf5691245371027041",
                deployedPagesBuildId: "ad15602a",
                upstreamCommits: {
                    warframeItems: wfcdSync.sourceCommitSha,
                    publicExportPlus: peSync.sourceCommitSha,
                },
                fullInventoryArchive: "scripts/data/catalog-media/baseline-entry-inventory.v1.json.gz",
                totalExpectedCanonicalEntries: allEntries.length,
                totalReverseAliases: Object.keys(reverseAliasToCanonical).length,
                totalAuditedExclusions: excludedNonPlayerRecords.length,
                byEntityKind,
                byBaselineState,
                byKindAndState,
            },
            null,
            2,
        )}\n`,
    );

    const surfaceSummary = {
        schemaVersion: 1,
        generatedAt: "2026-12-22T17:00:00.000Z",
        baselineCommitSha: "0552192621f053bcdec10bbf5691245371027041",
        deployedPagesBuildId: "ad15602a",
        totalSurfaces: DISPLAY_SURFACES.length,
        byBaselineStatus: DISPLAY_SURFACES.reduce<Record<string, number>>((acc, s) => {
            acc[s.baselineStatus] = (acc[s.baselineStatus] ?? 0) + 1;
            return acc;
        }, {}),
        surfaces: DISPLAY_SURFACES,
    };
    fs.writeFileSync(
        path.join(evidenceDir, "catalog-display-inventory.baseline.json"),
        `${JSON.stringify(surfaceSummary, null, 2)}\n`,
    );

    console.log(
        JSON.stringify(
            {
                totalExpectedCanonicalEntries: allEntries.length,
                totalReverseAliases: Object.keys(reverseAliasToCanonical).length,
                totalAuditedExclusions: excludedNonPlayerRecords.length,
                byEntityKind,
                byBaselineState,
                totalDisplaySurfaces: DISPLAY_SURFACES.length,
                displayByBaselineStatus: surfaceSummary.byBaselineStatus,
            },
            null,
            2,
        ),
    );
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
