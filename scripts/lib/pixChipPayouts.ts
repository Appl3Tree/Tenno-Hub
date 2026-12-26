import {
    PIX_CHIP_ACCESS, PIX_CHIP_CONVERSION_RATE, PIX_CHIP_CONVERSION_SLOT, PIX_CHIP_ID, PIX_CHIP_PATH, PIX_CHIP_STICKER_SLOT, PIX_CHIP_STICKERS, PIX_CHIP_TIER_SLOTS,
    PIX_CHIP_TIERS, PIX_CHIP_WIKI_REVISION, type PixChipSlot,
} from "../../src/domain/items/pixChipPayoutScope";
import type { OnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

export const PIX_CHIP_PAYOUT_SECTION = "PixChipPayouts";

const TEMPORAL = "Temporal Archimedea";
const TEMPORAL_REVISION = 2833545;
const PIX_CHIP = "Pix Chip";
const PATCH_385 = "Update 38.5: Techrot Encore";
const PATCH_385_URL = "https://forums.warframe.com/topic/1442589-update-385-techrot-encore/";
const HOTFIX_3852 = "Techrot Encore: Hotfix 38.5.2";
const HOTFIX_3852_URL = "https://forums.warframe.com/topic/1443893-techrot-encore-hotfix-3852/";
const GATE = "Access to this mission requires completion of [[The Hex (Quest)|The Hex]] quest and being '''Rank 5 - Pizza Party''' with {{Faction|The Hex}}. It can be accessed by speaking to [[Kaya]] in the [[Höllvania Central Mall]].";
const PULSES = "Unlocking Temporal Archimedea for the week consumes 2 Search Pulses. 5 Search Pulses are granted each week, shared with [[Netracells]] and [[Deep Archimedea]], [[reset]]ting at Monday 0:00 UTC. Players can still partake in Temporal Archimedea missions once they have exhausted all rewards.";
const ELITE = "Elite Archimedea is permanently unlocked by completing a Temporal Archimedea with 25 Research Points, requiring all points from Loadout and Personal Modifiers.";
const WEEKLY = "Research Points do '''not''' stack across attempts; rewards are earned based on the singular attempt at hand, '''not''' the sum of attempts over the week. In order to maximize gains, players must satisfy '''all''' Individual Parameters conditions before starting the mission. Each reward can only be earned '''once''' per week.";
const DE_ELITE = "First, complete Temporal Archimedea with 25 (or more) Research Points to unlock Elite Temporal Archimedea permanently. After that, you can toggle “Elite Temporal Archimedea” at the top centre of your screen.";
const DE_WEEKLY = /^Just like Deep Archimedea, each Reward Pool only gives one reward upon completion each week, so the only way to increase your rewards is by increasing the Research Points\.[^\r\n]*$/m;
const DE_TIERS = "At 28 and 37 Research Points, players can earn Pix Chip packs, granting 6 and 9 Pix Chips, respectively which players can turn into Peely Paks or other rewards in Kaya’s Wares.";
const DE_STICKERS = "Fixed “It Sees You”, “Old Pizza”, and “Optimism” Peely Pix giving additional Pix Chips on re-runs of Temporal Archimedea. Now they will give 1 Pix Chip per Round per week.";
const DE_DUPLICATE = "Each Peely Pak will not contain duplicate stickers and receiving extra Peely Pix on already-Chromatic stickers will instead net you an extra Pix Chip.";
const WIKI_STICKERS = "*Certain [[Peely Pix]] will reward an additional Pix Chip for completing a stage with the Pix equipped in exchange for an additional debuff, up to 3 extra {{Resource|Pix Chip}}s. Only 1 additional Pix Chip will be rewarded per stage; repeating a stage using a different Peely Pix will not give another Pix Chip. The following [[Peely Pix]] reward Pix Chips:";

type Corpus = Pick<OnlineAcquisitionCorpus, "getPageObservation"> & Partial<Pick<OnlineAcquisitionCorpus, "getLuaModule">>;
type PatchEntry = { name?: string; url?: string; additions?: string; changes?: string; fixes?: string; text?: string };
type PatchSnapshot = { sha256: string; entries: readonly PatchEntry[] };
export type PixChipWikiQuote = { url: string; revision: number; sha256: string; retrievedAtUtc: string; locator: string; excerpt: string };
type PatchRef = { url: string; revision: string; sha256: string; locator: string; excerpt: string };
type PixChipPayout = {
    slot: PixChipSlot;
    primarySources: readonly [PixChipWikiQuote, ...PixChipWikiQuote[]];
    patchSource: PatchRef;
};

function pinnedSection(corpus: Corpus, title: string, revision: number, headingPath: string) {
    const page = corpus.getPageObservation("warframe_wiki", title);
    const url = `https://wiki.warframe.com/w/${title.replaceAll(" ", "_")}?oldid=${revision}`;
    if (page?.resolvedTitle !== title || page.revid !== revision || page.permanentUrl !== url
        || page.missing || page.isExternalOrInterwikiRedirect || !page.sha256) return;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === headingPath);
    if (!section) return;
    const pin = { url, revision, sha256: page.sha256, retrievedAtUtc: page.retrievedAtUtc, locator: section.locator };
    return { text: section.wikitext, lines: section.wikitext.split(/\r?\n/), quote: (excerpt: string) => ({ ...pin, excerpt }) };
}

function patchText(snapshot: PatchSnapshot, name: string, url: string): string | undefined {
    const matches = snapshot.entries.filter(entry => entry.name === name && entry.url === url);
    const note = matches.length === 1 ? matches[0] : undefined;
    return note && (note.text ?? [note.additions, note.changes, note.fixes].filter(Boolean).join("\n"));
}

function patchRef(snapshot: PatchSnapshot, url: string, slug: string, locator: string, excerpt: string): PatchRef {
    return { url, revision: `patch-notes/pc/${slug}`, sha256: snapshot.sha256, locator, excerpt };
}

/** Reopen both Wiki revisions and the retained DE notes. The Gold table is not a Pix Chip source. */
export function readPixChipPayouts(corpus: Corpus | null, patches: PatchSnapshot | null | undefined): PixChipPayout[] {
    if (!corpus || !patches?.sha256) return [];
    const patch = patchText(patches, PATCH_385, PATCH_385_URL);
    if (!patch) return [];
    const de = patch.split(/\r?\n/);
    const acquisition = pinnedSection(corpus, PIX_CHIP, PIX_CHIP_WIKI_REVISION, "Acquisition");
    const access = pinnedSection(corpus, TEMPORAL, TEMPORAL_REVISION, "Lead");
    if (!acquisition || !access?.lines.includes(GATE)) return [];

    const moduleTitle = "Module:Resources/data";
    const identity = corpus.getLuaModule?.("warframe_wiki", moduleTitle);
    const row = /^\t\["Pix Chip"\] = \{\r?\n([\s\S]*?)^\t\},?$/m.exec(identity?.content ?? "")?.[0];
    const internalName = `InternalName = "${PIX_CHIP_PATH}",`;
    if (identity?.resolvedTitle !== moduleTitle || identity.revid !== 2836811 || !identity.permanentUrl || !identity.sha256
        || !row?.includes(internalName) || !row.includes('Name = "Pix Chip",')) return [];
    const crosswalk = { url: identity.permanentUrl, revision: identity.revid, sha256: identity.sha256, retrievedAtUtc: identity.retrievedAtUtc,
        locator: `${moduleTitle}#Resources[Pix Chip].InternalName`, excerpt: internalName };
    const payouts: PixChipPayout[] = [];
    const rewards = pinnedSection(corpus, TEMPORAL, TEMPORAL_REVISION, "Rewards");
    const elite = pinnedSection(corpus, TEMPORAL, TEMPORAL_REVISION, "Mechanics > Elite Archimedea");
    const deWeekly = DE_WEEKLY.exec(patch)?.[0];
    const awardIntro = "*Awarded from [[Temporal Archimedea]] with certain research points.";
    const missionAccess = access.quote(`${GATE}\n${PULSES}`);
    const hasPulses = access.lines.includes(PULSES);
    if (hasPulses && rewards?.lines.includes(WEEKLY) && elite?.lines.includes(ELITE) && acquisition.lines.includes(awardIntro)
        && de.includes(DE_TIERS) && de.includes(DE_ELITE) && deWeekly) {
        for (const [index, [points, quantity]] of PIX_CHIP_TIERS.entries()) {
            const row = `${points} Points (Elite): {{Resource|Pix Chip}} x ${quantity}`;
            const requirement = de.find(line => line.startsWith(`${points} Research Points: Complete Elite Temporal Archimedea with `));
            if (!rewards.lines.includes(`*${row}`) || !acquisition.lines.includes(`**${row}`) || !requirement) continue;
            payouts.push({ slot: PIX_CHIP_TIER_SLOTS[index]!,
                primarySources: [rewards.quote(`${WEEKLY}\n*${row}`), acquisition.quote(`${awardIntro}\n**${row}`),
                    missionAccess, elite.quote(ELITE), crosswalk],
                patchSource: patchRef(patches, PATCH_385_URL, "38-5-0", `${PATCH_385}#Research Points & Rewards`,
                    `${DE_TIERS}\n${requirement}\n${deWeekly}\n${DE_ELITE}`),
            });
        }
    }

    const hotfix = patchText(patches, HOTFIX_3852, HOTFIX_3852_URL);
    const stickers = PIX_CHIP_STICKERS.map(name => acquisition.lines.find(line => line.startsWith(`**'''[[Temporal_Archimedea#${name}|${name}]]:''' `)));
    if (hasPulses && acquisition.lines.includes(WIKI_STICKERS) && stickers.every(line => line !== undefined)
        && hotfix?.split(/\r?\n/).includes(DE_STICKERS)) {
        payouts.push({ slot: PIX_CHIP_STICKER_SLOT,
            primarySources: [acquisition.quote([WIKI_STICKERS, ...stickers].join("\n")), missionAccess, crosswalk],
            patchSource: patchRef(patches, HOTFIX_3852_URL, "38-5-2", `${HOTFIX_3852}#Top Fixes`, DE_STICKERS),
        });
    }

    const peely = pinnedSection(corpus, TEMPORAL, TEMPORAL_REVISION, "Mechanics > Peely Pix");
    const opening = peely?.lines.find(line => line.startsWith("'''Peely Pix''' are collectible stickers ")
        && line.endsWith("which can be opened when talking to Kaya for 5 Peely Pix."));
    const upgraded = "Once a sticker has been fully upgraded, further duplicates are automatically turned into a {{Resource|Pix Chip}}.";
    // The item article says “ten duplicates”; DE says ten total. Quote only the conversion, which both agree on.
    const conversion = /enough to upgrade it to Chromatic, (any excess copies obtained via Peely Paks are automatically converted to 1 Pix Chip each\.)$/m.exec(acquisition.text)?.[1];
    if (peely && opening && peely.text.includes(upgraded) && conversion && de.includes(DE_DUPLICATE)) {
        payouts.push({ slot: PIX_CHIP_CONVERSION_SLOT,
            primarySources: [acquisition.quote(conversion), peely.quote(`${opening}\n${upgraded}`), access.quote(GATE), crosswalk],
            patchSource: patchRef(patches, PATCH_385_URL, "38-5-0", `${PATCH_385}#Peely Pix`, DE_DUPLICATE),
        });
    }
    return payouts;
}

type PixChipRouteSpec = Omit<AcquisitionRoute, "id" | "rewardAlias"> & { alias: "Pix Chip"; discriminator: string; exactListing: true };

export function buildPixChipPayoutSpecs(corpus: Corpus, patches: PatchSnapshot): PixChipRouteSpec[] {
    return readPixChipPayouts(corpus, patches).map(({ slot, primarySources, patchSource: patch }) => {
        const evidence = primarySources.map((ref): SourceEvidence => ({
            source: "warframe-wiki", dataset: `Warframe Wiki: ${ref.locator.split("#", 1)[0]}`,
            sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, recordKey: ref.sha256, retrievedAt: ref.retrievedAtUtc,
            locator: ref.locator, field: ref.excerpt, authorityLabel: "Warframe Wiki", confidence: "verified",
        }));
        evidence.push({ source: "official", dataset: patch.locator.split("#", 1)[0]!, sourceUrl: patch.url,
            sourceRevision: patch.revision, recordKey: patch.sha256, locator: patch.locator, field: patch.excerpt,
            authorityLabel: "DE Official Patch Notes", confidence: "verified" });
        const actionable = slot.sourceKind === "mission";
        return {
            alias: "Pix Chip", rewardItemId: PIX_CHIP_ID, sourceId: slot.sourceId, sourceKind: slot.sourceKind,
            context: { ...slot.context }, repeatability: slot.repeatability, quantityMin: slot.quantity, quantityMax: slot.quantity,
            chance: actionable ? { kind: "known", semantics: "guaranteed", value: 1 }
                : { kind: "unknown", reasonCode: "not-published", reason: PIX_CHIP_CONVERSION_RATE },
            availability: actionable ? "available" : "unknown", evidence,
            inputDisposition: actionable ? "none" : "unknown", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: actionable ? "known" : "partially-known", prerequisites: PIX_CHIP_ACCESS.map(sourcePrerequisiteGate),
            exactListing: true, discriminator: slot.context.tableId,
        };
    });
}
