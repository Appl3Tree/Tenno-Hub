import { z } from "zod";
import { buildRouteHref, parseRouteHash } from "../../app/routeHash";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const MAX_ENCODED_LENGTH = 8_192;
const MAX_DECOMPRESSED_BYTES = 16_384;
const MAX_STRING_LENGTH = 256;

export const SHARED_BUILD_V1_SCOPE = "Legacy V1 link: weapon rank, Stance and Exilus polarities, target profile, custom target pools, hit location, and conditional settings were not shared. Missing settings use planner defaults.";
export const SHARED_BUILD_V2_SCOPE = "V2 links include the weapon, attack, ranks, capacity settings, equipped catalog mods and Arcane, evolutions, objective, target, and conditional settings. They exclude personal inventory (including custom Rivens), saved-build history, and account identifiers.";

const shortString = z.string().max(MAX_STRING_LENGTH);
const level = z.number().int().min(1).max(9_999);
const slotRank = z.number().int().min(0).max(20);
const slot = z.tuple([shortString, slotRank]).nullable();
const catalogSlot = z.tuple([shortString.refine((id) => !id.startsWith("__riven_inventory_")), slotRank]).nullable();
const buildShape = {
    w: shortString.min(1),
    c: z.boolean(),
    e: z.boolean(),
    ve: shortString.optional(),
    vb: z.number().min(0).max(1).optional(),
    inc: z.record(shortString, shortString).refine((entries) => Object.keys(entries).length <= 8).optional(),
};
const sharedBuildV1 = z.object({
    ...buildShape,
    v: z.literal(1),
    a: z.number().int().min(0).max(16),
    sp: z.array(shortString).max(8).optional(),
    ms: z.array(slot).max(8),
    st: slot.optional(),
    ex: slot.optional(),
    ar: slot.optional(),
    f: shortString.optional(),
    el: level.optional(),
    spMode: z.boolean().optional(),
    hl: shortString.optional(),
    obj: shortString.optional(),
});

const optionalNumber = z.number().optional();
const optionalBoolean = z.boolean().optional();
const targetPool = z.number().min(0).max(1_000_000_000);
const sharedBuildV2 = z.object({
    ...buildShape,
    v: z.literal(2),
    a: z.number().int().min(0).max(255),
    wr: z.number().int().min(0).max(40),
    mr: z.number().int().min(0).max(40),
    sp: z.array(shortString).max(8),
    stp: shortString,
    exp: shortString,
    ms: z.array(catalogSlot).max(8),
    st: catalogSlot,
    ex: catalogSlot,
    ar: catalogSlot,
    it: z.number().int().min(0).max(5).optional(),
    arcaneStats: z.boolean(),
    obj: z.enum(["burst", "scaling", "timeToKill", "windowDps", "meleeDps", "tennokaiDps", "vileDischargeDps"]),
    target: z.object({
        enabled: z.boolean(),
        faction: shortString,
        headshotRatePercent: z.number().min(0).max(100).optional(),
        enemyProfileId: shortString.optional(),
        isEximus: optionalBoolean,
        bossBlastStackCap: optionalBoolean,
        punctureVipStackCap: optionalBoolean,
        isSteelPath: optionalBoolean,
        useCustomStats: z.boolean(),
        baseStats: z.object({ health: targetPool, shields: targetPool, overguard: targetPool, armor: targetPool }),
        scaleByLevel: z.boolean(),
        scalingFaction: shortString,
        baseLevel: level,
        currentLevel: level,
        toxinBypassesShields: z.boolean(),
        enemyShieldGateHitMode: z.enum(["body", "weakspot", "blockedArea"]).optional(),
        nearbyEnemyCount: optionalNumber,
        nearbyGasOuterEnemyCount: optionalNumber,
        nearbyBlastEnemyCount: optionalNumber,
        nearbySwipeTargetCount: optionalNumber,
        nearbyVulcanBlitzEnemyCount: optionalNumber,
        nearbyVulcanBlitzAverageDistanceMeters: optionalNumber,
        nearbyAcidShellsEnemyCount: optionalNumber,
        nearbyAcidShellsAverageDistanceMeters: optionalNumber,
        nearbyThermomagneticShellsEnemyCount: optionalNumber,
        nearbyThermomagneticShellsAverageDistanceMeters: optionalNumber,
        nearbyCombustionBeamEnemyCount: optionalNumber,
        nearbyCombustionBeamAverageDistanceMeters: optionalNumber,
        statusImmunities: z.array(shortString).max(32),
    }),
    cond: z.object({
        conditionalMode: z.enum(["initial", "realistic", "fullyStacked", "custom"]),
        externalConditionalStacks: optionalNumber,
        externalStatusTypeCount: optionalNumber,
        externalVigilanteSetModCount: optionalNumber,
        externalGladiatorSetModCount: optionalNumber,
        externalNiraSetModCount: optionalNumber,
        strainInfectionCystsAtImpact: optionalNumber,
        dreadfulKillshotCurrentHealth: optionalNumber,
        necrophagicVigorHealthDrained: optionalNumber,
        deadlyManeuversShotsRemaining: optionalNumber,
        criticalPrecisionHeadshotProjectiles: optionalNumber,
        unseenDreadInvisibilityActive: optionalBoolean,
        criticalMutationPriorKills: optionalNumber,
        fluxOverdriveOscillatingStatusChancePercent: optionalNumber,
        energyChannelEnergySpent: optionalNumber,
        avengingTruthIncomingDamageBlocked: optionalNumber,
        battacorAltFireChargeCount: optionalNumber,
        sentientBarrageNextDischargeReady: optionalBoolean,
        externalStatusTypes: z.array(shortString).max(32).optional(),
        targetStartsWithHeat: optionalBoolean,
        externalHeatElementalDamageBonusPercent: optionalNumber,
        externalHeatFactionDamageBonusPercent: optionalNumber,
        playerSlidingAtImpact: optionalBoolean,
        meleeComboMultiplier: optionalNumber,
        tennokaiRegularHitsBetweenHeavy: optionalNumber,
        tennokaiBlockedHitsBetweenHeavy: optionalNumber,
        staticDischargeStartingOrder: z.enum(["spinThenOverhead", "overheadThenSpin"]).optional(),
        staticDischargeFirstAnimationSeconds: optionalNumber,
        phantasmaChargeAmmo: optionalNumber,
        targetDistanceMeters: optionalNumber,
        attackFalloffDistanceMeters: optionalNumber,
        targetRadiusMeters: optionalNumber,
        overpressuredRoundsSpreadMinimumDegrees: optionalNumber,
        overpressuredRoundsSpreadMaximumDegrees: optionalNumber,
        warframeArmor: optionalNumber,
        warframeMaxEnergy: optionalNumber,
        warframeEnergyPercent: optionalNumber,
    }),
});

export type SharedBuildPayloadV1 = z.infer<typeof sharedBuildV1>;
export type SharedBuildPayloadV2 = z.infer<typeof sharedBuildV2>;
export type SharedBuildPayload = SharedBuildPayloadV1 | SharedBuildPayloadV2;

type CompressionConstructor = new (format: "deflate-raw") => CompressionStream;
type DecompressionConstructor = new (format: "deflate-raw") => DecompressionStream;

function toBase64Url(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
    if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
    try {
        const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
        const binary = atob(padded);
        return Uint8Array.from(binary, (character) => character.charCodeAt(0));
    } catch {
        return null;
    }
}

async function transformBytes(
    bytes: Uint8Array<ArrayBuffer>,
    stream: CompressionStream | DecompressionStream,
    maxOutputBytes?: number,
): Promise<Uint8Array<ArrayBuffer>> {
    const readable = new Blob([bytes]).stream().pipeThrough(stream);
    const reader = readable.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
        const result = await reader.read();
        if (result.done) break;
        const chunk = result.value instanceof Uint8Array ? result.value : new Uint8Array(result.value);
        if (maxOutputBytes !== undefined && size + chunk.byteLength > maxOutputBytes) {
            await reader.cancel();
            throw new Error("Shared build payload exceeds maximum decompressed size");
        }
        chunks.push(chunk);
        size += chunk.byteLength;
    }
    const output = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return output;
}

function compressionAvailable(): boolean {
    return typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";
}

export async function encodeSharedBuild(payload: SharedBuildPayload): Promise<string> {
    // Project onto the versioned schema before serializing. Even structurally
    // assignable objects may carry private state in extra properties.
    const schema = payload.v === 1 ? sharedBuildV1 : sharedBuildV2;
    const input = encoder.encode(JSON.stringify(schema.parse(payload)));
    if (input.byteLength > MAX_DECOMPRESSED_BYTES) throw new Error("Shared build is too large.");
    if (compressionAvailable()) {
        try {
            const compressed = await transformBytes(input, new (CompressionStream as CompressionConstructor)("deflate-raw"));
            const encoded = `z${payload.v}.${toBase64Url(compressed)}`;
            if (encoded.length <= MAX_ENCODED_LENGTH) return encoded;
        } catch {
            // Some implementations expose the constructor without raw deflate.
        }
    }
    const encoded = `u${payload.v}.${toBase64Url(input)}`;
    if (encoded.length > MAX_ENCODED_LENGTH) throw new Error("Shared build is too large.");
    return encoded;
}

export async function decodeSharedBuild(encoded: string): Promise<SharedBuildPayload | null> {
    try {
        if (typeof encoded !== "string" || encoded.length > MAX_ENCODED_LENGTH || !/^[zu][12]\./.test(encoded)) return null;
        const bytes = fromBase64Url(encoded.slice(3));
        if (!bytes?.byteLength) return null;
        let decodedBytes = bytes;
        if (encoded[0] === "z") {
            if (!compressionAvailable()) return null;
            decodedBytes = await transformBytes(
                bytes,
                new (DecompressionStream as DecompressionConstructor)("deflate-raw"),
                MAX_DECOMPRESSED_BYTES,
            );
        }
        if (decodedBytes.byteLength > MAX_DECOMPRESSED_BYTES) return null;
        const schema = encoded[1] === "1" ? sharedBuildV1 : sharedBuildV2;
        const parsed = schema.safeParse(JSON.parse(decoder.decode(decodedBytes)));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

export async function buildSharedBuildUrl(payload: SharedBuildPayload): Promise<string> {
    // Strip arbitrary window.location.search params so share links stay canonical and never leak query tokens.
    const locationLike = typeof window === "undefined"
        ? { origin: "", pathname: "/Tenno-Hub/", search: "" }
        : { origin: window.location.origin, pathname: window.location.pathname, search: "" };
    return buildRouteHref("build_planner", { b: await encodeSharedBuild(payload) }, locationLike);
}

export function parseSharedBuildFromHash(hash: string): string | null {
    return parseRouteHash(hash)?.params.get("b") ?? null;
}
