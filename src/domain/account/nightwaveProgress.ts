import type { Nightwave } from "../../lib/worldStateCache";
import type { AffiliationObservation } from "./profileObservations";

const tagKey = (tag: string) => tag.replace(/[^a-z0-9]/gi, "").toLowerCase();

/** World State supplies the affiliation tag. An unmatched or expired season stays unknown. */
export function getNightwaveProgress(rows: AffiliationObservation[] | undefined, world: Nightwave | null | undefined, now = Date.now()) {
    const seasons = (rows ?? []).filter(row => row.kind === "nightwave");
    const expires = world ? Date.parse(world.expiry) : NaN;
    const tag = world?.tag ? tagKey(world.tag) : "";
    const matches = tag && Number.isFinite(expires) && expires > now
        ? seasons.filter(row => tagKey(row.tag) === tag) : [];
    const active = matches.length === 1 ? matches[0] : undefined;
    return { active, historical: active ? seasons.filter(row => row !== active) : seasons };
}
