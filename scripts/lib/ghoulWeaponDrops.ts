import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const specs = [
    ["ghoul-auger", "Ghoul Auger", "Tak & Lug", ["Blade", "Guard", "Handle", "Blueprint"], .25, "Uncommon (25.00%)"],
    ["ghoul-devourer", "Ghoul Devourer", "Tak & Lug", ["Blade", "Guard", "Handle", "Blueprint"], .25, "Uncommon (25.00%)"],
    ["ghoul-expired", "Ghoul Expired", "Tonkkatt", ["Blade", "Handle", "Blueprint"], .3333, "Common (33.33%)"],
    ["ghoul-rictus", "Ghoul Rictus", "Tonkkatt", ["Blade", "Handle", "Blueprint"], .3333, "Common (33.33%)"],
] as const;
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Ghoul weapon blueprint and component drop slots", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 38.6: Yareli Prime",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-6-0", field: "Ghoul drops and Olympus access", confidence: "verified" };
const pages = {
    "Tak & Lug": ["Tak_%26_Lug", 2827085, "7857fbb028357c8ba0e1f76d4e8c11aa70b09317a78e41ba78f15343e08bc932"],
    Tonkkatt: ["Tonkkatt", 2820301, "1ebc711ad5b6d918d0496cd18fd58c6b4b2b42f0844e71dc4e658e2b1b8fe139"],
} as const;
const section = "Blueprint/Item Drops by Source";
const snapshot = "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb";
function wiki(weapon: keyof typeof pages): SourceEvidence {
    const [page, revision, sha256] = pages[weapon];
    return {source: "warframe-wiki", dataset: "Warframe Wiki: " + weapon, locator: `${weapon}#Patch_History`,
        sourceUrl: `https://wiki.warframe.com/w/${page}?oldid=${revision}`, sourceRevision: `revid:${revision}`, recordKey: sha256,
        field: "**If you missed out on the Galleon of Ghouls event, you can now earn these weapons by encountering them in the Plains of Eidolon, during regularly scheduled Ghoul Purge and in Olympus, Mars. ",
        confidence: "verified"};
}

export function reconcileGhoulWeaponDrops(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const updates = new Map<string, AcquisitionRoute>();
    for (const [slug, enemy, weapon, parts, chance, printedChance] of specs) {
        const sourceId = "data:enemydrop/" + slug;
        const published = rows.filter(r => r.sourceId === sourceId && r.section === section);
        if (published.length !== parts.length || parts.some(part => published.filter(r =>
            r.label === weapon + " " + part && r.chance === chance && r.trigger === .05).length !== 1))
            throw new Error("Ghoul weapon table changed: " + slug);
        const access = wiki(weapon);
        for (const [slot, part] of parts.entries()) {
            const label = weapon + " " + part;
            const printed: SourceEvidence = {...official, recordKey: snapshot, locator: `${section} :: ${enemy} :: row[${slot}]`,
                field: `${section} | ${enemy} | Blueprint/Item Drop Chance: 5.00% | ${label} — ${printedChance}`};
            const matches = routes.filter(r => r.sourceId === sourceId && r.rewardAlias.value === label);
            const r = matches[0];
            if (matches.length !== 1 || !r || r.sourceKind !== "enemy")
                throw new Error("Ghoul weapon route changed: " + slug + "/" + label);
            updates.set(r.id, AcquisitionRouteSchema.parse({ ...r,
                context: { tableId: "official/Blueprint-Item-Drops/" + sourceId, enemyId: sourceId,
                    nodeId: "data:node/mars/olympus", isEvent: false,
                    locationLabel: r.context.locationLabel ?? slug,
                    variant: "Olympus, Mars" },
                quantityMin: 1, quantityMax: 1,
                chance: { kind: "conditional", value: chance, semantics: "table-slot", condition: "Source drop roll",
                    trigger: { kind: "known", value: .05, semantics: "independent-roll" } },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "node", id: PR.JUNCTION_EARTH_MARS }],
                availability: "available", evidence: [...r.evidence, printed, official, patch, access] }));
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
    for (const [slug, enemy, weapon, parts, chance] of specs) {
        const sourceId = "data:enemydrop/" + slug;
        for (const [slot, part] of parts.entries()) {
            const label = weapon + " " + part;
            const row = rows.filter(r => r.section === section && r.sourceId === sourceId && r.label === label && r.trigger === .05 && r.chance === chance);
            const matches = routes.filter(r => r.sourceId === sourceId && r.rewardAlias.value === label);
            const r = matches[0];
            if (row.length !== 1 || matches.length !== 1 || !r || r.availability !== "available"
                || r.context.nodeId !== "data:node/mars/olympus" || r.context.isEvent !== false || r.chance.kind !== "conditional"
                || r.chance.value !== chance || r.chance.trigger.kind !== "known" || r.chance.trigger.value !== .05
                || !r.prerequisites.some(p => p.kind === "node" && p.id === PR.JUNCTION_EARTH_MARS)
                || !r.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.recordKey === snapshot
                    && e.locator === `${section} :: ${enemy} :: row[${slot}]`))
                throw new Error("Invalid Ghoul weapon drop: " + slug + "/" + label);
        }
    }
}
