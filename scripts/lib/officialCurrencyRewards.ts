import { railjackCacheStage } from "./railjackCacheSources";
import { SORTIE_EVIDENCE } from "./sortieRewards";
import { buildOrphixCurrencyRewards } from "./orphixVenom";
import { applyHallowedFlameCurrencyAccess } from "./hallowedFlameAccess";
import { createHash } from "node:crypto";
import { VOID_SURPLUS_SOURCE } from "../../src/domain/items/voidSurplus";
import { CurrencyRewardSchema, type CurrencyReward } from "../../src/domain/items/currencyRewardData";
import { officialRowContext, sourceKindForOfficialSection, type OfficialRow } from "./officialDropTables";

export function parseOfficialCurrencyLabel(label: string): Pick<CurrencyReward, "currencyId" | "unitsPerBundle" | "bundleCount"> | null {
    const match = label.trim().match(/^(?:(\d+)\s*[xX]\s*)?([\d,]+)\s+(Endo|Credits(?: Cache)?|Bits Cache|Höllars Cache)$/i);
    if (!match) return null;
    const bundleCount = Number(match[1] ?? 1);
    const unitsPerBundle = Number(match[2]!.replace(/,/g, ""));
    if (!Number.isSafeInteger(bundleCount) || !Number.isSafeInteger(unitsPerBundle) || bundleCount < 1 || unitsPerBundle < 1) return null;
    return { currencyId: match[3]!.toLowerCase() === "endo" ? "currency:endo" : "currency:credits", unitsPerBundle, bundleCount };
}

const INDEX_SOURCE = "data:node/neptune/the-index-endurance";
const INDEX_WAGERS = [
    { risk: "Low", entryCredits: 30000, pointTarget: 50, returned: 105000, rotation: "A" },
    { risk: "Medium", entryCredits: 40000, pointTarget: 75, returned: 175000, rotation: "B" },
    { risk: "High", entryCredits: 50000, pointTarget: 100, returned: 250000, rotation: "C" },
] as const;

/** The official export repeats every return under each risk source. The Wiki
 * identifies the actual wager and return per risk. Store each opportunity once. */
export function buildIndexCurrencyRewards(rows: OfficialRow[], sources: Readonly<Record<string, { label: string }>>) {
    const ids = [INDEX_SOURCE, ...INDEX_WAGERS.map(w => INDEX_SOURCE + "-" + w.risk.toLowerCase() + "-risk")];
    const found = rows.map((row, index) => ({ row, index })).filter(({ row }) =>
        ids.includes(row.sourceId) && row.label.startsWith("Return:"));
    if (!found.length) return { rewards: [] as CurrencyReward[], coveredRowIndexes: new Set<number>() };
    if (!sources[INDEX_SOURCE] || found.length !== 12) throw new Error("Index return table changed. Review risk wagers.");
    const seen = new Set<string>();
    for (const { row } of found) {
        const wager = INDEX_WAGERS.find(w => row.label === "Return: " + w.returned.toLocaleString("en-US"));
        const key = row.sourceId + "/" + row.label;
        if (!wager || row.section !== "Missions" || row.gameMode !== "Arena" || row.chance !== 1
            || row.rotation !== wager.rotation || row.isEvent !== (row.sourceId !== INDEX_SOURCE)
            || seen.has(key)) throw new Error("Index return context changed: " + key);
        seen.add(key);
    }
    const rewards = INDEX_WAGERS.map(w => CurrencyRewardSchema.parse({
        id: "currency-reward:" + createHash("sha256").update(INDEX_SOURCE + "/" + w.risk).digest("hex").slice(0, 24),
        currencyId: "currency:credits", sourceId: INDEX_SOURCE, sourceKind: "mission",
        context: { nodeId: INDEX_SOURCE, gameMode: "Arena", isEvent: false, locationLabel: sources[INDEX_SOURCE]!.label,
            variant: w.risk + " risk", tableId: "index/wager/" + w.risk.toLowerCase() },
        unitsPerBundle: w.returned, bundleCount: 1, sourceLabel: "Return: " + w.returned.toLocaleString("en-US"),
        indexWager: { risk: w.risk, entryCredits: w.entryCredits, pointTarget: w.pointTarget, payment: "once-per-match" },
        chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "unknown",
        evidence: [
            { source: "official", dataset: "Digital Extremes published drop tables", field: "Missions return amounts",
                sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: The Index", field: "Risk, entry wager, point target and return",
                sourceUrl: "https://wiki.warframe.com/w/The_Index", confidence: "verified" },
        ],
    }));
    return { rewards, coveredRowIndexes: new Set(found.map(x => x.index)) };
}

/** Hallowed Flame cache rotations are complete single-roll tables. DE lists
 * repeated currency rewards in separate mutually exclusive slots. */
function hallowedFlameCurrencySlots(rows: OfficialRow[]) {
    const tables = new Map<string, number[]>();
    for (const [index, row] of rows.entries()) {
        if (row.section !== "Dynamic Location Rewards"
            || !["data:transient/hallowed-flame-mission-caches", "data:transient/hallowed-flame-endurance-caches"].includes(row.sourceId)) continue;
        const key = JSON.stringify([row.sourceId, row.rotation]);
        const table = tables.get(key) ?? []; table.push(index); tables.set(key, table);
    }
    const slots = new Map<number, { indexes: number[]; chances: number[] }>();
    for (const indexes of tables.values()) {
        const total = indexes.reduce((sum, index) => sum + (rows[index]!.originalSlotChance ?? rows[index]!.chance), 0);
        if (Math.abs(total - 1) > indexes.length * .00005001 || indexes.some(index => rows[index]!.trigger !== undefined))
            throw new Error("Hallowed Flame cache table changed.");
        const labels = new Map<string, number[]>();
        for (const index of indexes) {
            const row = rows[index]!;
            if (!parseOfficialCurrencyLabel(row.label)) continue;
            const group = labels.get(row.label) ?? []; group.push(index); labels.set(row.label, group);
        }
        for (const group of labels.values()) {
            if (group.length < 2) continue;
            const chances = group.map(index => rows[index]!.chance);
            if (chances.reduce((sum, chance) => sum + chance, 0) > 1) throw new Error("Invalid Hallowed Flame currency slots.");
            group.forEach(index => slots.set(index, { indexes: group, chances }));
        }
    }
    return slots;
}

/** A cache rotation is one complete reward roll. Repeated currency labels
 * within that table describe mutually exclusive slots of the same payout. */
function missionCacheCurrencySlots(rows: OfficialRow[]) {
    const tables = new Map<string, number[]>();
    for (const [index, row] of rows.entries()) {
        if (row.section !== "Missions" || row.gameMode !== "Caches") continue;
        const key = JSON.stringify([row.sourceId, row.rotation, row.isEvent ?? false]);
        const table = tables.get(key) ?? []; table.push(index); tables.set(key, table);
    }
    const slots = new Map<number, { indexes: number[]; chances: number[] }>();
    for (const indexes of tables.values()) {
        const labels = new Map<string, number[]>();
        const counted = new Set<string>();
        let total = 0;
        for (const index of indexes) {
            const row = rows[index]!;
            if (row.trigger !== undefined) throw new Error("Resource cache currency trigger changed.");
            if (parseOfficialCurrencyLabel(row.label)) {
                const group = labels.get(row.label) ?? [];
                group.push(index); labels.set(row.label, group);
                total += row.chance;
            } else if (row.combinedSlotChances) {
                if (!counted.has(row.label)) {
                    total += row.combinedSlotChances.reduce((sum, chance) => sum + chance, 0);
                    counted.add(row.label);
                }
            } else total += row.chance;
        }
        if (labels.size && Math.abs(total - 1) > indexes.length * .00005001)
            throw new Error("Resource cache currency table changed: " + rows[indexes[0]!]!.sourceId);
        for (const group of labels.values()) {
            if (group.length < 2) continue;
            const chances = group.map(index => rows[index]!.chance);
            const chance = chances.reduce((sum, value) => sum + value, 0);
            if (chance > 1) throw new Error("Invalid resource cache currency slots.");
            group.forEach(index => slots.set(index, { indexes: group, chances }));
        }
    }
    return slots;
}

/** Currency payouts have no Lotus item identity. Keep their exact published roll
 * contexts in the same source index without manufacturing catalog items. */
export function buildOfficialCurrencyRewards(rows: OfficialRow[], sources: Readonly<Record<string, { label: string }>>) {
    const indexReport = buildIndexCurrencyRewards(rows, sources);
    const orphix = buildOrphixCurrencyRewards(rows);
    const cacheSlots = new Map([...hallowedFlameCurrencySlots(rows), ...missionCacheCurrencySlots(rows)]);
    const entries = new Map<string, { reward: CurrencyReward; indexes: number[] }>();
    const conflicts = new Set<string>();
    const missionSlots = new Map<string, number>();
    const parsedIndexes: number[] = [];
    const reasons = new Map<number, string>();
    for (const [index, original] of rows.entries()) {
        if (original.suppressedDuplicate || original.handledCurated) continue;
        const slots = cacheSlots.get(index);
        if (slots && slots.indexes[0] !== index) continue;
        const row = slots ? { ...original, chance: slots.chances.reduce((sum, chance) => sum + chance, 0) } : original;
        // In Fornax and Perita, Credits are displayed as Bits at a 1:1 rate.
        // Keep the original label while recording the shared currency balance.
        if (/\bBits Cache$/i.test(row.label) && !/^data:node\/(fornax|perita)\//.test(row.sourceId)) continue;
        if (/\bHöllars Cache$/i.test(row.label) && !/^data:node\/hollvania\//.test(row.sourceId)) continue;
        const parsed = parseOfficialCurrencyLabel(row.label);
        if (!parsed) continue;
        parsedIndexes.push(index);
        const source = sources[row.sourceId];
        const kind = sourceKindForOfficialSection(row.section);
        const reason = !source ? "source-identity-unregistered"
            : kind !== "mission" && kind !== "enemy" && kind !== "other" ? "unsupported-source-family"
            : row.tableFingerprint && !row.sourceTableId ? "source-table-identity-unresolved"
            : !Number.isFinite(row.chance) || row.chance < 0 || row.chance > 1
                || row.trigger !== undefined && (!Number.isFinite(row.trigger) || row.trigger < 0 || row.trigger > 1) ? "invalid-chance" : null;
        if (reason || !source || (kind !== "mission" && kind !== "enemy" && kind !== "other")) {
            reasons.set(index, reason ?? "unsupported-source-family"); continue;
        }
        const context = officialRowContext(row, source, kind);
        if (!context) { reasons.set(index, "source-context-unresolved"); continue; }
        if (row.gameMode === "Caches") {
            const stage = railjackCacheStage(row.sourceId);
            if (stage) context.stageLabel = stage;
        }
        if (row.sourceTableId) context.tableId = `official/${row.section}/${row.sourceId}/${row.sourceTableId}`;
        const baseKey = JSON.stringify([parsed, row.sourceId, kind, context]);
        // Repeated entries in one official mission rotation are distinct table slots.
        // Their chances are preserved individually and are never summed.
        const matchingSlot = row.section === "Missions" ? (missionSlots.get(baseKey) ?? 0) + 1 : undefined;
        if (matchingSlot) missionSlots.set(baseKey, matchingSlot);
        const key = matchingSlot ? JSON.stringify([baseKey, matchingSlot]) : baseKey;
        if (conflicts.has(key)) { reasons.set(index, "conflicting-official-rows"); continue; }
        const chance: CurrencyReward["chance"] = row.trigger === undefined
            ? { kind: "known", value: row.chance, semantics: "table-slot" }
            : { kind: "conditional", value: row.chance, semantics: "table-slot", condition: "When the source drop table is rolled",
                trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } };
        const previous = entries.get(key);
        if (previous && JSON.stringify(previous.reward.chance) !== JSON.stringify(chance)) {
            for (const previousIndex of previous.indexes) reasons.set(previousIndex, "conflicting-official-rows");
            reasons.set(index, "conflicting-official-rows");
            entries.delete(key); conflicts.add(key); continue;
        }
        if (previous) { previous.indexes.push(index); continue; }
        const sortie = row.sourceId === "data:sortie" && row.section === "Sorties" && row.label === "4000 Endo";
        if (sortie && (row.chance !== .12 || parsed.unitsPerBundle !== 4000)) throw new Error("Sortie Endo table changed.");
        const voidSurplus = row.sourceId === "data:additionalitembyavatar/void-surplus" && row.label === "15000 Endo";
        if (voidSurplus && (row.chance !== .02 || row.trigger !== 1 || row.section !== "Additional Item Drops by Source"))
            throw new Error("Void Surplus Endo table changed.");
        const reward = CurrencyRewardSchema.parse({
            id: "currency-reward:" + createHash("sha256").update(key).digest("hex").slice(0, 24),
            ...parsed, ...(matchingSlot ? { matchingSlot } : {}), ...(slots ? { publishedSlotChances: slots.chances } : {}), sourceId: row.sourceId, sourceKind: kind, context, sourceLabel: row.label, chance,
            ...(sortie ? { availability: "rotational", context: { ...context, locationLabel: "Sortie", availabilityWindow: "Daily reward",
                variant: "Complete all three missions. Requires The War Within, Mastery Rank 5 and an eligible Warframe." } } : {}),
            ...(voidSurplus ? { sourceId: VOID_SURPLUS_SOURCE, sourceKind: "vendor", context: {
                vendorId: VOID_SURPLUS_SOURCE, locationLabel: "Baro Ki’Teer, Relay", availabilityWindow: "Once per Baro visit" },
                availability: "rotational", costs: [{ currencyId: "currency:credits", amount: 50000 }],
                chance: { kind: "known", value: .02, semantics: "table-slot" } } : { availability: sortie ? "rotational" : "unknown" }),
            evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", field: row.section,
                sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" },
                ...(sortie ? SORTIE_EVIDENCE : []),
                ...(voidSurplus ? [{ source: "official" as const, dataset: "Warframe Update 39: Void Surplus",
                    field: "Price, visit limit and reward table", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
                    confidence: "verified" as const }] : []),
                ...(/\bBits Cache$/i.test(row.label) ? [{ source: "official" as const, dataset: "Warframe Update 45: Tau",
                    field: "Credits displayed as Bits in Fornax and Perita at 1:1",
                    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0", confidence: "verified" as const }] : []),
                ...(/\bHöllars Cache$/i.test(row.label) ? [{ source: "official" as const, dataset: "Warframe Update 38: Warframe 1999",
                    field: "Credits displayed as Höllars in Höllvania at 1:1",
                    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-0-0", confidence: "verified" as const }] : [])],
        });
        entries.set(key, { reward: applyHallowedFlameCurrencyAccess(reward), indexes: slots?.indexes ?? [index] });
    }
    return { rewards: [...entries.values()].map(x => x.reward).concat(indexReport.rewards, orphix.rewards).sort((a, b) => a.id.localeCompare(b.id)),
        coveredRowIndexes: new Set([...entries.values()].flatMap(x => x.indexes).concat([...indexReport.coveredRowIndexes, ...orphix.coveredRowIndexes])),
        withheld: reasons.size, withheldDetails: parsedIndexes.filter(index => reasons.has(index))
            .map(index => ({ rowIndex: index, reason: reasons.get(index)!, row: rows[index]! })) };
}
