import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const specs = [
    ["ghoul-auger", "Tak & Lug", ["Blade", "Guard", "Handle", "Blueprint"], .25],
    ["ghoul-devourer", "Tak & Lug", ["Blade", "Guard", "Handle", "Blueprint"], .25],
    ["ghoul-expired", "Tonkkatt", ["Blade", "Handle", "Blueprint"], .3333],
    ["ghoul-rictus", "Tonkkatt", ["Blade", "Handle", "Blueprint"], .3333],
] as const;
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Ghoul weapon blueprint and component drop slots", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 38.6: Yareli Prime",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-6-0", field: "Ghoul drops and Olympus access", confidence: "verified" };
const pages: Record<string, string> = { "Tak & Lug": "Tak_%26_Lug", Tonkkatt: "Tonkkatt" };
const wiki = (weapon: string): SourceEvidence => ({ source: "warframe-wiki", dataset: "Warframe Wiki: " + weapon,
    sourceUrl: "https://wiki.warframe.com/w/" + pages[weapon], field: "Ghoul variants and acquisition locations", confidence: "verified" });

export function reconcileGhoulWeaponDrops(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const updates = new Map<string, AcquisitionRoute>();
    for (const [slug, weapon, parts, chance] of specs) {
        const sourceId = "data:enemydrop/" + slug;
        const published = rows.filter(r => r.sourceId === sourceId && r.section === "Blueprint/Item Drops by Source");
        if (published.length !== parts.length || parts.some(part => published.filter(r =>
            r.label === weapon + " " + part && r.chance === chance && r.trigger === .05).length !== 1))
            throw new Error("Ghoul weapon table changed: " + slug);
        for (const part of parts) {
            const label = weapon + " " + part;
            const matches = routes.filter(r => r.sourceId === sourceId && r.rewardAlias.value === label);
            const r = matches[0];
            if (matches.length !== 1 || !r || r.sourceKind !== "enemy")
                throw new Error("Ghoul weapon route changed: " + slug + "/" + label);
            updates.set(r.id, AcquisitionRouteSchema.parse({ ...r,
                context: { tableId: "official/Blueprint-Item-Drops/" + sourceId, enemyId: sourceId,
                    nodeId: "data:node/mars/olympus", isEvent: false,
                    locationLabel: r.context.locationLabel ?? slug,
                    variant: "Olympus, Mars. Also found during Ghoul Purge on the Plains of Eidolon." },
                quantityMin: 1, quantityMax: 1,
                chance: { kind: "conditional", value: chance, semantics: "table-slot", condition: "Source drop roll",
                    trigger: { kind: "known", value: .05, semantics: "independent-roll" } },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "node", id: PR.JUNCTION_EARTH_MARS }],
                availability: "available", evidence: [...r.evidence, official, patch, wiki(weapon)] }));
        }
    }
    return routes.map(r => updates.get(r.id) ?? r);
}

export function buildGhoulWeaponReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => specs.some(([slug]) => r.sourceId === "data:enemydrop/" + slug)
        && r.evidence.some(e => e.field === official.field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|ghoul-weapon", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "ghoul-weapon-drop",
            status: "in progress", nextAction: "Verify other acquisition methods for this item.",
        }));
}

export function auditGhoulWeaponDrops(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const reviews = buildGhoulWeaponReviews(routes);
    if (reviews.length !== 14) throw new Error("Incomplete Ghoul weapon reviews.");
    for (const [slug, weapon, parts, chance] of specs) {
        const sourceId = "data:enemydrop/" + slug;
        for (const part of parts) {
            const label = weapon + " " + part;
            const row = rows.filter(r => r.sourceId === sourceId && r.label === label && r.trigger === .05 && r.chance === chance);
            const matches = routes.filter(r => r.sourceId === sourceId && r.rewardAlias.value === label);
            const r = matches[0];
            if (row.length !== 1 || matches.length !== 1 || !r || r.availability !== "available"
                || r.context.nodeId !== "data:node/mars/olympus" || r.chance.kind !== "conditional"
                || r.chance.value !== chance || r.chance.trigger.kind !== "known" || r.chance.trigger.value !== .05
                || !r.prerequisites.some(p => p.id === PR.JUNCTION_EARTH_MARS))
                throw new Error("Invalid Ghoul weapon drop: " + slug + "/" + label);
        }
    }
}
