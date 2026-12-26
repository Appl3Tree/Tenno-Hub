import {
    ReauditReceiptRecordSchema,
    ReauditStageCountersSchema,
    computeReauditReceiptSha256,
    type ConditionalClaimChance,
    type EvidenceRole,
    type InclusionDecision,
    type ProviderEvidenceRecord,
    type ProviderId,
    type ReauditReceiptRecord,
    type ReauditStageCounters,
    type ReleaseStatus,
    type RewardForm,
    type ScopedAcquisitionClaim,
} from "./acquisitionReauditSchema.ts";
import { dataSourceId } from "./normalizedAcquisitionRoutes";

export const REQUIRED_ONLINE_PROVIDERS: readonly ProviderId[] = [
    "de_official",
    "warframe_wiki",
    "fandom_wiki",
] as const;

export const BANNED_AUTOMATED_SIGNERS: Readonly<Record<string, true>> = {
    "threesourceledgerengine/v1": true,
    auto: true,
    self: true,
    generator: true,
};

export const DEFAULT_PROTECTED_RELEASED_EXPERT_IDS: readonly string[] = [
    "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert", // Primed Fury
    "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarHealthMaxModExpert", // Primed Vigor
    "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert", // Primed Sure Footed
] as const;

const NON_SUPPORTING_EVIDENCE_ROLES: Partial<Record<EvidenceRole, true>> = {
    descriptive_stats_only: true,
    supports_identity_only: true,
    no_matching_record: true,
    outside_scope: true,
    missing_article: true,
    access_failed: true,
    contradicts: true,
};

const NON_PLAYABLE_RELEASE_STATUSES: Partial<Record<ReleaseStatus, true>> = {
    unreleased_unverified: true,
    retrieved_unobtainable: true,
    internal_engine_record: true,
    unresolved_release: true,
};

const EXCLUDED_INCLUSION_DECISIONS: Partial<Record<InclusionDecision, true>> = {
    excluded_unreleased: true,
    excluded_internal: true,
};

const EXCLUSION_EVIDENCE_ROLES = ["supports_identity_only", "supports_release", "historical_only"] as const;

const GENERIC_ENTITY_NAMES: Readonly<Record<string, true>> = {
    mod: true,
    mods: true,
    warframe: true,
    warframes: true,
    weapon: true,
    weapons: true,
    companion: true,
    companions: true,
    arcane: true,
    arcanes: true,
    relic: true,
    relics: true,
    "main page": true,
    acquisition: true,
    "drop table": true,
    "drop tables": true,
};

const STATS_LOCATOR_REGEX = /#(stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)\b/i;
const STATS_SECTION_REGEX = /^(stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)$/i;
const GENERIC_OVERVIEW_PATH_REGEX = /\/(w|wiki)\/(Mod|Mods|Warframe|Warframes|Weapon|Weapons|Companion|Companions|Arcane|Arcanes|Relic|Relics|Main_Page|Acquisition|Drop_Tables?)(?:#.*)?$/i;
const GENERIC_OVERVIEW_LOCATOR_REGEX = /^(Mod#Acquisition|Mods#|Warframe#|Warframes#|Main_Page|Weapon#|Companion#)/i;
const OFFICIAL_NEWS_LABEL_REGEX = /\b(official\s+warframe|official\s+de|official\s+news|de\s+official|de\s+patch\s+notes|official\s+patch\s+notes|official\s+announcement)\b/i;
const ACCESS_ERROR_TEXT_REGEX = /\b(access_failed|timed?\s*out|rate[- ]?limit|http\s*(?:401|403|408|429|500|502|503|504)|cloudflare|blocked|econnrefused|econnreset|network error|failed retrieval)\b/i;
const RETIREMENT_EVIDENCE_REGEX = /\b(?:retired|removed|discontinued|no longer obtainable|no longer available|ended|replaced|succeededbysince|since the operation concluded|obtained the blueprint prior to its removal)\b|\{\{\s*(?:Archived|NotAvailable)\b/i;
// The parameterless Wiki header explicitly says the event concluded on all platforms.
// https://wiki.warframe.com/w/Template:EventOver?oldid=2089894
const COMPLETED_EVENT_HEADER = /^\{\{EventOver\}\}(?=\r?$|\{\{Top\}\})/m;

export function hasRetirementEvidenceWording(excerpt: string): boolean {
    return RETIREMENT_EVIDENCE_REGEX.test(excerpt) || COMPLETED_EVENT_HEADER.test(excerpt);
}
const TRADABLE_POSITIVE_REGEX = /\b(tradable|can be traded|player trading|may be traded|tradeable)\b/i;
const TRADABLE_NEGATIVE_REGEX = /\b(untradable|not tradable|cannot be traded|non-tradable|untradeable|not tradeable)\b/i;
const BANNED_SIGNER_PREFIX_REGEX = /^(threesourceledgerengine|auto|self|generator)(?:[/:\s_-]|$)/i;

const MONTH_NAMES = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
] as const;

export const REAUDIT_FAILURE_CODES = [
    "missing_individual_receipt",
    "invalid_receipt_schema",
    "duplicated_or_mismatched_receipt",
    "receipt_hash_mismatch",
    "stale_upstream_snapshot_fingerprint",
    "missing_required_provider_check",
    "required_provider_access_failed",
    "access_error_promoted_to_no_match",
    "non_independent_pass_signers",
    "banned_automated_signer",
    "pass_b_not_confirmed",
    "mirrored_lineage_not_independent",
    "claim_missing_evidence_record",
    "claim_missing_supporting_evidence",
    "unsupported_claim_evidence_role",
    "stats_section_locator_rejected",
    "generic_overview_locator",
    "wrong_variant_or_sibling_match",
    "claim_variant_mismatch",
    "evidence_excerpt_missing_exact_entity",
    "evidence_excerpt_omits_material_value",
    "evidence_excerpt_contradicts_reward_form",
    "claim_tradable_contradicts_evidence",
    "claim_contradicts_official_drop_table",
    "wiki_url_mislabeled_as_official_news",
    "trade_only_requires_positive_tradable_and_retired_evidence",
    "retired_requires_prior_distribution_and_retirement_evidence",
    "missing_affirmative_release_evidence",
    "unreleased_item_has_active_route",
    "unreleased_item_in_shipped_surface",
    "verified_released_expert_missing_from_shipped",
    "entity_classification_mismatch",
    "pass_a_opportunity_unmapped",
    "shipped_missing_expected_claim",
    "shipped_extra_invented_claim",
    "shipped_duplicate_payout",
    "shipped_collapsed_reward_slots",
    "shipped_quantity_mismatch",
    "shipped_chance_basis_mismatch",
    "shipped_chance_value_mismatch",
    "shipped_claim_field_mismatch",
    "rotating_inactive_misreported_as_retired",
    "uncorroborated_or_false_release_date",
    "alias_resolved_to_wrong_parent",
    "duplicate_alias_across_canonicals",
    "trade_badge_contradicts_verified_eligibility",
    "dom_hidden_alternative_or_broken_control",
    "dom_stale_virtualized_row_label",
    "dom_ineligible_id_in_bulk_goals",
    "dom_optimizer_recommended_suppressed_item",
    "artifact_sha256_mismatch",
    "stale_browser_evidence_revision",
    "aggregate_duplicate_canonical_id",
    "aggregate_omitted_canonical_id",
    "aggregate_unexpected_canonical_id",
    "aggregate_count_mismatch",
    "stage_counter_invariant_violation",
] as const;

export type ReauditValidationFailureCode = (typeof REAUDIT_FAILURE_CODES)[number];

export interface ReauditValidationFailure {
    code: ReauditValidationFailureCode;
    canonicalId: string | null;
    claimId: string | null;
    evidenceId?: string | null;
    message: string;
}

export interface ReauditShippedReleaseDate {
    date: string | null;
    updateName: string | null;
    corroboratedByItemMention: boolean;
    evidenceIds: string[];
}

export interface ReauditShippedEvidenceLink {
    url: string;
    label: string;
    evidenceId?: string;
}

export interface ReauditShippedEntitySnapshot {
    canonicalId: string;
    displayName: string;
    entityKind: string;
    category: string;
    rewardForm: RewardForm;
    releaseStatus: ReleaseStatus;
    tradableBadge: boolean;
    releaseDate?: ReauditShippedReleaseDate | null;
    claims: ScopedAcquisitionClaim[];
    evidenceLinks?: ReauditShippedEvidenceLink[];
}

export interface ReauditAliasResolutionEntry {
    aliasId: string;
    resolvedCanonicalId: string;
    expectedCanonicalId: string;
}

export interface ReauditDomAssertionRecord {
    canonicalId: string;
    route: string;
    engine: string;
    viewport: string;
    revision: string;
    dataFingerprintSha256: string;
    expectedVisibleClaimIds: string[];
    renderedVisibleClaimIds: string[];
    allExpandControlsWorking: boolean;
    brokenControlReason?: string | null;
    virtualizedRowsHaveStaleLabels: boolean;
    staleRowLabelDetail?: string | null;
    bulkGoalAcceptedIneligibleIds: string[];
    optimizerRecommendedSuppressedIds: string[];
}

export interface ReauditArtifactManifest {
    candidateRevision: string;
    expectedArtifactSha256: string;
    actualArtifactSha256: string;
    expectedUpstreamSnapshotSha256: string;
    expectedBrowserReceiptRevision: string;
    expectedDataFingerprintSha256: string;
    reportedAggregateCount: number;
    aggregateCanonicalIds: string[];
    stageCounters?: ReauditStageCounters;
}

export interface ReauditValidationBundleInput {
    expectedCanonicalIds: string[];
    receiptsByCanonicalId: Record<string, unknown>;
    shippedByCanonicalId: Record<string, ReauditShippedEntitySnapshot>;
    shippedPlayableIds: string[];
    shippedGoalEligibleIds: string[];
    shippedMarketLinkIds: string[];
    shippedOptimizerIds: string[];
    protectedReleasedExpertIds?: string[];
    aliasResolutions?: ReauditAliasResolutionEntry[];
    domAssertions?: ReauditDomAssertionRecord[];
    artifactManifest: ReauditArtifactManifest;
    /** Verified upstream slots for each distinct claim, established separately from receipt claims. */
    independentClaimBindingsByCanonicalId?: ReadonlyMap<string, readonly ReauditClaimBinding[]>;
    independentExpectedClaimsByCanonicalId?: Record<string, ScopedAcquisitionClaim[]>;
}

export interface ReauditValidationResult {
    passed: boolean;
    failures: ReauditValidationFailure[];
    reopenedCanonicalIds: string[];
    stageCounters: ReauditStageCounters;
}

export interface ReviewedDeCategoricalPayout {
    evidenceId: string;
    locator: string;
    payoutSlot: string;
    sourceId: string;
    sourceName: string;
    section: string;
    excerpt: string;
    contentSha256: string;
    quantity: number;
    slotChance: number;
    triggerChance: number | null;
}

export interface ReauditClaimBinding {
    claimId: string;
    opportunityIds: readonly string[];
    /** The run must reproduce a full raw pool for these merged slots; null is a missing proof. */
    deCategoricalPayout?: ReviewedDeCategoricalPayout | null;
}

function normalizeText(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function isWikiHost(rawUrl: string): boolean {
    try {
        const host = new URL(rawUrl).hostname.toLowerCase();
        return host === "wiki.warframe.com" || host === "warframe.fandom.com" || host.endsWith(".fandom.com");
    } catch {
        return false;
    }
}

function isStatsLocator(record: ProviderEvidenceRecord): boolean {
    return (
        STATS_LOCATOR_REGEX.test(record.locator)
        || STATS_LOCATOR_REGEX.test(record.url)
        || STATS_LOCATOR_REGEX.test(record.finalUrl)
        || STATS_LOCATOR_REGEX.test(record.permanentUrl)
        || STATS_SECTION_REGEX.test(record.section.trim())
    );
}

function isGenericOverviewLocator(record: ProviderEvidenceRecord): boolean {
    return (
        GENERIC_OVERVIEW_PATH_REGEX.test(record.url)
        || GENERIC_OVERVIEW_PATH_REGEX.test(record.finalUrl)
        || GENERIC_OVERVIEW_PATH_REGEX.test(record.permanentUrl)
        || GENERIC_OVERVIEW_LOCATOR_REGEX.test(record.locator.trim())
    );
}

function isExactEntityNameCompatible(
    expectedDisplayName: string,
    expectedVariant: string,
    allowedAliases: readonly string[],
    matchedEntityName: string | null,
    excerpt: string,
): boolean {
    if (!matchedEntityName) {
        return false;
    }
    const normExpected = normalizeText(expectedDisplayName);
    const normMatched = normalizeText(matchedEntityName);
    if (!normMatched || GENERIC_ENTITY_NAMES[normMatched]) {
        return false;
    }

    const normVariant = normalizeText(expectedVariant);
    if (normVariant === "primed" || normExpected.startsWith("primed ")) {
        if (!normMatched.startsWith("primed ")) {
            return false;
        }
        const expectedTail = normExpected.replace(/^primed\s+/, "");
        const matchedTail = normMatched.replace(/^primed\s+/, "");
        if (expectedTail !== matchedTail) {
            return false;
        }
    }

    if (normExpected.endsWith(" claws")) {
        if (!normMatched.includes("claws")) {
            return false;
        }
        const normExcerpt = normalizeText(excerpt);
        if (!normExcerpt.includes("claws") && !normExcerpt.includes("beast weapon") && !normExcerpt.includes("companion weapon")) {
            return false;
        }
    }

    if (normMatched === normExpected) {
        return true;
    }

    const normalizedAliases = allowedAliases
        .map((alias) => normalizeText(alias))
        .filter((alias) => alias.length > 0 && !GENERIC_ENTITY_NAMES[alias]);
    return normalizedAliases.includes(normMatched);
}

function isValidEntityMentionedInExcerpt(
    expectedDisplayName: string,
    allowedAliases: readonly string[],
    excerpt: string,
): boolean {
    const normExcerpt = normalizeText(excerpt);
    const normExpected = normalizeText(expectedDisplayName);
    if (normExcerpt.includes(normExpected)) {
        return true;
    }
    for (const alias of allowedAliases) {
        const normAlias = normalizeText(alias);
        if (normAlias.length >= 3 && !GENERIC_ENTITY_NAMES[normAlias] && normExcerpt.includes(normAlias)) {
            return true;
        }
    }
    return false;
}

// The publisher names the three blueprints in a shared sentence rather than repeating the suffix.
// Treat that grammar as a typed offer, not a base-name alias for any blueprint or built item.
function quotedFalseProfitBlueprintCredits(
    record: ProviderEvidenceRecord, receipt: Pick<ReauditReceiptRecord, "canonicalId" | "displayName">,
): number | undefined {
    const tier = /^items:\/Lotus\/Types\/StoreItems\/Consumables\/Restoratives\/CreditChip(Small|Medium|Large)Blueprint$/.exec(receipt.canonicalId)?.[1];
    const sizeName = tier === "Small" ? "Humble" : tier === "Medium" ? "Faithful" : tier === "Large" ? "Passionate" : undefined;
    if (!sizeName) return undefined;
    const name = `${sizeName} Void Offering`;
    if (receipt.displayName !== `${name} Blueprint`) return undefined;
    if (record.provider === "de_official"
        && record.permanentUrl === "https://www.warframe.com/en/news/operation-false-profit-0"
        && record.locator === "OPERATION FALSE PROFIT#HERE'S WHAT YOU'LL NEED TO DO") {
        const list = /^Blueprints for three Void Offerings are available in the Market: ([^\n]+)\.$/.exec(record.excerpt)?.[1];
        const amount = list?.split(/, (?=[A-Z])| and /).find(offer => offer.startsWith(`${name} (`))
            ?.match(/\(([\d,]+) Credits\)$/)?.[1];
        return amount === undefined ? undefined : Number(amount.replaceAll(",", ""));
    }
    const page = `https://wiki.warframe.com/w/${name.replaceAll(" ", "_")}?oldid=`;
    if (record.provider !== "warframe_wiki" || record.evidenceRole !== "historical_only"
        || !record.permanentUrl.startsWith(page) || record.locator !== `${name}#Acquisition`) return undefined;
    const lines = record.excerpt.split("\n");
    if (lines.length !== 2 || !lines[0]?.startsWith(`The ${name} could be purchased for `)
        || !lines[0].endsWith("it was discontinued after the event officially ended.")
        || !lines[1]?.startsWith("*Void Offerings were mistakenly released prior to the event as reusable [[blueprints]], rather than individual charges.")) return undefined;
    const amount = /\{\{cc\|([\d,]+)\}\} from the \[\[Market\]\]/.exec(lines[0])?.[1];
    return amount === undefined ? undefined : Number(amount.replaceAll(",", ""));
}

const CAVE_BLUEPRINT_RECIPES: Readonly<Record<string, string | undefined>> = {
    DaxDuviriHammerBlueprint: "Sampotes",
    DaxDuviriKatanaBlueprint: "Syam",
    DaxDuviriMaceShieldBlueprint: "Argo & Vel",
    DaxDuviriPolearmBlueprint: "Edun",
    DaxDuviriTwoHandedKatanaBlueprint: "Azothane",
};

/** A first-unlock offer names the blueprint before the weapon, and quotes two distinct currencies. */
export function quotedCaveBlueprintPathos(
    record: Pick<ProviderEvidenceRecord, "provider" | "permanentUrl" | "locator" | "excerpt">,
    entity: Pick<ReauditReceiptRecord, "canonicalId" | "displayName">,
): number | undefined {
    const leaf = /^items:\/Lotus\/Types\/Recipes\/Weapons\/(DaxDuviri\w+Blueprint)$/.exec(entity.canonicalId)?.[1];
    const weapon = leaf && CAVE_BLUEPRINT_RECIPES[leaf];
    if (!weapon || entity.displayName !== `${weapon} Blueprint` || record.provider !== "warframe_wiki"
        || record.locator !== `${weapon}#Acquisition` || !URL.canParse(record.permanentUrl)) return undefined;
    const article = new URL(record.permanentUrl);
    const title = weapon.replaceAll(" ", "_");
    if (article.origin !== "https://wiki.warframe.com" || !article.searchParams.has("oldid")
        || (article.pathname !== `/w/${title}` && article.pathname !== `/w/${encodeURIComponent(title)}`)) return undefined;
    const offer = /^The Blueprint for (.+?) can be purchased in \[\[Teshin's Cave\]\] for ([1-9]\d*) \{\{Resource\|Pathos Clamp\}\} or \{\{pc\|\d+\}\}\. Purchasing using the former will unlock the \[\[Drifter\]\]-compatible version and the (?:blueprint for a \[\[Warframes\|Warframe\]\]-compatible version|\[\[Warframes\|Warframe\]\]-compatible blueprint); purchasing using the latter will unlock both versions\.$/.exec(record.excerpt);
    return offer?.[1] === weapon ? Number(offer[2]) : undefined;
}

export function evidenceNamesExactEntity(record: ProviderEvidenceRecord,
    receipt: Pick<ReauditReceiptRecord, "canonicalId" | "displayName" | "aliases">): boolean {
    return isValidEntityMentionedInExcerpt(receipt.displayName, receipt.aliases, record.excerpt)
        || quotedFalseProfitBlueprintCredits(record, receipt) !== undefined
        || quotedCaveBlueprintPathos(record, receipt) !== undefined;
}

function containsWholeNumberToken(text: string, value: number): boolean {
    const raw = String(value);
    const formatted = value.toLocaleString("en-US");
    const rawRegex = new RegExp(`(?<!\\d)${raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)`);
    if (rawRegex.test(text)) {
        return true;
    }
    if (formatted !== raw) {
        const formattedRegex = new RegExp(`(?<!\\d)${formatted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)`);
        if (formattedRegex.test(text)) {
            return true;
        }
    }
    return false;
}

const IRON_WAKE_SOURCE_ID = "data:vendor/iron-wake/steel-meridian-surplus";

function ironWakePriceIsSupported(claim: ScopedAcquisitionClaim, records: readonly ProviderEvidenceRecord[]): boolean {
    if (claim.costs.length !== 1 || normalizeText(claim.costs[0]!.currency) !== "credits") return false;
    const amount = claim.costs[0]!.amount;
    const hotfixes = records.filter((record) => record.provider === "de_patch_notes"
        && (record.permanentUrl === "https://www.warframe.com/en/patch-notes/pc/34-0-1"
            || record.url === "https://www.warframe.com/en/patch-notes/pc/34-0-1"));
    for (const { excerpt } of hotfixes) {
        // The first amount is the erroneous Platinum price, not an alternate payment.
        const correction = excerpt.match(/\binstead of ([\d,]+(?:\.\d+)?)(k)? Credits in the Steel Meridian Surplus\b/i);
        if (correction) return amount === Number(correction[1]!.replace(/,/g, "")) * (correction[2] ? 1000 : 1);
    }
    if (hotfixes.length > 0) return false;
    for (const record of records) {
        if (record.provider !== "warframe_wiki" || record.locator !== "Flawed Mods#Details") continue;
        const rarity = record.excerpt.match(/\bRarity\s*=\s*"(Common|Uncommon|Rare)"/i)?.[1];
        if (!rarity) continue;
        const tier = record.excerpt.match(new RegExp(`([\\d,]+) Credits for ${rarity}\\b`, "i"));
        if (tier) return amount === Number(tier[1]!.replace(/,/g, ""));
    }
    return false;
}

function sameChance(left: number | null | undefined, right: number | null | undefined): boolean {
    if (left == null || right == null) {
        return left == null && right == null;
    }
    return Math.abs(left - right) < 1e-9;
}

const ENIGMA_MODULE = "Module:DropTables/data";

/** Read the trigger and this blueprint's slot from one pinned, named Enigma deck. */
export function readQuotedEnigmaBlueprint(
    record: Pick<ProviderEvidenceRecord, "provider" | "permanentUrl" | "revision" | "contentSha256" | "section" | "locator" | "excerpt">,
    canonicalId: string,
): { sourceName: string; reward: string; trigger: number; slot: number } | null {
    if (record.provider !== "warframe_wiki" || record.section !== ENIGMA_MODULE || !record.contentSha256) return null;
    const revision = /^https:\/\/wiki\.warframe\.com\/w\/Module:DropTables\/data\?oldid=([1-9]\d*)$/.exec(record.permanentUrl)?.[1];
    if (!revision || record.revision !== `revid:${revision}`) return null;
    const recipe = /^items:\/Lotus\/Types\/Recipes\/Weapons\/(?:DaxDuviriAsymmetricalLongBowPlayerWeaponBlueprint|WeaponParts\/DaxDuviriAsymmetricalLongBow(Grip|LowerLimb|String|UpperLimb)Blueprint)$/.exec(canonicalId);
    if (!recipe) return null;
    const reward = recipe[1] ? `Cinta ${recipe[1].replace(/Limb$/, " Limb")} Blueprint` : "Cinta Blueprint";
    const deck = /^\["(Duviri Enigma \((?:Archarbor|Multiplayer|Single Player)\))"\] = \{\s*BlueprintChance = ([1-9]\d*),\s*Blueprints = \{\s*([\s\S]+?)\r?\n[ \t]*\},\r?\n[ \t]*Name = "\1",$/.exec(record.excerpt);
    if (!deck || record.locator !== `${ENIGMA_MODULE}#Containers[${deck[1]}].Blueprints`) return null;
    const trigger = Number(deck[2]) / 100;
    if (trigger > 1) return null;
    const slots = new Map<string, number>();
    let total = 0;
    for (const line of deck[3]!.split(/\r?\n/)) {
        const cell = /^\{ "(Cinta(?: (?:Grip|Lower Limb|String|Upper Limb))? Blueprint)", "Blueprint", ([1-9]\d*) \},?$/.exec(line.trim());
        if (!cell || slots.has(cell[1]!)) return null;
        const weight = Number(cell[2]);
        slots.set(cell[1]!, weight);
        total += weight;
    }
    const weight = slots.get(reward);
    return slots.size === 5 && total === 100 && weight !== undefined
        ? { sourceName: deck[1]!, reward, trigger, slot: weight / 100 } : null;
}

/** Alternation and pity curves establish a conditional payout, not fixed overall odds. */
function supportsQuotedConditionalMechanic(
    record: ProviderEvidenceRecord,
    claim: ScopedAcquisitionClaim,
    conditional: ConditionalClaimChance,
): boolean {
    if (record.provider !== "warframe_wiki" || conditional.slotSemantics !== "independent-roll") return false;
    if (claim.sourceId === "data:node/mars/tyana-pass" && claim.methodKind === "mission_drop"
        && record.locator === "Mirror Defense#Tyana_Pass" && conditional.slotChance === 1 && conditional.trigger.kind === "unknown") {
        const slot = /^claim:route:tyana-fragment\/([01])\/remnants-(normal|steel-path)$/.exec(claim.claimId);
        if (!slot) return false;
        const [color, name] = slot[1] === "0" ? ["Blue", "Belric"] : ["Red", "Rania"];
        const quantity = slot[2] === "normal" ? 5 : 7;
        const lines = record.excerpt.split("\n");
        if (lines.length !== 2) return false;
        const [sourceLine, payoutLine] = lines;
        return claim.canonicalId === `items:/Lotus/Types/Items/MiscItems/LastWishItems/${color}Crystal`
            && claim.sourceName === "Tyana Pass" && claim.location === "Tyana Pass, Mars"
            && normalizeText(conditional.condition).includes(normalizeText(`${name} Crystal Fragment`))
            && claim.quantityMin === quantity && claim.quantityMax === quantity
            && sourceLine!.startsWith("Tyana Pass is the primary source ")
            && sourceLine!.includes(`{{Resource|${name} Crystal Fragment|`)
            && payoutLine === "*Collecting 50 Citrine's Remnants awards 5 fragments (7 on [[The Steel Path]]), cycling between the two types.";
    }
    if (claim.sourceId !== "data:vendor/baro-ki-teer/void-surplus" || claim.methodKind !== "baro_kiteer"
        || claim.claimId !== "claim:route:void-surplus/nobilis-signa"
        || claim.canonicalId !== "items:/Lotus/Upgrades/Skins/Crowns/KiTeerSignaCrown"
        || claim.sourceName !== "Void Surplus"
        || !normalizeText(conditional.condition).includes("base chance")
        || record.locator !== "Void Surplus#Legendary" || conditional.trigger.kind !== "known"
        || conditional.trigger.semantics !== "guaranteed" || conditional.trigger.value !== 1) return false;
    const lines = record.excerpt.split("\n");
    if (lines.length !== 2) return false;
    const [sourceLine, payoutLine] = lines;
    const payout = /^\*\{\{Cosmetic\|Ki'Teer Nobilis Signa\}\} \((\d+(?:\.\d+)?)% drop rate \+ 4% per opened Void Surplus /.exec(payoutLine ?? "");
    return payout !== null && sameChance(conditional.slotChance, Number(payout[1]) / 100)
        && claim.quantityMin === 1 && claim.quantityMax === 1
        && claim.costs.length === 1 && claim.costs[0]?.amount === 50_000 && normalizeText(claim.costs[0].currency) === "credits"
        && sourceLine === "The '''Void Surplus''' is a lootbox sold by [[Baro Ki'Teer]] for {{cc|50,000}} once per visit.";
}

/** Read the separate percent literals in a single quoted DE source header and payout row. */
export function readQuotedDropChances(rowExcerpt: string): { trigger: number | null; slot: number | null } {
    const trigger = rowExcerpt.match(/\|\s*[^|\n]*?\bDrop Chance:\s*(\d+(?:\.\d+)?)%\s*\|/i)?.[1];
    const slot = rowExcerpt.match(/\((\d+(?:\.\d+)?)%\)\s*$/)?.[1];
    return {
        trigger: trigger === undefined ? null : Number(trigger) / 100,
        slot: slot === undefined ? null : Number(slot) / 100,
    };
}

export interface RegionResourceSlot {
    region: string;
    reward: string;
    quantityMin: number;
    quantityMax: number;
    chance: number;
}

/** Read the retained Wiki quantity cell and keep {{Math}}'s displayed rounding. */
export function readRegionResourceSlot(row: string): RegionResourceSlot | null {
    const cells = row.trim().split("||").map((cell) => cell.trim());
    if (cells.length !== 5) return null;
    const region = cells[0]!.match(/^\|\s*([^|]+)$/)?.[1];
    const reward = cells[1]!.match(/^\{\{Resource\|([^|}]+)\}\}$/i)?.[1];
    const quantity = cells[2]!.match(/^(\d+)(?:-(\d+))?x$/);
    if (!region || !reward || !quantity) return null;
    const quantityMin = Number(quantity[1]);
    const quantityMax = Number(quantity[2] ?? quantity[1]);
    if (quantityMin <= 0 || quantityMax < quantityMin || !Number.isSafeInteger(quantityMax)) return null;
    const percent = cells[4]!.match(/^(\d+(?:\.\d+)?)%$/)?.[1];
    if (percent !== undefined) return { region, reward, quantityMin, quantityMax, chance: Number(percent) / 100 };
    const formula = cells[4]!.match(/^\{\{Math\|(\d+(?:\.\d+)?)%\s*\/\s*([1-9]\d*)\|p=y\|round=0\.01\}\}$/i);
    if (!formula) return null;
    return { region, reward, quantityMin, quantityMax, chance: Math.round(Number(formula[1]) * 100 / Number(formula[2])) / 10_000 };
}

export function matchesRegionResourceQuantity(
    slot: RegionResourceSlot,
    claim: Pick<ScopedAcquisitionClaim, "quantityMin" | "quantityMax">,
): boolean {
    if (slot.quantityMin !== slot.quantityMax) {
        return slot.quantityMin === claim.quantityMin && slot.quantityMax === claim.quantityMax;
    }
    const quantityMin = claim.quantityMin ?? 1;
    return slot.quantityMin === quantityMin && slot.quantityMax === (claim.quantityMax ?? quantityMin);
}

export function readRegionalTableRoll(record: ProviderEvidenceRecord, sourceId: string): { trigger: number; slot: number } | null {
    if (record.provider !== "de_official" || record.evidenceRole !== "supports_table_trigger" || record.contentSha256 === null
        || record.section !== "Resource Drops by Source" || !record.locator.startsWith("Resource Drops by Source :: ")) return null;
    const [section, source, , payout] = record.excerpt.split(" | ");
    if (section !== record.section || !source || dataSourceId(["resource-by-avatar", source]) !== sourceId
        || !payout?.startsWith("Region Resource — ")) return null;
    const { trigger, slot } = readQuotedDropChances(record.excerpt);
    return trigger != null && slot != null ? { trigger, slot } : null;
}

function sameConditionalChance(left: ScopedAcquisitionClaim["conditionalChance"], right: ScopedAcquisitionClaim["conditionalChance"]): boolean {
    if (!left || !right) return !left && !right;
    if (left.slotSemantics !== right.slotSemantics || left.condition !== right.condition
        || !sameChance(left.slotChance, right.slotChance) || !sameChance(left.effectiveChance, right.effectiveChance)) return false;
    if (left.trigger.kind === "known" && right.trigger.kind === "known") {
        return left.trigger.semantics === right.trigger.semantics && sameChance(left.trigger.value, right.trigger.value);
    }
    return left.trigger.kind === "unknown" && right.trigger.kind === "unknown" && left.trigger.reason === right.trigger.reason;
}

function containsDateInText(textLower: string, isoDate: string): boolean {
    if (textLower.includes(isoDate.toLowerCase())) {
        return true;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
    if (!match) {
        return false;
    }
    const year = match[1];
    const monthIndex = Number(match[2]) - 1;
    const day = Number(match[3]);
    if (monthIndex < 0 || monthIndex >= MONTH_NAMES.length) {
        return false;
    }
    const monthFull = MONTH_NAMES[monthIndex];
    const monthShort = monthFull.slice(0, 3);
    const patterns = [
        `${monthFull} ${day}, ${year}`,
        `${monthFull} ${String(day).padStart(2, "0")}, ${year}`,
        `${day} ${monthFull} ${year}`,
        `${monthShort} ${day}, ${year}`,
        `${day} ${monthShort} ${year}`,
    ];
    return patterns.some((pattern) => textLower.includes(pattern));
}

function resolveVerifiedTradable(receipt: ReauditReceiptRecord): boolean {
    if (receipt.verifiedTradable !== undefined) {
        return receipt.verifiedTradable;
    }
    if (receipt.claims.length > 0) {
        return receipt.claims.some((claim) => claim.tradable);
    }
    return false;
}

function checkMirroredWikiLineage(supportingRecords: readonly ProviderEvidenceRecord[]): boolean {
    if (supportingRecords.length === 0) {
        return false;
    }
    const wikiRecords = supportingRecords.filter(
        (record) => record.provider === "warframe_wiki" || record.provider === "fandom_wiki",
    );
    if (wikiRecords.length === 0) {
        return false;
    }

    const wikiOriginFamilies = new Set(wikiRecords.map((record) => normalizeText(record.upstreamLineage.originFamily)));
    const wikiTemplates = new Set(
        wikiRecords
            .map((record) => record.upstreamLineage.sharedTemplateId)
            .filter((value): value is string => Boolean(value))
            .map((value) => normalizeText(value)),
    );

    const hasIndependentPrimary = supportingRecords.some((record) => {
        if (record.provider === "de_official" || record.provider === "de_patch_notes") {
            return true;
        }
        if (record.provider === "corroborating" || record.provider === "public_export") {
            const origin = normalizeText(record.upstreamLineage.originFamily);
            const template = record.upstreamLineage.sharedTemplateId
                ? normalizeText(record.upstreamLineage.sharedTemplateId)
                : null;
            return !wikiOriginFamilies.has(origin) && (!template || !wikiTemplates.has(template));
        }
        return false;
    });

    if (hasIndependentPrimary) {
        return false;
    }

    const hasWarframeWiki = wikiRecords.some((record) => record.provider === "warframe_wiki");
    const hasFandomWiki = wikiRecords.some((record) => record.provider === "fandom_wiki");

    if (hasWarframeWiki && hasFandomWiki) {
        const warframeWiki = wikiRecords.filter((r) => r.provider === "warframe_wiki");
        const fandomWiki = wikiRecords.filter((r) => r.provider === "fandom_wiki");
        for (const left of warframeWiki) {
            for (const right of fandomWiki) {
                const sameTemplate =
                    Boolean(left.upstreamLineage.sharedTemplateId)
                    && Boolean(right.upstreamLineage.sharedTemplateId)
                    && normalizeText(left.upstreamLineage.sharedTemplateId ?? "")
                        === normalizeText(right.upstreamLineage.sharedTemplateId ?? "");
                const sameOrigin =
                    normalizeText(left.upstreamLineage.originFamily)
                    === normalizeText(right.upstreamLineage.originFamily);
                const explicitMirror =
                    Boolean(left.upstreamLineage.mirroredFrom) || Boolean(right.upstreamLineage.mirroredFrom);
                if (sameTemplate || sameOrigin || explicitMirror) {
                    return true;
                }
            }
        }
    }

    return wikiRecords.some(
        (record) => Boolean(record.upstreamLineage.mirroredFrom) && record.upstreamLineage.sharedLineageAcknowledged !== true,
    );
}

function isProviderRecordValidSupport(
    record: ProviderEvidenceRecord,
    receipt: ReauditReceiptRecord,
    allowedRoles: readonly EvidenceRole[],
): boolean {
    if (!allowedRoles.includes(record.evidenceRole)) {
        return false;
    }
    if (!record.exactEntityMatched) {
        return false;
    }
    if (isStatsLocator(record) || isGenericOverviewLocator(record)) {
        return false;
    }
    if (
        !isExactEntityNameCompatible(
            receipt.displayName,
            receipt.variant,
            receipt.aliases,
            record.matchedEntityName,
            record.excerpt,
        )
    ) {
        return false;
    }
    return evidenceNamesExactEntity(record, receipt);
}

function checkRewardFormAgainstExcerpt(
    rewardForm: RewardForm,
    excerptsLower: string,
): string | null {
    switch (rewardForm) {
        case "blueprint":
            if (!excerptsLower.includes("blueprint")) {
                return `Reward form "blueprint" is not substantiated by supporting evidence excerpts.`;
            }
            return null;
        case "companion_precept":
            if (
                !excerptsLower.includes("precept")
                || /\bnot a precept\b/.test(excerptsLower)
                || ((/\bbeast weapon\b/.test(excerptsLower) || /\bcompanion weapon\b/.test(excerptsLower))
                    && !/\bprecept mod\b/.test(excerptsLower))
            ) {
                return `Reward form "companion_precept" is contradicted or unsupported by supporting evidence excerpts.`;
            }
            return null;
        case "companion_weapon":
            if (!excerptsLower.includes("weapon") && !excerptsLower.includes("claws")) {
                return `Reward form "companion_weapon" is not substantiated by supporting evidence excerpts.`;
            }
            return null;
        case "mod":
            if (!/\bmod\b|\bmods\b/.test(excerptsLower)) {
                return `Reward form "mod" is not substantiated by supporting evidence excerpts.`;
            }
            return null;
        case "relic":
            if (!excerptsLower.includes("relic")) {
                return `Reward form "relic" is not substantiated by supporting evidence excerpts.`;
            }
            return null;
        case "arcane":
            if (!excerptsLower.includes("arcane")) {
                return `Reward form "arcane" is not substantiated by supporting evidence excerpts.`;
            }
            return null;
        case "built_item":
            if (/\b(blueprint only|only the blueprint)\b/.test(excerptsLower)) {
                return `Reward form "built_item" is contradicted by blueprint-only evidence.`;
            }
            return null;
        default:
            return null;
    }
}

export function validateReauditBundle(
    input: ReauditValidationBundleInput,
): ReauditValidationResult {
    const failures: ReauditValidationFailure[] = [];
    const seenFailureKeys = new Set<string>();
    const reopenedSet = new Set<string>();

    const addFailure = (
        code: ReauditValidationFailureCode,
        canonicalId: string | null,
        claimId: string | null,
        message: string,
        evidenceId: string | null = null,
        reopen = false,
    ): void => {
        const dedupeKey = `${code}|${canonicalId ?? ""}|${claimId ?? ""}|${evidenceId ?? ""}|${message}`;
        if (!seenFailureKeys.has(dedupeKey)) {
            seenFailureKeys.add(dedupeKey);
            failures.push({
                code,
                canonicalId,
                claimId,
                ...(evidenceId ? { evidenceId } : {}),
                message,
            });
        }
        if (reopen && canonicalId) {
            reopenedSet.add(canonicalId);
        }
    };

    const parsedReceipts = new Map<string, ReauditReceiptRecord>();
    const seenReceiptHashes = new Map<string, string>();
    const aliasOwners = new Map<string, string>();

    const expectedIdSet = new Set(input.expectedCanonicalIds);
    const playableSet = new Set(input.shippedPlayableIds);
    const goalSet = new Set(input.shippedGoalEligibleIds);
    const marketSet = new Set(input.shippedMarketLinkIds);
    const optimizerSet = new Set(input.shippedOptimizerIds);

    let collectedCount = 0;
    let parsedCount = 0;
    let exactIdentityMatchedCount = 0;
    let claimSubstantiatedCount = 0;
    let independentlyCheckedCount = 0;
    let disputedCount = 0;
    let fixedCount = 0;
    let renderedCount = 0;
    let visuallyInspectedCount = 0;
    let releasedCount = 0;

    // 1. Validate presence, schema, hash, independence, required providers, and upstream fingerprint per expected canonical ID.
    for (const canonicalId of input.expectedCanonicalIds) {
        const rawReceipt = input.receiptsByCanonicalId[canonicalId];
        if (rawReceipt === undefined || rawReceipt === null) {
            addFailure(
                "missing_individual_receipt",
                canonicalId,
                null,
                `Missing individual Pass A / Pass B review receipt for "${canonicalId}".`,
                null,
                true,
            );
            continue;
        }
        collectedCount += 1;

        const parsed = ReauditReceiptRecordSchema.safeParse(rawReceipt);
        if (!parsed.success) {
            const firstIssue = parsed.error.issues[0];
            addFailure(
                "invalid_receipt_schema",
                canonicalId,
                null,
                `Receipt failed v2 schema validation at ${firstIssue?.path.join(".") || "(root)"}: ${firstIssue?.message ?? "unknown error"}`,
                null,
                true,
            );
            continue;
        }
        parsedCount += 1;

        const receipt = parsed.data;
        parsedReceipts.set(canonicalId, receipt);

        if (receipt.canonicalId !== canonicalId) {
            addFailure(
                "duplicated_or_mismatched_receipt",
                canonicalId,
                null,
                `Receipt keyed under "${canonicalId}" actually belongs to "${receipt.canonicalId}".`,
                null,
                true,
            );
        }

        if (receipt.passA.exactEntity.canonicalId !== canonicalId) {
            addFailure(
                "duplicated_or_mismatched_receipt",
                canonicalId,
                null,
                `Pass A exactEntity.canonicalId "${receipt.passA.exactEntity.canonicalId}" does not match "${canonicalId}".`,
                null,
                true,
            );
        }

        if (normalizeText(receipt.passA.exactEntity.variant) !== normalizeText(receipt.variant)) {
            addFailure(
                "wrong_variant_or_sibling_match",
                canonicalId,
                null,
                `Pass A exactEntity.variant "${receipt.passA.exactEntity.variant}" does not match receipt variant "${receipt.variant}".`,
                null,
                true,
            );
        }

        const expectedHash = computeReauditReceiptSha256(receipt);
        if (receipt.passB.receiptSha256.toLowerCase() !== expectedHash.toLowerCase()) {
            addFailure(
                "receipt_hash_mismatch",
                canonicalId,
                null,
                `passB.receiptSha256 (${receipt.passB.receiptSha256}) does not match recomputed receipt hash (${expectedHash}).`,
                null,
                true,
            );
        }

        const priorOwner = seenReceiptHashes.get(receipt.passB.receiptSha256.toLowerCase());
        if (priorOwner && priorOwner !== canonicalId) {
            addFailure(
                "duplicated_or_mismatched_receipt",
                canonicalId,
                null,
                `Receipt hash ${receipt.passB.receiptSha256} is duplicated from "${priorOwner}".`,
                null,
                true,
            );
        } else {
            seenReceiptHashes.set(receipt.passB.receiptSha256.toLowerCase(), canonicalId);
        }

        if (
            receipt.inputFingerprintSha256.toLowerCase()
            !== input.artifactManifest.expectedUpstreamSnapshotSha256.toLowerCase()
        ) {
            addFailure(
                "stale_upstream_snapshot_fingerprint",
                canonicalId,
                null,
                `Receipt inputFingerprintSha256 (${receipt.inputFingerprintSha256}) is stale against upstream snapshot (${input.artifactManifest.expectedUpstreamSnapshotSha256}).`,
                null,
                true,
            );
        }

        // Duplicate alias across canonicals check
        for (const alias of receipt.aliases) {
            const normAlias = normalizeText(alias);
            const existingOwner = aliasOwners.get(normAlias);
            if (existingOwner && existingOwner !== canonicalId) {
                addFailure(
                    "duplicate_alias_across_canonicals",
                    canonicalId,
                    null,
                    `Alias "${alias}" is claimed by both "${existingOwner}" and "${canonicalId}".`,
                );
            } else {
                aliasOwners.set(normAlias, canonicalId);
            }
        }

        // Two-pass signer independence
        if (
            normalizeText(receipt.passA.researcherId) === normalizeText(receipt.passB.reviewerId)
            || !receipt.passB.distinctFromResearcher
        ) {
            addFailure(
                "non_independent_pass_signers",
                canonicalId,
                null,
                `Pass A researcher ("${receipt.passA.researcherId}") and Pass B reviewer ("${receipt.passB.reviewerId}") must be distinct independent actors.`,
                null,
                true,
            );
        }
        const normPassASigner = normalizeText(receipt.passA.researcherId);
        if (BANNED_AUTOMATED_SIGNERS[normPassASigner] || BANNED_SIGNER_PREFIX_REGEX.test(normPassASigner)) {
            addFailure(
                "banned_automated_signer",
                canonicalId,
                null,
                `Pass A researcher "${receipt.passA.researcherId}" is a banned automated self-signer.`,
                null,
                true,
            );
        }
        const normPassBSigner = normalizeText(receipt.passB.reviewerId);
        if (BANNED_AUTOMATED_SIGNERS[normPassBSigner] || BANNED_SIGNER_PREFIX_REGEX.test(normPassBSigner)) {
            addFailure(
                "banned_automated_signer",
                canonicalId,
                null,
                `Pass B reviewer "${receipt.passB.reviewerId}" is a banned automated self-signer.`,
                null,
                true,
            );
        }
        if (receipt.passB.verdict !== "confirmed") {
            if (receipt.passB.verdict === "disputed") {
                disputedCount += 1;
            }
            addFailure(
                "pass_b_not_confirmed",
                canonicalId,
                null,
                `Pass B verdict is "${receipt.passB.verdict}" rather than "confirmed".`,
                null,
                true,
            );
        } else {
            independentlyCheckedCount += 1;
        }

        // Required online provider checks & access-error promotion checks
        const checksById = new Map<string, ProviderEvidenceRecord>();
        const providersPresent = new Set<ProviderId>();
        let hasExactMatchedProvider = false;

        for (const check of receipt.providerChecks) {
            checksById.set(check.evidenceId, check);
            providersPresent.add(check.provider);

            if (check.exactEntityMatched) {
                hasExactMatchedProvider = true;
            }

            // Detect access_failed promoted to no_matching_record
            if (check.evidenceRole === "no_matching_record") {
                const failedHttp = check.httpStatus !== undefined && (check.httpStatus === 0 || check.httpStatus >= 400);
                const missingContentHash = check.contentSha256 === null;
                const combinedNotes = `${check.excerpt} ${check.limitations.join(" ")}`;
                if (failedHttp || missingContentHash || ACCESS_ERROR_TEXT_REGEX.test(combinedNotes)) {
                    addFailure(
                        "access_error_promoted_to_no_match",
                        canonicalId,
                        null,
                        `Provider check "${check.evidenceId}" (${check.provider}) promoted an access/retrieval error (httpStatus=${String(check.httpStatus ?? "none")}) to "no_matching_record".`,
                        check.evidenceId,
                        true,
                    );
                }
            }

            // Required provider with open access_failed must reopen
            if (
                check.evidenceRole === "access_failed"
                && REQUIRED_ONLINE_PROVIDERS.includes(check.provider)
            ) {
                addFailure(
                    "required_provider_access_failed",
                    canonicalId,
                    null,
                    `Required provider "${check.provider}" check "${check.evidenceId}" failed retrieval and remains open.`,
                    check.evidenceId,
                    true,
                );
            }

            // Wiki URL mislabeled as official DE news/patch notes
            const checkHasWikiUrl =
                isWikiHost(check.url) || isWikiHost(check.finalUrl) || isWikiHost(check.permanentUrl);
            if (checkHasWikiUrl) {
                const mislabeledProvider = check.provider === "de_official" || check.provider === "de_patch_notes";
                const mislabeledDisplayLabel = Boolean(check.displayLabel && OFFICIAL_NEWS_LABEL_REGEX.test(check.displayLabel));
                if (mislabeledProvider || mislabeledDisplayLabel) {
                    addFailure(
                        "wiki_url_mislabeled_as_official_news",
                        canonicalId,
                        null,
                        `Wiki URL (${check.url}) in check "${check.evidenceId}" is mislabeled as official DE news/patch notes.`,
                        check.evidenceId,
                    );
                }
            }
        }

        if (hasExactMatchedProvider) {
            exactIdentityMatchedCount += 1;
        }

        for (const requiredProvider of REQUIRED_ONLINE_PROVIDERS) {
            if (!providersPresent.has(requiredProvider)) {
                addFailure(
                    "missing_required_provider_check",
                    canonicalId,
                    null,
                    `Required online provider "${requiredProvider}" was left unread for "${canonicalId}".`,
                    null,
                    true,
                );
            }
        }

        // Release-status rules: affirmative release evidence vs unreleased/internal suppression
        const { releaseStatus, inclusionDecision } = receipt.passA;
        const isNonPlayableRelease = NON_PLAYABLE_RELEASE_STATUSES[releaseStatus];
        const isUnreleasedOrInternal = Boolean(isNonPlayableRelease || EXCLUDED_INCLUSION_DECISIONS[inclusionDecision]);
        if (isNonPlayableRelease && releaseStatus !== "unresolved_release" && inclusionDecision === "playable_collectible") {
            addFailure(
                "entity_classification_mismatch",
                canonicalId,
                null,
                `Non-playable release status "${releaseStatus}" for "${canonicalId}" contradicts Pass A inclusion as a playable collectible.`,
                null,
                true,
            );
        }

        const firstDistRecords = receipt.passA.firstDistribution.evidenceIds
            .map((id) => checksById.get(id))
            .filter((record): record is ProviderEvidenceRecord => Boolean(record));

        const validReleaseRecords = firstDistRecords.filter((record) =>
            isProviderRecordValidSupport(record, receipt, ["supports_release", "supports_acquisition", "historical_only"]),
        );

        const firstDistExcerptsLower = validReleaseRecords
            .map((record) => normalizeText(record.excerpt))
            .join(" \n ");

        if (!isUnreleasedOrInternal) {
            if (validReleaseRecords.length === 0 || !receipt.passA.firstDistribution.corroboratedByItemMention) {
                addFailure(
                    "missing_affirmative_release_evidence",
                    canonicalId,
                    null,
                    `Released status "${receipt.passA.releaseStatus}" for "${canonicalId}" lacks affirmative exact-entity release evidence.`,
                );
            } else {
                if (
                    receipt.passA.firstDistribution.date
                    && !containsDateInText(firstDistExcerptsLower, receipt.passA.firstDistribution.date)
                ) {
                    addFailure(
                        "uncorroborated_or_false_release_date",
                        canonicalId,
                        null,
                        `Pass A firstDistribution.date "${receipt.passA.firstDistribution.date}" is not corroborated in supporting release evidence.`,
                    );
                }
                if (
                    receipt.passA.firstDistribution.updateName
                    && !firstDistExcerptsLower.includes(normalizeText(receipt.passA.firstDistribution.updateName))
                ) {
                    addFailure(
                        "uncorroborated_or_false_release_date",
                        canonicalId,
                        null,
                        `Pass A firstDistribution.updateName "${receipt.passA.firstDistribution.updateName}" is not corroborated in supporting release evidence.`,
                    );
                }
            }
        } else {
            // Unreleased / unobtainable / internal items must not appear in shipped consumer surfaces
            const leakedSurfaces: string[] = [];
            if (playableSet.has(canonicalId)) leakedSurfaces.push("shippedPlayableIds");
            if (goalSet.has(canonicalId)) leakedSurfaces.push("shippedGoalEligibleIds");
            if (marketSet.has(canonicalId)) leakedSurfaces.push("shippedMarketLinkIds");
            if (optimizerSet.has(canonicalId)) leakedSurfaces.push("shippedOptimizerIds");
            if (leakedSurfaces.length > 0) {
                addFailure(
                    "unreleased_item_in_shipped_surface",
                    canonicalId,
                    null,
                    `Non-playable record "${canonicalId}" (${receipt.passA.releaseStatus}) leaked into shipped surface(s): ${leakedSurfaces.join(", ")}.`,
                );
            }
            if (releaseStatus === "unresolved_release") {
                addFailure(
                    "missing_affirmative_release_evidence",
                    canonicalId,
                    null,
                    `Unresolved release status for "${canonicalId}" stays open and blocks certification until affirmative distribution or non-release evidence is verified.`,
                );
            } else if (!receipt.providerChecks.some((record) =>
                // The receipt schema already validates the format of every non-null digest.
                record.contentSha256 !== null && record.excerpt.trim().length > 0
                && (record.httpStatus === undefined || (record.httpStatus >= 200 && record.httpStatus < 400))
                && isProviderRecordValidSupport(record, receipt, EXCLUSION_EVIDENCE_ROLES)
            )) {
                addFailure(
                    "missing_affirmative_release_evidence",
                    canonicalId,
                    null,
                    `Non-playable status "${releaseStatus}" for "${canonicalId}" lacks pinned exact-entity evidence for the exclusion.`,
                    null,
                    true,
                );
            }
        }

        // Retired status requires BOTH prior distribution AND retirement update/event evidence
        const retirementRecords = receipt.passA.endOrReturnDates.retirementEvidenceIds
            .map((id) => checksById.get(id))
            .filter((record): record is ProviderEvidenceRecord => Boolean(record));
        const validRetirementRecords = retirementRecords.filter(
            (record) =>
                isProviderRecordValidSupport(record, receipt, [
                    "supports_acquisition",
                    "supports_release",
                    "historical_only",
                ]) && hasRetirementEvidenceWording(record.excerpt),
        );
        const hasPositiveRetirementEvidence =
            Boolean(receipt.passA.endOrReturnDates.retiredUpdate || receipt.passA.endOrReturnDates.retiredDate)
            && validRetirementRecords.length > 0;

        const hasPositivePriorDistribution =
            Boolean(receipt.passA.firstDistribution.date || receipt.passA.firstDistribution.updateName)
            && validReleaseRecords.length > 0;

        if (receipt.passA.releaseStatus === "released_retired") {
            if (!hasPositivePriorDistribution || !hasPositiveRetirementEvidence) {
                addFailure(
                    "retired_requires_prior_distribution_and_retirement_evidence",
                    canonicalId,
                    null,
                    `Status "released_retired" for "${canonicalId}" requires positive evidence of BOTH prior distribution and retirement update/event.`,
                );
            }
        }

        // Helper to validate a claim's evidence & content against receipt's providerChecks
        const validateClaimEvidence = (claim: ScopedAcquisitionClaim): boolean => {
            let claimHadError = false;
            const failClaim = (
                code: ReauditValidationFailureCode,
                message: string,
                evidenceId: string | null = null,
                reopen = false,
            ): void => {
                claimHadError = true;
                addFailure(code, canonicalId, claim.claimId, message, evidenceId, reopen);
            };

            if (claim.canonicalId !== canonicalId) {
                failClaim(
                    "duplicated_or_mismatched_receipt",
                    `Claim "${claim.claimId}" targets "${claim.canonicalId}" instead of "${canonicalId}".`,
                );
            }

            if (normalizeText(claim.variant) !== normalizeText(receipt.variant)) {
                failClaim(
                    "claim_variant_mismatch",
                    `Claim "${claim.claimId}" variant "${claim.variant}" does not match receipt variant "${receipt.variant}".`,
                );
            }

            if (isUnreleasedOrInternal && claim.availability !== "unreleased") {
                failClaim(
                    "unreleased_item_has_active_route",
                    `Non-playable record "${canonicalId}" (${receipt.passA.releaseStatus}) cannot carry active acquisition claim "${claim.claimId}" (${claim.methodKind}).`,
                );
            }

            if (claim.rewardForm !== receipt.passA.exactEntity.rewardForm) {
                failClaim(
                    "entity_classification_mismatch",
                    `Claim "${claim.claimId}" rewardForm "${claim.rewardForm}" disagrees with Pass A exactEntity.rewardForm "${receipt.passA.exactEntity.rewardForm}".`,
                );
            }

            const citedRecords: ProviderEvidenceRecord[] = [];
            for (const evidenceId of claim.evidenceIds) {
                const record = checksById.get(evidenceId);
                if (!record) {
                    failClaim(
                        "claim_missing_evidence_record",
                        `Claim "${claim.claimId}" references missing evidenceId "${evidenceId}".`,
                        evidenceId,
                    );
                    continue;
                }
                citedRecords.push(record);
                if (record.evidenceRole === "supports_table_trigger") {
                    // The trigger row pays a regional pool, not this item. It can
                    // contribute as an exact component of a composed roll, or document
                    // competing same-name container tables on an explicitly unknown payout.
                    const allowedForClaim = claim.conditionalChance?.trigger.kind === "known"
                        || (claim.availability === "unknown" && claim.chance == null && claim.conditionalChance == null);
                    if (!allowedForClaim || !readRegionalTableRoll(record, claim.sourceId)) {
                        failClaim("unsupported_claim_evidence_role", `Claim "${claim.claimId}" cites a trigger table for a different payout.`, evidenceId, true);
                    }
                    continue;
                }

                if (NON_SUPPORTING_EVIDENCE_ROLES[record.evidenceRole]) {
                    failClaim(
                        "unsupported_claim_evidence_role",
                        `Claim "${claim.claimId}" cites evidence "${evidenceId}" with non-supporting role "${record.evidenceRole}".`,
                        evidenceId,
                    );
                }

                if (isStatsLocator(record)) {
                    failClaim(
                        "stats_section_locator_rejected",
                        `Claim "${claim.claimId}" cites a stats/rank-table section ("${record.locator}") in "${evidenceId}".`,
                        evidenceId,
                    );
                }

                if (isGenericOverviewLocator(record)) {
                    failClaim(
                        "generic_overview_locator",
                        `Claim "${claim.claimId}" cites a generic overview page ("${record.url}" / "${record.locator}") in "${evidenceId}".`,
                        evidenceId,
                    );
                }

                if (
                    !record.exactEntityMatched
                    || !isExactEntityNameCompatible(
                        receipt.displayName,
                        receipt.variant,
                        receipt.aliases,
                        record.matchedEntityName,
                        record.excerpt,
                    )
                ) {
                    failClaim(
                        "wrong_variant_or_sibling_match",
                        `Claim "${claim.claimId}" cites "${evidenceId}" matched to "${record.matchedEntityName ?? "null"}" instead of exact entity "${receipt.displayName}".`,
                        evidenceId,
                    );
                } else if (!evidenceNamesExactEntity(record, receipt)) {
                    failClaim(
                        "evidence_excerpt_missing_exact_entity",
                        `Supporting excerpt in "${evidenceId}" does not mention exact entity "${receipt.displayName}".`,
                        evidenceId,
                    );
                }
            }

            const validSupportingRecords = citedRecords.filter((record) =>
                isProviderRecordValidSupport(record, receipt, ["supports_acquisition", "supports_release"]),
            );

            if (validSupportingRecords.length === 0) {
                failClaim(
                    "claim_missing_supporting_evidence",
                    `Claim "${claim.claimId}" has zero valid exact-entity supporting evidence records.`,
                );
            } else {
                // Mirrored wiki lineage check
                if (checkMirroredWikiLineage(validSupportingRecords)) {
                    failClaim(
                        "mirrored_lineage_not_independent",
                        `Claim "${claim.claimId}" relies only on warframe_wiki and fandom_wiki sharing mirrored upstream lineage without independent primary corroboration.`,
                        null,
                        true,
                    );
                }

                const supportingExcerptsLower = validSupportingRecords
                    .map((record) => normalizeText(record.excerpt))
                    .join(" \n ");

                const dateExcerptsLower = [supportingExcerptsLower, firstDistExcerptsLower]
                    .filter((part) => part.length > 0)
                    .join(" \n ");

                // The exact Iron Wake offer is proved by the tier matching this mod's rarity,
                // or by an item-specific DE correction. Unrelated numbers never prove it.
                if (claim.sourceId === IRON_WAKE_SOURCE_ID && !ironWakePriceIsSupported(claim, validSupportingRecords)) {
                    failClaim(
                        "evidence_excerpt_omits_material_value",
                        `Claim "${claim.claimId}" lacks an exact Iron Wake Credit price from the pinned Flawed Mods#Details rarity rule or DE Hotfix 34.0.1 correction.`,
                        null,
                        true,
                    );
                }

                // 1) Costs
                const cavePathos = validSupportingRecords.map(record => quotedCaveBlueprintPathos(record, receipt))
                    .find(amount => amount !== undefined);
                if (cavePathos !== undefined && (claim.sourceId !== "data:vendor/duviri/teshins-cave" || claim.methodKind !== "vendor_purchase"
                    || claim.rewardForm !== "blueprint" || claim.repeatability !== "one-time" || claim.quantityMin !== 1 || claim.quantityMax !== 1
                    || claim.costs.length !== 1 || claim.costs[0]?.amount !== cavePathos || normalizeText(claim.costs[0].currency) !== "pathos clamp")) {
                    failClaim("evidence_excerpt_omits_material_value", `Claim "${claim.claimId}" does not match the Pathos Clamp first-unlock offer.`, null, true);
                }
                const offeringCredits = validSupportingRecords.map(record => quotedFalseProfitBlueprintCredits(record, receipt))
                    .find(amount => amount !== undefined);
                if (offeringCredits !== undefined && (claim.sourceId !== "data:market/credits" || claim.methodKind !== "vendor_purchase"
                    || claim.availability !== "retired" || claim.rewardForm !== "blueprint" || claim.quantityMin !== 1 || claim.quantityMax !== 1
                    || claim.costs.length !== 1 || claim.costs[0]?.amount !== offeringCredits || normalizeText(claim.costs[0].currency) !== "credits")) {
                    failClaim("evidence_excerpt_omits_material_value", `Claim "${claim.claimId}" does not match the retired Market blueprint offer.`, null, true);
                }
                for (const cost of claim.sourceId === IRON_WAKE_SOURCE_ID ? [] : claim.costs) {
                    if (cost.amount > 0) {
                        const hasAmount = containsWholeNumberToken(supportingExcerptsLower, cost.amount);
                        const normCurrency = normalizeText(cost.currency);
                        const stem = normCurrency.endsWith("s") && normCurrency.length > 3
                            ? normCurrency.slice(0, -1)
                            : normCurrency;
                        const hasCurrency = supportingExcerptsLower.includes(stem);
                        const exactCreditTemplate = normCurrency === "credits" && validSupportingRecords.some(record =>
                            record.provider === "warframe_wiki" && [...record.excerpt.matchAll(/\{\{\s*cc\s*\|\s*(\d[\d,]*)\s*\}\}/gi)]
                                .some(([, amount]) => Number(amount!.replaceAll(",", "")) === cost.amount));
                        if ((!hasAmount || !hasCurrency) && !exactCreditTemplate) {
                            failClaim(
                                "evidence_excerpt_omits_material_value",
                                `Claim "${claim.claimId}" cost (${cost.amount} ${cost.currency}) is not substantiated by supporting evidence excerpts.`,
                            );
                        }
                    }
                }

                const conditional = claim.conditionalChance;
                const categorical = input.independentClaimBindingsByCanonicalId?.get(canonicalId)
                    ?.find(binding => binding.claimId === claim.claimId)?.deCategoricalPayout;
                const matchedCategorical = categorical != null && claim.sourceId === categorical.sourceId
                    && claim.sourceName === categorical.sourceName && claim.payoutSlot === categorical.payoutSlot
                    && claim.quantityMin === categorical.quantity && claim.quantityMax === categorical.quantity
                    && validSupportingRecords.some(record => record.evidenceId === categorical.evidenceId
                        && record.provider === "de_official" && record.evidenceRole === "supports_acquisition"
                        && record.section === categorical.section && record.locator === categorical.locator
                        && record.contentSha256 === categorical.contentSha256 && record.revision === `sha256:${categorical.contentSha256}`
                        && record.excerpt === categorical.excerpt);
                if (categorical !== undefined && !matchedCategorical) {
                    failClaim("evidence_excerpt_omits_material_value", "Merged DE slots must cite the exact independently replayed complete categorical pool.", null, true);
                } else if (matchedCategorical && categorical.triggerChance === null
                    && (conditional || claim.chanceSemantics !== "table-slot" || !sameChance(claim.chance, categorical.slotChance))) {
                    failClaim("shipped_chance_value_mismatch", "Merged DE slots must use the sum of distinct categorical slots per payout.", null, true);
                }
                const enemyPayout = matchedCategorical && categorical.triggerChance !== null ? categorical : null;
                if (!conditional && enemyPayout) {
                    failClaim("shipped_chance_value_mismatch", "Merged enemy mod slots must keep the independent outer trigger separate.", null, true);
                }
                if (conditional) {
                    const categoricalTrigger = enemyPayout?.triggerChance ?? null;
                    const categoricalMatch = enemyPayout !== null && categoricalTrigger !== null && conditional.trigger.kind === "known"
                        && conditional.trigger.semantics === "independent-roll" && conditional.slotSemantics === "table-slot"
                        && sameChance(conditional.trigger.value, categoricalTrigger) && sameChance(conditional.slotChance, enemyPayout.slotChance);
                    if (categoricalTrigger !== null && !categoricalMatch) {
                        failClaim("shipped_chance_value_mismatch", "Merged enemy mod slots must preserve the printed conditional sum and independent outer trigger.", null, true);
                    }
                    let slotSupported = categoricalMatch;
                    let statefulMechanicSupported = false;
                    let effectiveChance: number | null = categoricalMatch ? categoricalTrigger * conditional.slotChance : null;
                    for (const record of validSupportingRecords) {
                        if (record.evidenceRole !== "supports_acquisition" || record.evidenceId === categorical?.evidenceId) continue;
                        if (claim.sourceId === "data:duviri/enigma") {
                            if (claim.methodKind !== "other" || claim.rewardForm !== "blueprint" || claim.location !== "Duviri"
                                || claim.quantityMin !== 1 || claim.quantityMax !== 1 || claim.costs.length !== 0
                                || claim.payoutSlot !== record.locator || conditional.slotSemantics !== "table-slot"
                                || conditional.condition !== "The Enigma puzzle rolls a Cinta blueprint"
                                || conditional.trigger.kind !== "known" || conditional.trigger.semantics !== "independent-roll") continue;
                            const deck = readQuotedEnigmaBlueprint(record, claim.canonicalId);
                            if (!deck || deck.sourceName !== claim.sourceName || !sameChance(deck.slot, conditional.slotChance)) continue;
                            slotSupported = true;
                            if (sameChance(deck.trigger, conditional.trigger.value)) effectiveChance = deck.trigger * deck.slot;
                        } else if (record.provider === "de_official") {
                            const header = record.excerpt.split("|", 2)[1];
                            if (header === undefined || normalizeText(header) !== normalizeText(claim.sourceName)) continue;
                            const { slot, trigger } = readQuotedDropChances(record.excerpt);
                            if (slot == null || !sameChance(slot, conditional.slotChance)) continue;
                            slotSupported = true;
                            if (conditional.trigger.kind === "known" && trigger != null
                                && conditional.trigger.semantics === "independent-roll" && conditional.slotSemantics === "table-slot"
                                && sameChance(trigger, conditional.trigger.value)) {
                                effectiveChance = trigger * slot;
                            }
                        } else if (record.provider === "warframe_wiki" && record.locator === "Region Resource#Calculated_Drop_Chances"
                            && conditional.slotSemantics === "table-slot") {
                            const cell = readRegionResourceSlot(record.excerpt);
                            const region = claim.location === "Plains of Eidolon" ? "Earth" : claim.location;
                            if (!cell || normalizeText(cell.region) !== normalizeText(region)
                                || !isValidEntityMentionedInExcerpt(receipt.displayName, receipt.aliases, cell.reward)
                                || !matchesRegionResourceQuantity(cell, claim)) continue;
                            if (conditional.trigger.kind === "unknown") {
                                slotSupported ||= sameChance(cell.chance, conditional.slotChance);
                                continue;
                            }
                            if (conditional.trigger.semantics !== "independent-roll") continue;
                            for (const triggerRecord of citedRecords) {
                                const roll = readRegionalTableRoll(triggerRecord, claim.sourceId);
                                if (!roll || !sameChance(roll.trigger, conditional.trigger.value)
                                    || !sameChance(roll.slot * cell.chance, conditional.slotChance)) continue;
                                slotSupported = true;
                                effectiveChance = roll.trigger * roll.slot * cell.chance;
                            }
                        } else if (supportsQuotedConditionalMechanic(record, claim, conditional)) {
                            slotSupported = true;
                            statefulMechanicSupported = true;
                        }
                    }
                    if (!slotSupported) {
                        failClaim("evidence_excerpt_omits_material_value", `Conditional slot ${conditional.slotChance} lacks a matching source-scoped quote.`, null, true);
                    }
                    if (conditional.trigger.kind === "known" && effectiveChance == null && !statefulMechanicSupported) {
                        failClaim("evidence_excerpt_omits_material_value", `Conditional trigger ${conditional.trigger.value} must be quoted with the exact payout slot, not an overall chance or another table.`, null, true);
                    }
                    if (claim.chance != null || claim.chanceBasis != null || claim.chanceSemantics || !sameChance(conditional.effectiveChance, effectiveChance)) {
                        failClaim("shipped_chance_value_mismatch", "Conditional chance must keep the published values separate and only carry a verified derived product.", null, true);
                    }
                }

                // 2) Milestone day
                if (claim.milestoneDay != null && !containsWholeNumberToken(supportingExcerptsLower, claim.milestoneDay)) {
                    failClaim(
                        "evidence_excerpt_omits_material_value",
                        `Claim "${claim.claimId}" milestoneDay (${claim.milestoneDay}) is not substantiated by supporting evidence excerpts.`,
                    );
                }
                for (const step of claim.steps) {
                    const dayMatches = step.matchAll(/\bday\s+(\d+)\b/gi);
                    for (const dayMatch of dayMatches) {
                        const stepDay = Number(dayMatch[1]);
                        if (Number.isFinite(stepDay) && !containsWholeNumberToken(supportingExcerptsLower, stepDay)) {
                            failClaim(
                                "evidence_excerpt_omits_material_value",
                                `Claim "${claim.claimId}" step mentions Day ${stepDay}, which is not substantiated by supporting evidence excerpts.`,
                            );
                        }
                    }
                }

                // 3) Stage / challenge room / rotation
                if (claim.stage && !supportingExcerptsLower.includes(normalizeText(claim.stage))) {
                    failClaim(
                        "evidence_excerpt_omits_material_value",
                        `Claim "${claim.claimId}" stage/room "${claim.stage}" is not substantiated by supporting evidence excerpts.`,
                    );
                }

                // 4) Source name for concrete source-bound methods
                if (
                    claim.methodKind !== "trade_only"
                    && claim.methodKind !== "retired_historical"
                    && claim.methodKind !== "other"
                ) {
                    const normSourceName = normalizeText(claim.sourceName);
                    const corroboratedByRegionalTrigger = citedRecords.some(record =>
                        readRegionalTableRoll(record, claim.sourceId) !== null
                        && normalizeText(record.excerpt.split(" | ", 2)[1]!) === normSourceName);
                    if (!supportingExcerptsLower.includes(normSourceName) && !corroboratedByRegionalTrigger) {
                        failClaim(
                            "evidence_excerpt_omits_material_value",
                            `Claim "${claim.claimId}" sourceName "${claim.sourceName}" is not substantiated by supporting evidence excerpts.`,
                        );
                    }
                }

                // 5) Effective date / update
                if (
                    claim.effectiveDates.introducedOn
                    && !containsDateInText(dateExcerptsLower, claim.effectiveDates.introducedOn)
                ) {
                    failClaim(
                        "evidence_excerpt_omits_material_value",
                        `Claim "${claim.claimId}" introducedOn date "${claim.effectiveDates.introducedOn}" is not substantiated by supporting evidence excerpts.`,
                    );
                }
                if (
                    claim.effectiveDates.introducedInUpdate
                    && !dateExcerptsLower.includes(normalizeText(claim.effectiveDates.introducedInUpdate))
                ) {
                    failClaim(
                        "evidence_excerpt_omits_material_value",
                        `Claim "${claim.claimId}" introducedInUpdate "${claim.effectiveDates.introducedInUpdate}" is not substantiated by supporting evidence excerpts.`,
                    );
                }

                // 6) Reward form consistency with excerpt
                const typedIdentity = receipt.providerChecks.find((record) => record.provider === "corroborating"
                    && record.evidenceRole === "supports_identity_only" && record.locator === `All.json#${canonicalId.slice(canonicalId.indexOf(":") + 1)}`
                    && isProviderRecordValidSupport(record, receipt, ["supports_identity_only"]));
                const formExcerpts = typedIdentity ? `${supportingExcerptsLower} \n ${normalizeText(typedIdentity.excerpt)}` : supportingExcerptsLower;
                const rewardFormError = checkRewardFormAgainstExcerpt(claim.rewardForm, formExcerpts);
                if (rewardFormError) {
                    failClaim("evidence_excerpt_contradicts_reward_form", `Claim "${claim.claimId}": ${rewardFormError}`);
                }

                // 7) Tradable contradiction check
                if (claim.tradable && TRADABLE_NEGATIVE_REGEX.test(supportingExcerptsLower)) {
                    failClaim(
                        "claim_tradable_contradicts_evidence",
                        `Claim "${claim.claimId}" marks item tradable, contradicting supporting evidence.`,
                    );
                }
                if (
                    !claim.tradable
                    && TRADABLE_POSITIVE_REGEX.test(supportingExcerptsLower)
                    && !TRADABLE_NEGATIVE_REGEX.test(supportingExcerptsLower)
                ) {
                    failClaim(
                        "claim_tradable_contradicts_evidence",
                        `Claim "${claim.claimId}" marks item untradable, contradicting supporting evidence.`,
                    );
                }

                // 8) trade_only strict requirement
                if (claim.methodKind === "trade_only") {
                    const tradablePositivelyProven =
                        claim.tradable
                        && !TRADABLE_NEGATIVE_REGEX.test(supportingExcerptsLower)
                        && TRADABLE_POSITIVE_REGEX.test(supportingExcerptsLower);
                    if (!tradablePositivelyProven || !hasPositiveRetirementEvidence) {
                        failClaim(
                            "trade_only_requires_positive_tradable_and_retired_evidence",
                            `Claim "${claim.claimId}" cannot be "trade_only" without BOTH positive tradability evidence AND positive retirement evidence for all other acquisition routes.`,
                        );
                    }
                }
            }

            // Even if validSupportingRecords is empty, still enforce trade_only / retired rules so specific error codes fire!
            if (validSupportingRecords.length === 0 && claim.methodKind === "trade_only") {
                failClaim(
                    "trade_only_requires_positive_tradable_and_retired_evidence",
                    `Claim "${claim.claimId}" cannot be "trade_only" without positive tradability and retirement evidence.`,
                );
            }

            if (claim.availability === "retired" || claim.methodKind === "retired_historical") {
                if (!hasPositivePriorDistribution || !hasPositiveRetirementEvidence) {
                    failClaim(
                        "retired_requires_prior_distribution_and_retirement_evidence",
                        `Claim "${claim.claimId}" marks item retired without positive evidence of BOTH prior distribution and retirement update/event.`,
                    );
                }
            }

            // Official DE drop table negative lookup contradicts enemy/mission/boss drop claim unless corroborated by DE patch notes / primary
            if (
                claim.methodKind === "enemy_drop"
                || claim.methodKind === "mission_drop"
                || claim.methodKind === "boss_drop"
            ) {
                const deOfficialChecks = receipt.providerChecks.filter((c) => c.provider === "de_official");
                const deOfficialSaysNoMatch =
                    deOfficialChecks.length > 0
                    && deOfficialChecks.every((c) => c.evidenceRole === "no_matching_record");
                const hasDeCorroboration = validSupportingRecords.some(
                    (c) => c.provider === "de_official" || c.provider === "de_patch_notes",
                );
                if (deOfficialSaysNoMatch && !hasDeCorroboration) {
                    failClaim(
                        "claim_contradicts_official_drop_table",
                        `Claim "${claim.claimId}" (${claim.methodKind}) is unsubstantiated while official DE drop tables returned no_matching_record.`,
                    );
                }
            }

            return !claimHadError;
        };

        let allClaimsSubstantiated = true;
        for (const claim of receipt.claims) {
            const ok = validateClaimEvidence(claim);
            if (!ok) {
                allClaimsSubstantiated = false;
            }
        }
        if (allClaimsSubstantiated && (receipt.claims.length > 0 || isUnreleasedOrInternal)) {
            claimSubstantiatedCount += 1;
        }

        // Check browserEvidenceRef & visualInspectionRef counters and staleness
        if (receipt.beforeAfterDiff.changedFields.length > 0) {
            fixedCount += 1;
        }
        if (receipt.browserEvidenceRef) {
            if (
                receipt.browserEvidenceRef.revision !== input.artifactManifest.expectedBrowserReceiptRevision
                || receipt.browserEvidenceRef.dataFingerprintSha256.toLowerCase()
                    !== input.artifactManifest.expectedDataFingerprintSha256.toLowerCase()
            ) {
                addFailure(
                    "stale_browser_evidence_revision",
                    canonicalId,
                    null,
                    `Browser evidence for "${canonicalId}" has stale revision "${receipt.browserEvidenceRef.revision}" or fingerprint "${receipt.browserEvidenceRef.dataFingerprintSha256}".`,
                );
            } else if (receipt.browserEvidenceRef.passed) {
                renderedCount += 1;
            }
        }
        if (receipt.visualInspectionRef?.verdict === "passed") {
            visuallyInspectedCount += 1;
        }
        if (!isUnreleasedOrInternal) {
            releasedCount += 1;
        }

        // 2. Reconcile shipped snapshot against receipt & independent expectations.
        const expectedClaimIds = new Set<string>();
        const expectedOpportunityIds = new Set(receipt.passA.expectedClaimIds);
        const seenIndependentIds = new Set<string>();
        const bindings = input.independentClaimBindingsByCanonicalId?.get(canonicalId);
        for (const { claimId, opportunityIds } of bindings ?? []) {
            const uniqueIds = new Set(opportunityIds);
            if (!claimId || expectedClaimIds.has(claimId) || opportunityIds.length === 0 || uniqueIds.size !== opportunityIds.length
                || opportunityIds.some((id) => !expectedOpportunityIds.has(id) || seenIndependentIds.has(id))) {
                addFailure("pass_a_opportunity_unmapped", canonicalId, claimId,
                    `Pass A claim "${claimId}" has an invalid or repeated opportunity binding.`, null, true);
                continue;
            }
            expectedClaimIds.add(claimId);
            for (const id of opportunityIds) seenIndependentIds.add(id);
        }
        const seenExpectedIds = new Set<string>();
        for (const independentId of receipt.passA.expectedClaimIds) {
            if (seenExpectedIds.has(independentId) || (input.independentClaimBindingsByCanonicalId && !seenIndependentIds.has(independentId))) {
                addFailure("pass_a_opportunity_unmapped", canonicalId, independentId,
                    `Pass A expected ID "${independentId}" lacks a unique exact payout binding.`, null, true);
            }
            seenExpectedIds.add(independentId);
            if (!input.independentClaimBindingsByCanonicalId) expectedClaimIds.add(independentId);
        }
        const receiptClaimIds = new Set(receipt.claims.map((claim) => claim.claimId));
        for (const claimId of expectedClaimIds) {
            if (!receiptClaimIds.has(claimId)) {
                addFailure("shipped_missing_expected_claim", canonicalId, claimId, `Pass A expected claim "${claimId}" is missing from the receipt.`, null, true);
            }
        }
        for (const claimId of receiptClaimIds) {
            if (!expectedClaimIds.has(claimId)) {
                addFailure("shipped_extra_invented_claim", canonicalId, claimId, `Receipt claim "${claimId}" has no exact independent Pass A expectation.`, null, true);
            }
        }
        const shipped = input.shippedByCanonicalId[canonicalId];
        if (!shipped) {
            for (const claimId of expectedClaimIds) {
                addFailure("shipped_missing_expected_claim", canonicalId, claimId, `Expected claim "${claimId}" has no shipped entity.`, null, true);
            }
        } else {
            if (isUnreleasedOrInternal && shipped.claims.length > 0) {
                for (const shippedClaim of shipped.claims) {
                    addFailure(
                        "unreleased_item_has_active_route",
                        canonicalId,
                        shippedClaim.claimId,
                        `Non-playable record "${canonicalId}" ships active claim "${shippedClaim.claimId}".`,
                    );
                }
            }

            // Entity classification consistency
            if (
                shipped.rewardForm !== receipt.passA.exactEntity.rewardForm
                || normalizeText(shipped.entityKind) !== normalizeText(receipt.passA.exactEntity.entityKind)
                || normalizeText(shipped.category) !== normalizeText(receipt.category)
            ) {
                addFailure(
                    "entity_classification_mismatch",
                    canonicalId,
                    null,
                    `Shipped classification (${shipped.entityKind}/${shipped.category}/${shipped.rewardForm}) contradicts verified Pass A entity (${receipt.passA.exactEntity.entityKind}/${receipt.category}/${receipt.passA.exactEntity.rewardForm}).`,
                );
            }

            // Trade badge consistency
            const verifiedTradable = resolveVerifiedTradable(receipt);
            if (shipped.tradableBadge !== verifiedTradable) {
                addFailure(
                    "trade_badge_contradicts_verified_eligibility",
                    canonicalId,
                    null,
                    `Shipped trade badge (${String(shipped.tradableBadge)}) contradicts verified tradable eligibility (${String(verifiedTradable)}).`,
                );
            }

            // Shipped release-date consistency
            if (shipped.releaseDate && (shipped.releaseDate.date || shipped.releaseDate.updateName)) {
                const dateRecords = shipped.releaseDate.evidenceIds
                    .map((id) => checksById.get(id))
                    .filter((record): record is ProviderEvidenceRecord => Boolean(record));
                const validDateRecords = dateRecords.filter((record) =>
                    isProviderRecordValidSupport(record, receipt, [
                        "supports_release",
                        "supports_acquisition",
                        "historical_only",
                    ]),
                );
                const dateMismatch = shipped.releaseDate.date !== receipt.passA.firstDistribution.date;
                const updateMismatch =
                    Boolean(shipped.releaseDate.updateName)
                    && Boolean(receipt.passA.firstDistribution.updateName)
                    && normalizeText(shipped.releaseDate.updateName ?? "")
                        !== normalizeText(receipt.passA.firstDistribution.updateName ?? "");
                if (
                    !shipped.releaseDate.corroboratedByItemMention
                    || validDateRecords.length === 0
                    || dateMismatch
                    || updateMismatch
                ) {
                    addFailure(
                        "uncorroborated_or_false_release_date",
                        canonicalId,
                        null,
                        `Shipped release date (${shipped.releaseDate.date ?? "null"} / ${shipped.releaseDate.updateName ?? "null"}) is uncorroborated or contradicts verified firstDistribution (${receipt.passA.firstDistribution.date ?? "null"}).`,
                    );
                }
            }

            // Shipped evidenceLinks label hygiene (wiki URL mislabeled as official news)
            for (const link of shipped.evidenceLinks ?? []) {
                if (isWikiHost(link.url) && OFFICIAL_NEWS_LABEL_REGEX.test(link.label)) {
                    addFailure(
                        "wiki_url_mislabeled_as_official_news",
                        canonicalId,
                        null,
                        `Shipped evidence link "${link.label}" points to wiki URL "${link.url}".`,
                        link.evidenceId ?? null,
                    );
                }
            }

            // Validate each shipped claim's evidence/rules (catches shipped-only mutations like trade-only Drift Mods or swapped Drift room names)
            for (const shippedClaim of shipped.claims) {
                validateClaimEvidence(shippedClaim);
            }

            // Bidirectional claim reconciliation: expectedClaims vs shipped.claims
            const expectedClaims =
                input.independentExpectedClaimsByCanonicalId?.[canonicalId] ?? receipt.claims;

            const expectedById = new Map<string, ScopedAcquisitionClaim>();
            for (const claim of expectedClaims) {
                if (!expectedClaimIds.has(claim.claimId) && input.independentExpectedClaimsByCanonicalId?.[canonicalId]) {
                    addFailure("pass_a_opportunity_unmapped", canonicalId, claim.claimId,
                        `Independently expected claim "${claim.claimId}" is missing from the Pass A mapping.`, null, true);
                }
                expectedById.set(claim.claimId, claim);
            }

            const shippedById = new Map<string, ScopedAcquisitionClaim>();
            const seenShippedSemanticKeys = new Map<string, string>();
            const expectedSemanticCounts = new Map<string, number>();

            const semanticPayoutKey = (claim: ScopedAcquisitionClaim): string =>
                [
                    claim.sourceId,
                    claim.methodKind,
                    claim.rewardForm,
                    normalizeText(claim.location),
                    normalizeText(claim.stage ?? ""),
                    normalizeText(claim.payoutSlot ?? ""),
                ].join("|");

            for (const claim of expectedById.values()) {
                const key = semanticPayoutKey(claim);
                expectedSemanticCounts.set(key, (expectedSemanticCounts.get(key) ?? 0) + 1);
            }

            for (const shippedClaim of shipped.claims) {
                if (shippedById.has(shippedClaim.claimId)) {
                    addFailure(
                        "shipped_duplicate_payout",
                        canonicalId,
                        shippedClaim.claimId,
                        `Duplicate shipped claimId "${shippedClaim.claimId}" for "${canonicalId}".`,
                    );
                } else {
                    shippedById.set(shippedClaim.claimId, shippedClaim);
                }

                const semKey = semanticPayoutKey(shippedClaim);
                const firstSeenId = seenShippedSemanticKeys.get(semKey);
                if (firstSeenId && (expectedSemanticCounts.get(semKey) ?? 0) <= 1) {
                    addFailure(
                        "shipped_duplicate_payout",
                        canonicalId,
                        shippedClaim.claimId,
                        `Shipped claim "${shippedClaim.claimId}" duplicates payout of "${firstSeenId}" (${semKey}).`,
                    );
                } else {
                    seenShippedSemanticKeys.set(semKey, shippedClaim.claimId);
                }

                // The same extra ID can occur in both views; report it once.
                if (!expectedClaimIds.has(shippedClaim.claimId) && !receiptClaimIds.has(shippedClaim.claimId)) {
                    addFailure(
                        "shipped_extra_invented_claim",
                        canonicalId,
                        shippedClaim.claimId,
                        `Shipped claim "${shippedClaim.claimId}" (${shippedClaim.methodKind} / ${shippedClaim.sourceName}) is not in independently expected claims.`,
                    );
                }
            }

            // Detect collapsed reward slots: expected has >=2 claims sharing (sourceId, methodKind) with distinct payoutSlots,
            // while shipped has fewer claims for that (sourceId, methodKind).
            const expectedSlotGroups = new Map<string, ScopedAcquisitionClaim[]>();
            for (const expectedClaim of expectedById.values()) {
                if (expectedClaim.payoutSlot) {
                    const groupKey = `${expectedClaim.sourceId}|${expectedClaim.methodKind}`;
                    const list = expectedSlotGroups.get(groupKey) ?? [];
                    list.push(expectedClaim);
                    expectedSlotGroups.set(groupKey, list);
                }
            }
            for (const [groupKey, expectedGroup] of expectedSlotGroups.entries()) {
                if (expectedGroup.length < 2) {
                    continue;
                }
                const distinctSlots = new Set(expectedGroup.map((c) => c.payoutSlot));
                if (distinctSlots.size < 2) {
                    continue;
                }
                const shippedGroup = shipped.claims.filter(
                    (c) => `${c.sourceId}|${c.methodKind}` === groupKey,
                );
                if (shippedGroup.length < expectedGroup.length) {
                    const missingSlotClaim = expectedGroup.find((c) => !shippedById.has(c.claimId)) ?? expectedGroup[0];
                    addFailure(
                        "shipped_collapsed_reward_slots",
                        canonicalId,
                        missingSlotClaim.claimId,
                        `Shipped claims collapsed ${expectedGroup.length} distinct reward slots into ${shippedGroup.length} for "${groupKey}".`,
                    );
                }
            }

            // Compare each expected claim against shipped.
            for (const claimId of expectedClaimIds) {
                const shippedClaim = shippedById.get(claimId);
                if (!shippedClaim) {
                    addFailure("shipped_missing_expected_claim", canonicalId, claimId, `Expected claim "${claimId}" is missing from shipped claims.`, null, true);
                    continue;
                }
                const expectedClaim = expectedById.get(claimId);
                if (!expectedClaim) {
                    addFailure("pass_a_opportunity_unmapped", canonicalId, claimId, `Expected claim "${claimId}" lacks material fields for comparison.`, null, true);
                    continue;
                }

                if (
                    shippedClaim.quantityMin !== expectedClaim.quantityMin
                    || shippedClaim.quantityMax !== expectedClaim.quantityMax
                ) {
                    addFailure(
                        "shipped_quantity_mismatch",
                        canonicalId,
                        expectedClaim.claimId,
                        `Shipped quantity (${String(shippedClaim.quantityMin)}-${String(shippedClaim.quantityMax)}) mismatches expected (${String(expectedClaim.quantityMin)}-${String(expectedClaim.quantityMax)}).`,
                    );
                }

                if (shippedClaim.chanceBasis !== expectedClaim.chanceBasis || shippedClaim.chanceSemantics !== expectedClaim.chanceSemantics) {
                    addFailure(
                        "shipped_chance_basis_mismatch",
                        canonicalId,
                        expectedClaim.claimId,
                        `Shipped chanceBasis "${String(shippedClaim.chanceBasis)}" mismatches expected "${String(expectedClaim.chanceBasis)}".`,
                    );
                }

                if (
                    (shippedClaim.chance !== expectedClaim.chance && !(shippedClaim.chance == null && expectedClaim.chance == null))
                    || !sameConditionalChance(shippedClaim.conditionalChance, expectedClaim.conditionalChance)
                ) {
                    addFailure(
                        "shipped_chance_value_mismatch",
                        canonicalId,
                        expectedClaim.claimId,
                        `Shipped chance or conditional factors mismatch expected values for "${expectedClaim.claimId}".`,
                    );
                }

                if (
                    expectedClaim.availability === "rotating_inactive"
                    && (shippedClaim.availability === "retired" || shipped.releaseStatus === "released_retired")
                ) {
                    addFailure(
                        "rotating_inactive_misreported_as_retired",
                        canonicalId,
                        expectedClaim.claimId,
                        `Rotating inactive offer "${expectedClaim.claimId}" was misreported as permanently retired.`,
                    );
                }

                const fieldMismatches: string[] = [];
                if (shippedClaim.methodKind !== expectedClaim.methodKind) fieldMismatches.push("methodKind");
                if (shippedClaim.sourceId !== expectedClaim.sourceId) fieldMismatches.push("sourceId");
                if (normalizeText(shippedClaim.sourceName) !== normalizeText(expectedClaim.sourceName)) {
                    fieldMismatches.push("sourceName");
                }
                if (normalizeText(shippedClaim.location) !== normalizeText(expectedClaim.location)) {
                    fieldMismatches.push("location");
                }
                if (normalizeText(shippedClaim.stage ?? "") !== normalizeText(expectedClaim.stage ?? "")) {
                    fieldMismatches.push("stage");
                }
                if (shippedClaim.rewardForm !== expectedClaim.rewardForm) fieldMismatches.push("rewardForm");
                if (shippedClaim.milestoneDay !== expectedClaim.milestoneDay) fieldMismatches.push("milestoneDay");
                if (shippedClaim.tradable !== expectedClaim.tradable) fieldMismatches.push("tradable");
                const shippedCostSig = shippedClaim.costs
                    .map((cost) => `${normalizeText(cost.currency)}:${cost.amount}:${normalizeText(cost.unit ?? "")}`)
                    .sort()
                    .join("|");
                const expectedCostSig = expectedClaim.costs
                    .map((cost) => `${normalizeText(cost.currency)}:${cost.amount}:${normalizeText(cost.unit ?? "")}`)
                    .sort()
                    .join("|");
                if (shippedCostSig !== expectedCostSig) fieldMismatches.push("costs");
                if (
                    shippedClaim.availability !== expectedClaim.availability
                    && !(expectedClaim.availability === "rotating_inactive" && shippedClaim.availability === "retired")
                ) {
                    fieldMismatches.push("availability");
                }
                if (fieldMismatches.length > 0) {
                    addFailure(
                        "shipped_claim_field_mismatch",
                        canonicalId,
                        expectedClaim.claimId,
                        `Shipped claim "${expectedClaim.claimId}" mismatches expected fields: ${fieldMismatches.join(", ")}.`,
                    );
                }
            }
        }
    }

    // 3. Protect verified released /Expert/ mods (e.g. Primed Fury, Primed Vigor, Primed Sure Footed) against blanket /Expert/ removal
    const protectedExperts = new Set<string>(input.protectedReleasedExpertIds ?? []);
    for (const defaultExpertId of DEFAULT_PROTECTED_RELEASED_EXPERT_IDS) {
        if (expectedIdSet.has(defaultExpertId)) {
            protectedExperts.add(defaultExpertId);
        }
    }
    for (const [canonicalId, receipt] of parsedReceipts.entries()) {
        if (
            canonicalId.includes("/Expert/")
            && receipt.passA.inclusionDecision === "playable_collectible"
            && receipt.passA.releaseStatus.startsWith("released_")
        ) {
            protectedExperts.add(canonicalId);
        }
    }
    for (const expertId of protectedExperts) {
        if (!playableSet.has(expertId) || !input.shippedByCanonicalId[expertId]) {
            addFailure(
                "verified_released_expert_missing_from_shipped",
                expertId,
                null,
                `Verified released /Expert/ record "${expertId}" disappeared from shipped playable collection.`,
            );
        }
    }

    // 4. Alias resolution integrity
    for (const aliasEntry of input.aliasResolutions ?? []) {
        if (aliasEntry.resolvedCanonicalId !== aliasEntry.expectedCanonicalId) {
            addFailure(
                "alias_resolved_to_wrong_parent",
                aliasEntry.expectedCanonicalId,
                null,
                `Alias "${aliasEntry.aliasId}" resolved to wrong parent "${aliasEntry.resolvedCanonicalId}" instead of "${aliasEntry.expectedCanonicalId}".`,
            );
        }
    }

    // 5. Browser / DOM & integration gates (Scenario 9)
    for (const dom of input.domAssertions ?? []) {
        if (
            dom.revision !== input.artifactManifest.expectedBrowserReceiptRevision
            || dom.dataFingerprintSha256.toLowerCase()
                !== input.artifactManifest.expectedDataFingerprintSha256.toLowerCase()
        ) {
            addFailure(
                "stale_browser_evidence_revision",
                dom.canonicalId,
                null,
                `DOM assertion for "${dom.canonicalId}" used stale revision "${dom.revision}" or fingerprint "${dom.dataFingerprintSha256}".`,
            );
        }

        const renderedSet = new Set(dom.renderedVisibleClaimIds);
        const missingVisibleClaims = dom.expectedVisibleClaimIds.filter((claimId) => !renderedSet.has(claimId));
        if (!dom.allExpandControlsWorking || missingVisibleClaims.length > 0) {
            if (missingVisibleClaims.length > 0) {
                for (const missingClaimId of missingVisibleClaims) {
                    addFailure(
                        "dom_hidden_alternative_or_broken_control",
                        dom.canonicalId,
                        missingClaimId,
                        `DOM hidden alternative "${missingClaimId}" on "${dom.route}" (${dom.brokenControlReason ?? "not rendered visible"}).`,
                    );
                }
            } else {
                addFailure(
                    "dom_hidden_alternative_or_broken_control",
                    dom.canonicalId,
                    null,
                    `Broken expand/disclosure control on "${dom.route}": ${dom.brokenControlReason ?? "control failed interaction"}.`,
                );
            }
        }

        if (dom.virtualizedRowsHaveStaleLabels) {
            addFailure(
                "dom_stale_virtualized_row_label",
                dom.canonicalId,
                null,
                `Virtualized row retained stale label for "${dom.canonicalId}": ${dom.staleRowLabelDetail ?? "label did not match row item"}.`,
            );
        }

        for (const ineligibleId of dom.bulkGoalAcceptedIneligibleIds) {
            addFailure(
                "dom_ineligible_id_in_bulk_goals",
                ineligibleId,
                null,
                `Bulk goal flow accepted ineligible/suppressed ID "${ineligibleId}" while inspecting "${dom.route}".`,
            );
        }

        for (const suppressedId of dom.optimizerRecommendedSuppressedIds) {
            addFailure(
                "dom_optimizer_recommended_suppressed_item",
                suppressedId,
                null,
                `Optimizer recommended suppressed/unreleased ID "${suppressedId}" while inspecting "${dom.route}".`,
            );
        }
    }

    // 6. Artifact hash & aggregate multiset reconciliation (Scenario 10)
    if (
        input.artifactManifest.actualArtifactSha256.toLowerCase()
        !== input.artifactManifest.expectedArtifactSha256.toLowerCase()
    ) {
        addFailure(
            "artifact_sha256_mismatch",
            null,
            null,
            `Release artifact SHA-256 mismatch: expected ${input.artifactManifest.expectedArtifactSha256}, got ${input.artifactManifest.actualArtifactSha256}.`,
        );
    }

    const aggregateCounts = new Map<string, number>();
    for (const aggId of input.artifactManifest.aggregateCanonicalIds) {
        aggregateCounts.set(aggId, (aggregateCounts.get(aggId) ?? 0) + 1);
    }
    for (const [aggId, count] of aggregateCounts.entries()) {
        if (count > 1) {
            addFailure(
                "aggregate_duplicate_canonical_id",
                aggId,
                null,
                `Aggregate list contains duplicate canonical ID "${aggId}" (${count} occurrences).`,
            );
        }
        if (!expectedIdSet.has(aggId)) {
            addFailure(
                "aggregate_unexpected_canonical_id",
                aggId,
                null,
                `Aggregate list contains unexpected canonical ID "${aggId}" outside expected scope.`,
            );
        }
    }
    for (const expectedId of input.expectedCanonicalIds) {
        if (!aggregateCounts.has(expectedId)) {
            addFailure(
                "aggregate_omitted_canonical_id",
                expectedId,
                null,
                `Expected canonical ID "${expectedId}" was omitted from aggregate list.`,
            );
        }
    }
    if (
        input.artifactManifest.reportedAggregateCount !== aggregateCounts.size
        || input.artifactManifest.reportedAggregateCount !== expectedIdSet.size
    ) {
        addFailure(
            "aggregate_count_mismatch",
            null,
            null,
            `Reported aggregate count (${input.artifactManifest.reportedAggregateCount}) does not match distinct aggregate IDs (${aggregateCounts.size}) and expected scope (${expectedIdSet.size}).`,
        );
    }

    const computedStageCounters: ReauditStageCounters = {
        collected: collectedCount,
        parsed: parsedCount,
        exactIdentityMatched: exactIdentityMatchedCount,
        claimSubstantiated: claimSubstantiatedCount,
        independentlyChecked: independentlyCheckedCount,
        disputed: disputedCount,
        fixed: fixedCount,
        rendered: renderedCount,
        visuallyInspected: visuallyInspectedCount,
        released: releasedCount,
    };

    if (input.artifactManifest.stageCounters) {
        const parsedCounters = ReauditStageCountersSchema.safeParse(input.artifactManifest.stageCounters);
        if (!parsedCounters.success) {
            addFailure(
                "stage_counter_invariant_violation",
                null,
                null,
                `Provided stageCounters failed schema validation.`,
            );
        } else {
            const declared = parsedCounters.data;
            if (declared.visuallyInspected > declared.rendered) {
                addFailure(
                    "stage_counter_invariant_violation",
                    null,
                    null,
                    `Declared visuallyInspected (${declared.visuallyInspected}) cannot exceed rendered (${declared.rendered}).`,
                );
            }
            if (declared.independentlyChecked > computedStageCounters.independentlyChecked) {
                addFailure(
                    "stage_counter_invariant_violation",
                    null,
                    null,
                    `Declared independentlyChecked (${declared.independentlyChecked}) exceeds actual confirmed Pass B receipts (${computedStageCounters.independentlyChecked}).`,
                );
            }
            if (declared.visuallyInspected > computedStageCounters.visuallyInspected) {
                addFailure(
                    "stage_counter_invariant_violation",
                    null,
                    null,
                    `Declared visuallyInspected (${declared.visuallyInspected}) exceeds actual visually inspected receipts (${computedStageCounters.visuallyInspected}).`,
                );
            }
        }
    }

    return {
        passed: failures.length === 0,
        failures,
        reopenedCanonicalIds: [...reopenedSet].sort(),
        stageCounters: computedStageCounters,
    };
}
