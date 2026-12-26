import raw from "../../../data/_generated/star-chart-node-tag-crosswalk.auto.json";
import type { NodeId, PlanetId } from "../../models/starChart";

export interface StarChartTagLocation {
    nodeId: NodeId;
    planetId: PlanetId;
}

export const STAR_CHART_TAG_CROSSWALK: Readonly<Record<string, StarChartTagLocation>> = raw;

/** Display labels aren't tags. Check canonical tags first; `_HM` is a difficulty suffix, not another node. */
export function getStarChartTagLocation(tag: string): StarChartTagLocation | undefined {
    const base = tag.endsWith("_HM") ? tag.slice(0, -3) : tag;
    return Object.hasOwn(STAR_CHART_TAG_CROSSWALK, base) ? STAR_CHART_TAG_CROSSWALK[base] : undefined;
}
