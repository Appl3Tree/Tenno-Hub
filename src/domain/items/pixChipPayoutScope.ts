import { PR } from "../ids/prereqIds";
import type { AcquisitionRoute } from "./normalizedFarmingData";

export const PIX_CHIP_PATH = "/Lotus/Types/Items/MiscItems/1999ConquestBucks";
export const PIX_CHIP_ID = `items:${PIX_CHIP_PATH}`;
export const PIX_CHIP_WIKI_REVISION = 2824465;
export const TEMPORAL_ARCHIMEDEA_SOURCE = "data:activity/temporal-archimedea";
export const PEELY_PAK_CONVERSION_SOURCE = "data:activity/peely-pak/duplicate-conversion";
export const PIX_CHIP_ACCESS = [PR.THE_HEX, PR.SYNDICATE_HEX_RANK5] as const;

export const PIX_CHIP_TIERS = [[28, 6], [37, 9]] as const;
export const PIX_CHIP_STICKERS = ["It Sees You", "Old Pizza", "Optimism"] as const;
export const PIX_CHIP_CONVERSION_RATE = "An eligible duplicate converts to one Pix Chip; the chance of receiving that duplicate from a Peely Pak is not published.";

type PayoutContext = Pick<AcquisitionRoute["context"], "difficulty" | "availabilityWindow" | "variant">
    & Required<Pick<AcquisitionRoute["context"], "tableId" | "stageLabel" | "locationLabel">>;

export type PixChipSlot = {
    sourceId: string;
    sourceName: string;
    sourceKind: "mission" | "unknown";
    context: PayoutContext;
    quantity: number;
    repeatability: "weekly" | "repeatable";
};

export const PIX_CHIP_TIER_SLOTS = PIX_CHIP_TIERS.map(([points, quantity]): PixChipSlot => ({
    sourceId: TEMPORAL_ARCHIMEDEA_SOURCE,
    sourceName: "Temporal Archimedea",
    sourceKind: "mission",
    context: {
        tableId: `temporal-archimedea/research-points/${points}`,
        stageLabel: `${points} Elite Research Points`,
        locationLabel: "Höllvania",
        difficulty: "Elite",
        variant: "Reach the threshold in one run. Unlock Elite by completing Temporal Archimedea with at least 25 Research Points.",
        availabilityWindow: "Once per tier per week",
    },
    quantity,
    repeatability: "weekly",
}));

export const PIX_CHIP_STICKER_SLOT: PixChipSlot = {
    sourceId: TEMPORAL_ARCHIMEDEA_SOURCE,
    sourceName: "Temporal Archimedea",
    sourceKind: "mission",
    context: {
        tableId: "temporal-archimedea/peely-pix/stage",
        stageLabel: `Complete a stage with ${PIX_CHIP_STICKERS[0]}, ${PIX_CHIP_STICKERS[1]}, or ${PIX_CHIP_STICKERS[2]} equipped`,
        locationLabel: "Höllvania",
        availabilityWindow: "Once per stage per week, up to 3; repeating the stage with a different sticker does not count",
    },
    quantity: 1,
    repeatability: "weekly",
};

export const PIX_CHIP_CONVERSION_SLOT: PixChipSlot = {
    sourceId: PEELY_PAK_CONVERSION_SOURCE,
    sourceName: "Peely Pak",
    // Conversion is verified, but no reachable catalog source for a qualifying duplicate is pinned.
    sourceKind: "unknown",
    context: {
        tableId: "peely-pak/chromatic-duplicate",
        stageLabel: "Receive an excess copy of an already Chromatic Peely Pix from a Peely Pak",
        locationLabel: "Höllvania Central Mall",
    },
    quantity: 1,
    repeatability: "repeatable",
};

const slots = [...PIX_CHIP_TIER_SLOTS, PIX_CHIP_STICKER_SLOT, PIX_CHIP_CONVERSION_SLOT];

export function pixChipPayoutSlot(tableId: string | undefined): PixChipSlot | undefined {
    return slots.find(slot => slot.context.tableId === tableId);
}

/** Verify the payout trigger separately from whether the player can reach it. */
export function matchesPixChipPayoutSlot(route: AcquisitionRoute, slot: PixChipSlot): boolean {
    const { chance, context } = route;
    const expected = slot.context;
    const actionable = slot.sourceKind === "mission";
    return route.rewardItemId === PIX_CHIP_ID && route.rewardAlias.value === "Pix Chip"
        && route.sourceId === slot.sourceId && route.sourceKind === slot.sourceKind
        && context.tableId === expected.tableId && context.stageLabel === expected.stageLabel && context.locationLabel === expected.locationLabel
        && context.difficulty === expected.difficulty && context.variant === expected.variant && context.availabilityWindow === expected.availabilityWindow
        && !context.isEvent && !context.rotation && !context.vendorId && !context.nodeId && !context.gameMode
        && route.availability === (actionable ? "available" : "unknown") && route.repeatability === slot.repeatability
        && route.quantityMin === slot.quantity && route.quantityMax === slot.quantity
        && (actionable ? chance.kind === "known" && chance.semantics === "guaranteed" && chance.value === 1
            : chance.kind === "unknown" && chance.reasonCode === "not-published" && chance.reason === PIX_CHIP_CONVERSION_RATE)
        && route.costsDisposition === "none" && route.costs.length === 0 && route.inputs.length === 0
        && route.inputDisposition === (actionable ? "none" : "unknown")
        && route.prerequisitesDisposition === (actionable ? "known" : "partially-known") && route.prerequisites.length === 2
        && route.prerequisites.some(p => p.kind === "quest" && p.id === PIX_CHIP_ACCESS[0] && p.minimum == null)
        && route.prerequisites.some(p => p.kind === "syndicate-rank" && p.id === PIX_CHIP_ACCESS[1] && p.minimum == null);
}
