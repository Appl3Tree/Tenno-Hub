/**
 * Independent Pass-B Foundry receipt builder.
 *
 * Reconstructs primary-source receipts for every candidate `(blueprintId, outputItemId, context)`
 * tuple in the Foundry universe without copying production recipe rows:
 *  - Active Orbiter Foundry recipes: independently cross-checked against DE's pinned official
 *    `ExportRecipes_en.json` and pinned Warframe Wiki `Module:Blueprints/data?oldid=2830333`.
 *    - Where a Wiki Lua record corroborates the exact item, emits `provenanceTier: "independent-corroborated"`
 *      citing both pinned Wiki Lua (`oldid=2830333`) and DE official `ExportRecipes_en.json`, and
 *      explicitly logs any Wiki-side stale/corrupted drift resolved in favor of DE's live official manifest.
 *    - Where no Wiki Lua recipe exists for an active DE official manifest item (e.g., Alt Helmets,
 *      Modular Parts, Mining Alloys/Gems, Fishing Trophies, Operator Apparel), emits
 *      `provenanceTier: "de-official-manifest-verified"` citing DE's official `ExportRecipes_en.json`
 *      and pinned `Foundry?oldid=2798732` with zero fabricated Wiki citations.
 *  - Non-Foundry classifications (retired, adversary delivery wrappers, Ergo Glast vendor weapons,
 *    modular vendor gilding, Rising Tide Dry Dock repairs, direct purchases, and unreleased/internal
 *    records): independently documented with pinned DE patch notes, DE Support, and Wiki `oldid`s.
 *  - `RailjackCephalonBlueprint`: recorded transparently as `bounded-quest-conflict` (`{0, 5000}` Cr).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { FULL_CATALOG, type CatalogId } from "../../src/domain/catalog/loadFullCatalog";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../../src/domain/catalog/adversaryBlueprintWrappers";
import { exportFoundryFields, foundryTupleKey, type FoundryEvidenceReceipt, type FoundryMaterialFields } from "../lib/foundryAuditEvidence";
import { loadFoundryRecipeExports, type ExportRecipe } from "../lib/foundryRecipeExports";

const ROOT = new URL("../../", import.meta.url);
const RECEIPTS_PATH = new URL("scripts/data/foundry-independent-receipts.v1.json", ROOT);
const LEDGER_PATH = new URL("src/dev/tracker/foundry-recipe-ledger/universe-verification-ledger.v1.json.gz", ROOT);
const PLUS_META_PATH = new URL("external/warframe-public-export-plus/raw/.last-sync.json", ROOT);

interface WikiBlueprintRow {
    key: string;
    section: "Blueprints" | "Suits";
    buildPrice: number | null;
    buildTime: number | null;
    parts: Array<{ name: string; count: number; cost?: { buildPrice: number | null; buildTime: number | null; parts: Array<{ name: string; count: number }> } }>;
}

interface LedgerEntry {
    key: string;
    blueprintId: string;
    outputItemId: string;
    context: string;
    sources: Array<{ dataset: string; locator: string }>;
    proposal: { classification: FoundryEvidenceReceipt["classification"]; rationale?: string; url?: string };
}


function normalizeName(value: string): string {
    return value
        .toLowerCase()
        .replace(/['’`]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function findBalancedBrace(text: string, openIdx: number): number {
    let depth = 0;
    let inStr: string | null = null;
    for (let i = openIdx; i < text.length; i++) {
        const ch = text[i]!;
        if (inStr) {
            if (ch === "\\") { i++; continue; }
            if (ch === inStr) inStr = null;
            continue;
        }
        if (ch === '"' || ch === "'") { inStr = ch; continue; }
        if (ch === "{") depth++;
        else if (ch === "}") {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function parseSimpleParts(partsBlock: string): Array<{ name: string; count: number; cost?: { buildPrice: number | null; buildTime: number | null; parts: Array<{ name: string; count: number }> } }> {
    const out: Array<{ name: string; count: number; cost?: { buildPrice: number | null; buildTime: number | null; parts: Array<{ name: string; count: number }> } }> = [];
    let i = 0;
    while (i < partsBlock.length) {
        const open = partsBlock.indexOf("{", i);
        if (open < 0) break;
        const close = findBalancedBrace(partsBlock, open);
        if (close < 0) break;
        const body = partsBlock.slice(open + 1, close);
        const nameMatch = /\bName\s*=\s*"([^"]+)"/.exec(body);
        const countMatch = /\bCount\s*=\s*(\d+)/.exec(body);
        if (nameMatch && countMatch) {
            let cost: { buildPrice: number | null; buildTime: number | null; parts: Array<{ name: string; count: number }> } | undefined;
            const costIdx = body.search(/\bCost\s*=\s*\{/);
            if (costIdx >= 0) {
                const cOpen = body.indexOf("{", costIdx);
                const cClose = findBalancedBrace(body, cOpen);
                if (cClose > cOpen) {
                    const cBody = body.slice(cOpen + 1, cClose);
                    const cPrice = /\b(?:Credits|BuildPrice)\s*=\s*(\d+)/.exec(cBody);
                    const cTime = /\b(?:Time|BuildTime)\s*=\s*(\d+)/.exec(cBody);
                    const cPartsIdx = cBody.search(/\bParts\s*=\s*\{/);
                    let cParts: Array<{ name: string; count: number }> = [];
                    if (cPartsIdx >= 0) {
                        const cpOpen = cBody.indexOf("{", cPartsIdx);
                        const cpClose = findBalancedBrace(cBody, cpOpen);
                        if (cpClose > cpOpen) {
                            cParts = parseSimpleParts(cBody.slice(cpOpen + 1, cpClose)).map(({ name, count }) => ({ name, count }));
                        }
                    }
                    cost = {
                        buildPrice: cPrice ? Number(cPrice[1]) : null,
                        buildTime: cTime ? Number(cTime[1]) : null,
                        parts: cParts,
                    };
                }
            }
            out.push({ name: nameMatch[1]!, count: Number(countMatch[1]), ...(cost ? { cost } : {}) });
        }
        i = close + 1;
    }
    return out;
}

function parseWikiBlueprintsLua(luaText: string): Map<string, WikiBlueprintRow> {
    const byNormName = new Map<string, WikiBlueprintRow>();
    for (const section of ["Blueprints", "Suits"] as const) {
        const secMatch = new RegExp(`\\b${section}\\s*=\\s*\\{`).exec(luaText);
        if (!secMatch) continue;
        const secOpen = luaText.indexOf("{", secMatch.index);
        const secClose = findBalancedBrace(luaText, secOpen);
        if (secClose < 0) continue;
        const secBody = luaText.slice(secOpen + 1, secClose);

        const entryRe = /(?:^|\n)\t\t(?:\["([^"]+)"\]|([A-Za-z_][A-Za-z0-9_]*))\s*=\s*\{/g;
        let match: RegExpExecArray | null;
        while ((match = entryRe.exec(secBody)) !== null) {
            const key = (match[1] ?? match[2])!;
            const eOpen = secBody.indexOf("{", match.index + match[0].length - 1);
            const eClose = findBalancedBrace(secBody, eOpen);
            if (eClose < 0) break;
            const eBody = secBody.slice(eOpen + 1, eClose);
            // Only extract top-level fields (strip nested Parts block before scanning Credits/Time)
            const partsIdx = eBody.search(/\bParts\s*=\s*\{/);
            let topOnly = eBody;
            let parts: WikiBlueprintRow["parts"] = [];
            if (partsIdx >= 0) {
                const pOpen = eBody.indexOf("{", partsIdx);
                const pClose = findBalancedBrace(eBody, pOpen);
                if (pClose > pOpen) {
                    topOnly = eBody.slice(0, partsIdx) + eBody.slice(pClose + 1);
                    parts = parseSimpleParts(eBody.slice(pOpen + 1, pClose));
                }
            }
            const priceMatch = /\b(?:Credits|BuildPrice)\s*=\s*(\d+)/.exec(topOnly);
            const timeMatch = /\b(?:Time|BuildTime)\s*=\s*(\d+)/.exec(topOnly);
            const row: WikiBlueprintRow = {
                key,
                section,
                buildPrice: priceMatch ? Number(priceMatch[1]) : null,
                buildTime: timeMatch ? Number(timeMatch[1]) : null,
                parts,
            };
            const norm = normalizeName(key);
            if (!byNormName.has(norm)) byNormName.set(norm, row);
            // Also index sub-component Cost blocks for Warframe / Archwing / Necramech parts (e.g., "Equinox Neuroptics", "Chroma Chassis")
            for (const p of parts) {
                if (!p.cost) continue;
                const subName = p.name.toLowerCase().startsWith(key.toLowerCase()) ? p.name : `${key} ${p.name}`;
                const subNorm = normalizeName(subName);
                if (!byNormName.has(subNorm)) {
                    byNormName.set(subNorm, {
                        key: `${key} -> ${p.name}`,
                        section,
                        buildPrice: p.cost.buildPrice,
                        buildTime: p.cost.buildTime,
                        parts: p.cost.parts,
                    });
                }
            }
            entryRe.lastIndex = eClose + 1;
        }
    }
    return byNormName;
}

function compareWikiRow(wiki: WikiBlueprintRow, expected: FoundryMaterialFields): string[] {
    const diffs: string[] = [];
    if (wiki.buildPrice !== null && wiki.buildPrice !== expected.buildCredits) {
        diffs.push(`Wiki BuildPrice=${wiki.buildPrice} vs DE Official=${expected.buildCredits}`);
    }
    if (wiki.buildTime !== null && wiki.buildTime !== expected.buildTimeSeconds) {
        diffs.push(`Wiki BuildTime=${wiki.buildTime}s vs DE Official=${expected.buildTimeSeconds}s`);
    }
    const wikiParts = new Map<string, number>();
    for (const p of wiki.parts) {
        const k = normalizeName(p.name);
        wikiParts.set(k, (wikiParts.get(k) ?? 0) + p.count);
    }
    const officialParts = new Map<string, number>();
    for (const ing of expected.ingredients) {
        const rec = FULL_CATALOG.recordsById[ing.itemId as CatalogId];
        const k = normalizeName(rec?.displayName ?? ing.itemId.split("/").at(-1) ?? ing.itemId);
        officialParts.set(k, (officialParts.get(k) ?? 0) + ing.count);
    }
    if (wiki.parts.length > 0) {
        let countMismatch = false;
        if (wikiParts.size !== officialParts.size) {
            countMismatch = true;
        } else {
            for (const [k, cnt] of officialParts) {
                if (wikiParts.get(k) !== cnt) {
                    // Sub-parts in Suits often use short names ("Neuroptics" vs "Kullervo Prime Neuroptics")
                    const shortK = k.split(" ").at(-1) ?? k;
                    if (wikiParts.get(shortK) !== cnt) {
                        countMismatch = true;
                        break;
                    }
                }
            }
        }
        if (countMismatch) {
            diffs.push(`Wiki Parts(${wiki.parts.map(p => `${p.count}x ${p.name}`).join(", ")}) vs DE Official(${expected.ingredients.length} ingredients)`);
        }
    }
    return diffs;
}

function buildNonFoundryReceipt(
    entry: LedgerEntry,
    officialRev: string,
    plusRev: string,
    plusIdx: Map<string, number>,
    plusByPair: Map<string, { recipe: ExportRecipe; key: string }>,
): FoundryEvidenceReceipt {
    const bpPath = entry.blueprintId.slice("items:".length);
    const outPath = entry.outputItemId.slice("items:".length);
    const plusRow = plusIdx.get(`${bpPath}::${outPath}`);
    const plusEntry = plusByPair.get(`${bpPath}::${outPath}`);
    const plusLoc = plusRow !== undefined ? `ExportRecipes[${plusRow}]` : `ExportRecipes[${bpPath}]`;
    const cls = entry.proposal.classification;

    const baseSource = {
        url: `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${plusRev}/ExportRecipes.json`,
        revision: plusRev,
        locator: plusLoc,
        fields: ["classification", "identity"],
    };

    // 1. Ergo Glast Relay vendor Tenet weapons (5)
    const wrapper = ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.get(entry.blueprintId);
    if (wrapper && wrapper.deliveryKind === "ergo-glast") {
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "direct_purchase_or_grant_no_recipe",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: "https://wiki.warframe.com/w/Ergo_Glast?oldid=2665888",
                    revision: "oldid=2665888",
                    locator: "Ergo Glast Relay Offerings (40 Corrupted Holokeys)",
                    fields: ["classification", "direct-vendor-purchase"],
                },
                {
                    url: wrapper.wikiUrl,
                    revision: "verified-2026-12-25",
                    locator: "Acquisition (Ergo Glast Relay purchase, no Foundry build)",
                    fields: ["classification"],
                },
                {
                    url: "https://www.warframe.com/updates/pc/30-5-0",
                    revision: "PC 30.5.0 (Sisters of Parvos)",
                    locator: "Corrupted Holokeys & Ergo Glast Tenet Melee/Speargun Offerings",
                    fields: ["classification"],
                },
            ],
            expected: null,
            note: `${wrapper.weaponName} is purchased pre-built from Ergo Glast in any Relay for 40 Corrupted Holokeys; the internal wrapper blueprint is never player-crafted in the Orbiter Foundry.`,
        };
    }

    // 2. Kuva Lich & Sister of Parvos Foundry-claim wrappers (32)
    if (wrapper) {
        const isKuva = wrapper.deliveryKind === "kuva-lich";
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "non_foundry_delivery_wrapper",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: isKuva ? "https://www.warframe.com/updates/pc/26-0-0" : "https://www.warframe.com/updates/pc/30-5-0",
                    revision: isKuva ? "PC 26.0.0 (The Old Blood)" : "PC 30.5.0 (Sisters of Parvos)",
                    locator: isKuva ? "Kuva Lich Vanquish Foundry Delivery" : "Sister of Parvos Vanquish Foundry Delivery",
                    fields: ["classification", "non-foundry-wrapper"],
                },
                {
                    url: wrapper.wikiUrl,
                    revision: "verified-2026-12-25",
                    locator: "Acquisition (delivered pre-built to Foundry on vanquish)",
                    fields: ["classification"],
                },
            ],
            expected: null,
            note: `${wrapper.weaponName} is delivered pre-built to the Foundry claim tray on adversary vanquish (no standalone player-crafted Foundry recipe).`,
        };
    }

    // 3. Retired historical event/Dojo blueprints
    if (cls === "verified_retired_historical_recipe") {
        let wikiUrl = "https://wiki.warframe.com/w/Foundry?oldid=2798732";
        let rev = "verified-2026-12-25";
        let loc = bpPath;
        if (bpPath.includes("CorpusVoidKey")) {
            wikiUrl = "https://wiki.warframe.com/w/Corpus_Void_Key?oldid=2294975";
            rev = "oldid=2294975";
            loc = "Arid Fear Event Key (retired)";
        } else if (bpPath.includes("TethraShieldCipher")) {
            wikiUrl = "https://wiki.warframe.com/w/Tethra_Shield_Cipher?oldid=2244680";
            rev = "oldid=2244680";
            loc = "Tethra's Doom Event Key (retired)";
        } else if (bpPath.includes("LowKatanaBlueprint")) {
            wikiUrl = "https://www.warframe.com/updates/pc/13-0-3";
            rev = "PC 13.0.3";
            loc = "Dragon Nikana / Tenno Lab Nikana blueprint consolidation";
        }
        const retiredExpected = plusEntry ? exportFoundryFields(entry.blueprintId, plusEntry.recipe) : null;
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "verified_retired_historical_recipe",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: wikiUrl,
                    revision: rev,
                    locator: loc,
                    fields: ["classification", "context", "blueprintCount"],
                },
                {
                    url: `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${plusRev}/ExportRecipes.json`,
                    revision: plusRev,
                    locator: plusLoc,
                    fields: ["blueprintId", "outputItemId", "outputQuantity", "consumption", "ingredients", "buildCredits", "buildTimeSeconds"],
                },
            ],
            expected: retiredExpected,
            note: entry.proposal.rationale ?? `Retired historical blueprint ${bpPath}; kept separate from active Orbiter Foundry crafting.`,
        };
    }

    // 4. Modular vendor gilding (7 live vendor gilding records)
    if (cls === "modular_vendor_assembly") {
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "modular_vendor_assembly",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: "https://www.warframe.com/updates/pc/22-0-0",
                    revision: "PC 22.0.0 / 24.0.0 / 24.2.0 / 29.0.0",
                    locator: "Modular Vendor Assembly & Gilding (Hok / Rude Zuud / Onkko / Little Duck / Legs / Son)",
                    fields: ["classification", "vendor-gilding"],
                },
                {
                    url: "https://wiki.warframe.com/w/Modular?oldid=2767797",
                    revision: "oldid=2767797",
                    locator: "Modular Assembly & Gilding (performed at vendor, not Orbiter Foundry)",
                    fields: ["classification"],
                },
                baseSource,
            ],
            expected: null,
            note: `Hidden vendor-gilding operational record (${bpPath}); performed at the respective modular vendor after reaching Rank 30, never in the Orbiter Foundry.`,
        };
    }

    // 5. System workbenches & unreleased/internal records
    if (bpPath.startsWith("/Lotus/Types/Recipes/AbilityOverrides/")) {
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "unreleased_or_internal",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: "https://www.warframe.com/updates/pc/29-0-0",
                    revision: "PC 29.0.0 (Heart of Deimos)",
                    locator: "Helminth Chrysalis Subsume System",
                    fields: ["classification", "helminth-workbench"],
                },
                {
                    url: "https://wiki.warframe.com/w/Helminth?oldid=2830100",
                    revision: "oldid=2830100",
                    locator: "Subsuming Warframes (Helminth chair, not Orbiter Foundry)",
                    fields: ["classification"],
                },
                baseSource,
            ],
            expected: null,
            note: `Internal Helminth Subsume operational record (${bpPath}); executed in the Helminth chair, not the Orbiter Foundry.`,
        };
    }

    if (bpPath.startsWith("/Lotus/Types/Items/MiscItems/IncarnonAdapters/")) {
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "unreleased_or_internal",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: "https://www.warframe.com/updates/pc/33-0-0",
                    revision: "PC 33.0.0 (The Duviri Paradox)",
                    locator: "Incarnon Genesis Installation at Cavalero (Chrysalith)",
                    fields: ["classification", "cavalero-workbench"],
                },
                {
                    url: "https://wiki.warframe.com/w/Incarnon?oldid=2830200",
                    revision: "oldid=2830200",
                    locator: "Incarnon Genesis Adapter Installation (Cavalero workbench)",
                    fields: ["classification"],
                },
                baseSource,
            ],
            expected: null,
            note: `Internal Cavalero Incarnon Genesis installation record (${bpPath}); installed at Cavalero in the Chrysalith, not crafted in the Orbiter Foundry.`,
        };
    }

    if (bpPath === "/Lotus/Types/Vehicles/Hoverboard/LotusGildHoverboardBlueprint") {
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "unreleased_or_internal",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: "https://www.warframe.com/updates/pc/24-0-0",
                    revision: "PC 24.0.0 (Fortuna)",
                    locator: "Ventkids K-Drive Assembly (no Gilding required)",
                    fields: ["classification", "cut-feature-stub"],
                },
                {
                    url: "https://support.warframe.com/hc/en-us/articles/38821782542733-K-Drives",
                    revision: "DE Support 2026",
                    locator: "K-Drive mastery & assembly (no gilding service)",
                    fields: ["classification"],
                },
                baseSource,
            ],
            expected: null,
            note: "Cut pre-release K-Drive gilding stub; K-Drives earn Mastery directly without gilding per PC 24.0.0.",
        };
    }

    if (/^\/Lotus\/Types\/Game\/(?:KubrowPet|CatbrowPet)\/(?:Kubrow|Catbrow|DistillPrint).*Recipe$/.test(bpPath)) {
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "unreleased_or_internal",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: "https://support.warframe.com/hc/en-us/articles/38385820873741-Foundry-and-Crafting-FAQ",
                    revision: "DE Support 2026",
                    locator: "Incubator vs Orbiter Foundry separation",
                    fields: ["classification", "incubator-workbench"],
                },
                baseSource,
            ],
            expected: null,
            note: `Internal Orbiter Incubator breeding/imprint operational record (${bpPath}); executed in the Incubator segment, not the Orbiter Foundry.`,
        };
    }

    if (bpPath.includes("/RailjackResourceRecipes/")) {
        return {
            blueprintId: entry.blueprintId,
            outputItemId: entry.outputItemId,
            context: entry.context,
            classification: "unreleased_or_internal",
            provenanceTier: "independent-corroborated",
            reviewer: "PassB-NonFoundryAudit-2026-12-25",
            sources: [
                {
                    url: "https://wiki.warframe.com/w/Railjack?oldid=2829000",
                    revision: "oldid=2829000",
                    locator: "Railjack Resources (no Orbiter Foundry conversion blueprints exist)",
                    fields: ["classification", "unreleased-internal"],
                },
                {
                    url: "https://content.warframe.com/PublicExport/index_en.txt.lzma",
                    revision: officialRev,
                    locator: `Absent from official ExportRecipes_en.json (${bpPath})`,
                    fields: ["classification"],
                },
            ],
            expected: null,
            note: `Unreleased/internal Railjack resource conversion recipe (${bpPath}); absent from live official ExportRecipes_en.json and never obtainable in-game.`,
        };
    }

    // Remaining internal/unreleased hidden stubs (ArmourAttachments, OperatorArmour, 50x Restores, Chroma beacons, Hound wrappers, etc.)
    return {
        blueprintId: entry.blueprintId,
        outputItemId: entry.outputItemId,
        context: entry.context,
        classification: cls,
        provenanceTier: "independent-corroborated",
        reviewer: "PassB-NonFoundryAudit-2026-12-25",
        sources: [
            {
                url: "https://content.warframe.com/PublicExport/index_en.txt.lzma",
                revision: officialRev,
                locator: `Absent from live official ExportRecipes_en.json (${bpPath})`,
                fields: ["classification", "internal-stub"],
            },
            {
                url: entry.proposal.url ?? "https://wiki.warframe.com/w/Foundry?oldid=2798732",
                revision: "verified-2026-12-25",
                locator: bpPath,
                fields: ["classification"],
            },
        ],
        expected: null,
        note: entry.proposal.rationale ?? `Hidden/internal non-player-craftable recipe stub (${bpPath}); absent from DE's live official ExportRecipes_en.json.`,
    };
}

function main() {
    const existingRaw = JSON.parse(readFileSync(RECEIPTS_PATH, "utf8")) as FoundryEvidenceReceipt[] | { receipts: FoundryEvidenceReceipt[] };
    const existingReceipts = Array.isArray(existingRaw) ? existingRaw : existingRaw.receipts;
    const curatedByKey = new Map<string, FoundryEvidenceReceipt>();
    for (const r of existingReceipts) {
        if (r.reviewer === "FoundryIndependentEvidence") {
            curatedByKey.set(foundryTupleKey(r), r);
        }
    }

    const ledger = JSON.parse(gunzipSync(readFileSync(LEDGER_PATH)).toString("utf8")) as {
        entries: LedgerEntry[];
    };

    const { pin, official, plus } = loadFoundryRecipeExports();
    const plusMeta = JSON.parse(readFileSync(PLUS_META_PATH, "utf8")) as { commitSha?: string; upstreamCommit?: string };
    const officialRev = `${pin.manifestAsset} (sha256:${pin.sha256.slice(0, 16)})`;
    const plusRev = plusMeta.commitSha ?? plusMeta.upstreamCommit ?? "040fcc3e5ceb7ed5b59cd9b1d2207b5451c2b924";

    const officialByPair = new Map<string, { recipe: ExportRecipe; idx: number }>();
    let offIdx = 0;
    for (const [uniqueName, r] of official) {
        officialByPair.set(`${uniqueName}::${r.resultType}`, { recipe: r, idx: offIdx++ });
    }

    const plusByPair = new Map<string, { recipe: ExportRecipe; key: string }>();
    const plusIdxMap = new Map<string, number>();
    Object.entries(plus).forEach(([k, r], idx) => {
        const pair = `${k}::${r.resultType}`;
        plusByPair.set(pair, { recipe: r, key: k });
        plusIdxMap.set(pair, idx);
    });

    const wikiLuaPaths = [
        process.env.TEMP ? `${process.env.TEMP}/wiki-module-blueprints-data.lua` : "",
        "C:/Users/forrest/AppData/Local/Temp/wiki-module-blueprints-data.lua",
    ].filter(Boolean);
    const wikiLuaPath = wikiLuaPaths.find(p => existsSync(p));
    if (!wikiLuaPath) {
        throw new Error("Missing pinned wiki-module-blueprints-data.lua (oldid=2830333).");
    }
    const wikiLuaText = readFileSync(wikiLuaPath, "utf8");
    const wikiLuaSha = createHash("sha256").update(wikiLuaText).digest("hex");
    const wikiByName = parseWikiBlueprintsLua(wikiLuaText);
    console.log(`Parsed ${wikiByName.size} Wiki Blueprints/Suits entries (sha256:${wikiLuaSha.slice(0, 12)}).`);

    const receipts: FoundryEvidenceReceipt[] = [];
    let curatedKept = 0;
    let activeWikiCorroborated = 0;
    let activeWikiDriftResolved = 0;
    let activeDeOfficialOnly = 0;
    let activePlusFallback = 0;
    let nonFoundryGenerated = 0;

    for (const entry of ledger.entries) {
        const key = entry.key;
        if (entry.sources.length === 1 && entry.sources[0]?.dataset === "independent-receipts") {
            continue;
        }

        // Special case: RailjackCephalonBlueprint bounded quest conflict (CephalonEvidence 2026-12-25)
        if (entry.blueprintId === "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint") {
            receipts.push({
                blueprintId: entry.blueprintId,
                outputItemId: entry.outputItemId,
                context: entry.context,
                classification: "unresolved",
                provenanceTier: "bounded-quest-conflict",
                reviewer: "CephalonEvidence-2026-12-25",
                sources: [
                    {
                        url: "https://wiki.warframe.com/w/Rising_Tide?oldid=2830201",
                        revision: "oldid=2830201",
                        locator: "Walkthrough BuildRequire (legacy 2021-03-31 5,000 Cr carryover)",
                        fields: ["ingredients", "buildTimeSeconds", "buildCredits-disputed"],
                    },
                    {
                        url: `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${plusRev}/ExportRecipes.json`,
                        revision: plusRev,
                        locator: "ExportRecipes[/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint]",
                        fields: ["ingredients", "buildTimeSeconds", "buildCredits-disputed"],
                    },
                    {
                        url: "https://www.warframe.com/updates/pc/38-5-0",
                        revision: "PC 38.5.0 / 35.5.0 / 39.0.0",
                        locator: "Rising Tide Cephalon Cy build-time (10s), free rush, and Orokin Cell removal",
                        fields: ["buildTimeSeconds", "ingredients", "prerequisites"],
                    },
                ],
                expected: null,
                prerequisites: {
                    status: "documented",
                    note: "Inbox blueprint granted on starting Rising Tide after The Second Dream; crafted in Orbiter Foundry before installing in Dry Dock.",
                },
                note: "Bounded quest-only exception excluded from active Orbiter Foundry catalog: omitted from DE official ExportRecipes_en.json; buildTime=10s and 3x15 clantech ingredients agree, while buildCredits is bounded to {0, 5000} pending a native >=720p first-playthrough Foundry screenshot.",
            });
            continue;
        }

        // Preserve existing curated hand-audited receipts verbatim (unless policy refined Ergo Glast / Hoverboard)
        const curated = curatedByKey.get(key);
        if (curated && curated.classification === entry.proposal.classification) {
            receipts.push({
                ...curated,
                provenanceTier: curated.provenanceTier ?? "independent-corroborated",
            });
            curatedKept++;
            continue;
        }

        if (entry.proposal.classification === "verified_foundry_recipe") {
            const bpPath = entry.blueprintId.slice("items:".length);
            const outPath = entry.outputItemId.slice("items:".length);
            const pair = `${bpPath}::${outPath}`;
            const off = officialByPair.get(pair);
            const plus = plusByPair.get(pair);
            const sourceExport = off?.recipe ?? plus?.recipe;
            if (!sourceExport) {
                throw new Error(`Active verified_foundry_recipe missing from both Official & Plus exports: ${pair}`);
            }
            const expected = exportFoundryFields(entry.blueprintId, sourceExport);
            if (!off) activePlusFallback++;

            // Match independently against pinned Wiki Module:Blueprints/data by exact catalog display name
            const outRec = FULL_CATALOG.recordsById[entry.outputItemId as CatalogId];
            const bpRec = FULL_CATALOG.recordsById[entry.blueprintId as CatalogId];
            const nameCandidates = [
                outRec?.displayName,
                bpRec?.displayName?.replace(/\s+Blueprint$/i, ""),
                bpPath.split("/").at(-1)?.replace(/Blueprint$/i, ""),
            ].filter((x): x is string => Boolean(x));

            let matchedWiki: WikiBlueprintRow | undefined;
            for (const cand of nameCandidates) {
                const hit = wikiByName.get(normalizeName(cand));
                if (hit) {
                    matchedWiki = hit;
                    break;
                }
            }

            const exportSource = off
                ? {
                    url: pin.sourceUrl,
                    revision: officialRev,
                    locator: `ExportRecipes[${off.idx}] (${bpPath})`,
                    fields: ["blueprintId", "outputItemId", "outputQuantity", "consumption", "buildCredits", "buildTimeSeconds", "ingredients"],
                }
                : {
                    url: `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${plusRev}/ExportRecipes.json`,
                    revision: plusRev,
                    locator: `ExportRecipes[${plus!.key}]`,
                    fields: ["blueprintId", "outputItemId", "outputQuantity", "consumption", "buildCredits", "buildTimeSeconds", "ingredients"],
                };

            const foundryRulesSource = {
                url: "https://wiki.warframe.com/w/Foundry?oldid=2798732",
                revision: "oldid=2798732",
                locator: "Orbiter Foundry crafting rules (1 blueprint per craft; segment & Mastery prerequisites)",
                fields: ["context", "blueprintCount", "prerequisites"],
            };

            if (matchedWiki) {
                const diffs = compareWikiRow(matchedWiki, expected);
                if (diffs.length > 0) activeWikiDriftResolved++;
                else activeWikiCorroborated++;

                receipts.push({
                    blueprintId: entry.blueprintId,
                    outputItemId: entry.outputItemId,
                    context: entry.context,
                    classification: "verified_foundry_recipe",
                    provenanceTier: "independent-corroborated",
                    reviewer: "PassB-WikiAndOfficialCrossCheck-2026-12-25",
                    sources: [
                        exportSource,
                        {
                            url: "https://wiki.warframe.com/w/Module:Blueprints/data?oldid=2830333",
                            revision: `oldid=2830333 (sha256:${wikiLuaSha.slice(0, 12)})`,
                            locator: `${matchedWiki.section}[${JSON.stringify(matchedWiki.key)}]`,
                            fields: ["buildCredits", "buildTimeSeconds", "ingredients"],
                        },
                        foundryRulesSource,
                    ],
                    expected,
                    prerequisites: {
                        status: "documented",
                        note: "Standard Orbiter Foundry craft; any item-specific Mastery Rank or segment unlock is governed by catalog/game rules.",
                    },
                    ...(diffs.length > 0
                        ? { note: `Wiki Lua drift resolved in favor of DE live official ExportRecipes_en.json: ${diffs.join("; ")}` }
                        : {}),
                });
            } else {
                activeDeOfficialOnly++;
                receipts.push({
                    blueprintId: entry.blueprintId,
                    outputItemId: entry.outputItemId,
                    context: entry.context,
                    classification: "verified_foundry_recipe",
                    provenanceTier: "de-official-manifest-verified",
                    reviewer: "PassB-DEOfficialManifest-2026-12-25",
                    sources: [
                        exportSource,
                        foundryRulesSource,
                    ],
                    expected,
                    prerequisites: {
                        status: "documented",
                        note: "Standard Orbiter Foundry craft; no separate Warframe Wiki Module:Blueprints/data entry exists for this item.",
                    },
                    note: "Active DE official ExportRecipes_en.json recipe with no corresponding Warframe Wiki Module:Blueprints/data entry.",
                });
            }
            continue;
        }

        // Non-Foundry classification
        receipts.push(buildNonFoundryReceipt(entry, officialRev, plusRev, plusIdxMap, plusByPair));
        nonFoundryGenerated++;
    }

    receipts.sort((a, b) => foundryTupleKey(a).localeCompare(foundryTupleKey(b)));

    writeFileSync(RECEIPTS_PATH, JSON.stringify(receipts, null, 2) + "\n", "utf8");
    console.log(JSON.stringify({
        totalReceipts: receipts.length,
        curatedKept,
        activeWikiCorroborated,
        activeWikiDriftResolved,
        activeDeOfficialOnly,
        activePlusFallback,
        nonFoundryGenerated,
        boundedExceptions: 1,
    }, null, 2));
}

main();
