export type StarChartEvidence = {
    readonly url: string;
    readonly verifiedOn: string;
};

export function wikiEvidence(page: string): StarChartEvidence {
    return { url: `https://wiki.warframe.com/w/${page}`, verifiedOn: "2026-12-25" };
}

export function patchEvidence(version: string): StarChartEvidence {
    return { url: `https://www.warframe.com/en/patch-notes/pc/${version}`, verifiedOn: "2026-12-25" };
}

export const DROP_TABLE_EVIDENCE: StarChartEvidence = {
    url: "https://www.warframe.com/droptables",
    verifiedOn: "2026-12-25",
};
