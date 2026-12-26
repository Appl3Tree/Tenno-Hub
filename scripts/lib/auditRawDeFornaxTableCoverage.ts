import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { AcquisitionVerificationViolation } from "../auditCompleteAcquisitionVerification";
import type { IndependentOpportunityOccurrence } from "../buildIndependentSourcesToItemsInventory";

const SECTION = "Tau Fornax Bounty Rewards";
const ENTITY = "de_official:tauRewards";
const RAW_PATH = ".cache/online-acquisition-corpus/de_official/droptables.raw.html.gz";
const INVENTORY_PATH = "scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz";
type PassARow = Pick<IndependentOpportunityOccurrence, "occurrenceId" | "dataset" | "section" | "canonicalId" | "publishedRows">;
type ShippedRoute = Pick<AcquisitionRoute, "rewardItemId" | "chance" | "quantityMin" | "quantityMax" | "context" | "evidence">;
type RawSlot = { locator: string; excerpt: string; tier: string; stage: string; chance: number; quantity: number; prints: number };

const cleanText = (text: string) => text.replace(/\s+/g, " ").trim();
const slotKey = (locator: string, excerpt: string) => JSON.stringify([locator, excerpt]);

// Read the pinned HTML directly, independently of both drop-table parser paths.
// Every row must be accounted for: unknown markup cannot silently omit a slot.
function readRawSlots(html: string): Map<string, RawSlot> | string {
    const heading = /<h3\b[^>]*\bid=["']tauRewards["'][^>]*>[^<]*<\/h3\s*>/i.exec(html);
    if (!heading) return `Raw DE HTML has no ${SECTION} section.`;
    const table = /^\s*<table\b[^>]*>([\s\S]*?)<\/table>\s*(?=<h3\b|$)/i.exec(html.slice(heading.index + heading[0].length));
    if (!table) return `${SECTION} is not followed by its complete printed table.`;
    const body = table[1]!;
    const row = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    if (body.replace(row, "").trim()) return `${SECTION} contains markup outside its table rows.`;

    const slots = new Map<string, RawSlot>();
    let tier = "", stage = "", index = 0;
    for (const [markup, cells] of body.matchAll(row)) {
        const title = /^\s*<th\b[^>]*>([^<]+)<\/th>\s*$/i.exec(cells!);
        if (title && (!tier || index > 0)) {
            tier = cleanText(title[1]!);
            stage = "";
            index = 0;
            continue;
        }
        if (/^<tr\b[^>]*\bclass=["']blank-row["']/i.test(markup) && /^\s*<td\b[^>]*>\s*<\/td>\s*$/i.test(cells!) && index > 0) {
            tier = stage = "";
            index = 0;
            continue;
        }
        const stageRow = /^\s*<td\b[^>]*>\s*<\/td>\s*<th\b[^>]*>([^<]+)<\/th>\s*$/i.exec(cells!);
        if (tier && !stage && stageRow) {
            stage = cleanText(stageRow[1]!);
            continue;
        }
        const reward = /^\s*<td\b[^>]*>\s*<\/td>\s*<td\b[^>]*>([^<]+)<\/td>\s*<td\b[^>]*>([^<]+)<\/td>\s*$/i.exec(cells!);
        const rarity = reward && cleanText(reward[2]!);
        const percent = rarity && /\((\d+(?:\.\d+)?)%\)$/.exec(rarity)?.[1];
        if (!tier || !stage || !reward || !rarity || !percent) {
            return `Unrecognized ${SECTION} row after ${tier || "section heading"} (${stage || "no stage"}, row ${index}): ${cleanText(markup)}`;
        }

        const item = cleanText(reward[1]!);
        const locator = `${SECTION} :: ${tier} :: ${stage} :: row[${index++}]`;
        const excerpt = `${tier} | ${stage} | ${item} — ${rarity}`;
        const key = slotKey(locator, excerpt);
        const prior = slots.get(key);
        if (prior) prior.prints++;
        else slots.set(key, { locator, excerpt, tier, stage, prints: 1, chance: Number(percent) / 100,
            quantity: Number(/^([\d,]+)X /i.exec(item)?.[1]?.replaceAll(",", "") ?? "1") });
    }
    return slots.size && (!tier || index > 0) ? slots : `${SECTION} is empty or ends with an incomplete table.`;
}

/** Cross-check each printed observation and its exact catalog route on the locked DE revision. */
export function auditRawDeFornaxTableCoverage(repoRoot: string, pinnedDeSha256: string | undefined, routes: readonly ShippedRoute[]): AcquisitionVerificationViolation[] {
    if (!pinnedDeSha256) return [{ code: "raw_de_fornax_missing_pin", entityId: ENTITY, message: "Missing the locked DE drop-table SHA-256. Run npm run corpus:restore." }];
    const missing = [RAW_PATH, INVENTORY_PATH].filter((file) => !existsSync(join(repoRoot, file)));
    if (missing.length) return missing.map((file) => ({ code: "raw_de_fornax_missing_input", entityId: file,
        message: `Required Fornax coverage input is absent: ${file}. Restore the corpus and regenerate the independent inventory.` }));

    const raw = gunzipSync(readFileSync(join(repoRoot, RAW_PATH)));
    if (createHash("sha256").update(raw).digest("hex") !== pinnedDeSha256) return [{ code: "raw_de_fornax_stale_pin", entityId: ENTITY,
        message: "Raw DE drop-table SHA-256 does not match the locked revision." }];
    const expected = readRawSlots(raw.toString("utf8"));
    if (typeof expected === "string") return [{ code: "raw_de_fornax_parse_failure", entityId: ENTITY, message: expected }];

    const violations: AcquisitionVerificationViolation[] = [];
    const { occurrences } = JSON.parse(gunzipSync(readFileSync(join(repoRoot, INVENTORY_PATH))).toString("utf8")) as { occurrences: readonly PassARow[] };
    const observed = new Map<string, Map<string, string | null>>();
    for (const occurrence of occurrences) {
        if (occurrence.section !== "TauFornaxBounties" || occurrence.dataset !== "official_drop_tables") continue;
        for (const { locator, excerpt } of occurrence.publishedRows ?? []) {
            const key = slotKey(locator, excerpt);
            if (!expected.has(key)) {
                violations.push({ code: "raw_de_fornax_unexpected_pass_a_slot", entityId: ENTITY, routeOrRowId: locator,
                    message: `Pass A cites a Fornax payout not in the raw DE table: ${excerpt}` });
                continue;
            }
            let byOccurrence = observed.get(key);
            if (!byOccurrence) observed.set(key, byOccurrence = new Map());
            byOccurrence.set(occurrence.occurrenceId, occurrence.canonicalId);
        }
    }

    const shipped = new Map<string, ShippedRoute[]>();
    const revision = `sha256:${pinnedDeSha256}`;
    for (const route of routes) for (const ev of route.evidence) {
        if (!ev.locator?.startsWith(`${SECTION} :: `) || !ev.field || ev.source !== "official" || ev.confidence !== "verified"
            || ev.dataset !== "Digital Extremes published drop tables" || ev.sourceRevision !== revision) continue;
        const key = slotKey(ev.locator, ev.field);
        const candidates = shipped.get(key);
        if (candidates) candidates.push(route);
        else shipped.set(key, [route]);
    }

    for (const [key, slot] of expected) {
        const rows = observed.get(key);
        if (rows?.size !== slot.prints) {
            violations.push({ code: "raw_de_fornax_pass_a_print_count", entityId: ENTITY, routeOrRowId: slot.locator,
                message: `${slot.excerpt}: expected ${slot.prints} printed observation(s) in Pass A, got ${rows?.size ?? 0}.` });
        }
        if (!rows) continue;
        const identities = new Set(rows.values());
        if (identities.size > 1) {
            violations.push({ code: "raw_de_fornax_pass_a_identity_conflict", entityId: ENTITY, routeOrRowId: slot.locator,
                message: `Repeated prints of ${slot.excerpt} resolve to different identities in Pass A.` });
        }
        for (const id of identities) {
            // Account currencies and unresolved labels remain in Pass A; only exact identities project to item routes.
            if (id && !shipped.get(key)?.some((route) => route.rewardItemId === id
                && route.context.bountyTier === slot.tier && route.context.stageLabel === slot.stage && route.context.tableId === slot.locator
                && route.chance.kind === "known" && route.chance.semantics === "table-slot" && Math.abs(route.chance.value - slot.chance) < 1e-10
                && route.quantityMin === slot.quantity && route.quantityMax === slot.quantity)) {
                violations.push({ code: "raw_de_fornax_missing_from_shipped", entityId: id, routeOrRowId: slot.locator,
                    message: `No shipped route preserves the exact identity, tier, stage, odds and quantity of ${slot.excerpt}.` });
            }
        }
    }
    return violations;
}
