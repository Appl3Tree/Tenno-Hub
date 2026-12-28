import { isRecordUnresolvedReleaseHold } from "../../src/domain/catalog/unreleasedCatalogRecords";

export type EnemyExport = {
    agents: Record<string, { avatarTypes?: Record<string, string> }>;
    avatars: Record<string, { codexScansRequired?: number }>;
};

export type CodexExport = Record<string, Record<string, { reqScans?: number }>>;

export type ExportedScanIdentity = {
    scans: number;
    source: "enemy-avatar" | "codex-object" | "agent-avatar";
    target?: string;
};

const isPositiveSafeInteger = (n: unknown): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/**
 * Discovers exported Codex scan identities from Public Export Plus.
 *
 * - Runtime account tracking (`excludeUnresolvedReleaseHolds: true`) omits
 *   quarantined release holds so unreleased/secret records never reach shipped
 *   playable surfaces.
 * - Blind acquisition/release auditing (`excludeUnresolvedReleaseHolds: false`)
 *   retains every exported scan record so Pass B can continue auditing holds
 *   even after media/runtime baselines filter them out.
 */
export function collectExportedCodexScanIdentities(
    enemies: EnemyExport,
    codex: CodexExport,
    options: { excludeUnresolvedReleaseHolds: boolean },
): Record<string, ExportedScanIdentity> {
    const { excludeUnresolvedReleaseHolds } = options;
    const isSkipped = (gamePath: string): boolean =>
        excludeUnresolvedReleaseHolds && isRecordUnresolvedReleaseHold(gamePath);

    const identities: Record<string, ExportedScanIdentity> = {};
    for (const [gamePath, avatar] of Object.entries(enemies.avatars)) {
        if (isPositiveSafeInteger(avatar.codexScansRequired) && !isSkipped(gamePath)) {
            identities[gamePath] = { scans: avatar.codexScansRequired, source: "enemy-avatar" };
        }
    }
    for (const group of Object.values(codex)) {
        for (const [gamePath, entry] of Object.entries(group)) {
            if (isPositiveSafeInteger(entry.reqScans) && !identities[gamePath] && !isSkipped(gamePath)) {
                identities[gamePath] = { scans: entry.reqScans, source: "codex-object" };
            }
        }
    }
    for (const [gamePath, agent] of Object.entries(enemies.agents)) {
        const target = agent.avatarTypes?.STANDARD;
        if (!target || identities[gamePath] || isSkipped(gamePath)) continue;
        const avatar = identities[target];
        if (avatar?.source === "enemy-avatar") {
            identities[gamePath] = { scans: avatar.scans, source: "agent-avatar", target };
        }
    }
    return Object.fromEntries(
        Object.entries(identities).sort(([a], [b]) => a.localeCompare(b, "en")),
    );
}
