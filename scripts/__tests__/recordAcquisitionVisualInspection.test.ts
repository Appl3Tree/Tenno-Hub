import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { recordVisualInspection, sha256File, verifyPngFile } from "../e2e/recordAcquisitionVisualInspection.mjs";

const RECORDER_CLI = fileURLToPath(new URL("../e2e/recordAcquisitionVisualInspection.mjs", import.meta.url));

const BUILD_SHA = "6dd2c6e975964f513f41438df49987afdc6e394e";
const BUILD_ARTIFACT_SHA = "1".repeat(64);
const OTHER_ARTIFACT_SHA = "2".repeat(64);
const DATA_SHA = "3".repeat(64);
const DISPOSITIONS_SHA = "4".repeat(64);
const CODEX_INDEX_SHA = "5".repeat(64);
const CAPTURED_AT = "2026-12-23T12:00:00.000Z";
const TIMESTAMP = "2026-12-23T13:00:00.000Z";
const BEFORE_CAPTURE = "2026-12-23T11:59:59.000Z";

const FIRST_CANONICAL = "mods:/Lotus/Example/First";
const SECOND_CANONICAL = "mods:/Lotus/Example/Second";
const THIRD_CANONICAL = "mods:/Lotus/Example/Third";
const FIRST = `${FIRST_CANONICAL}|chromium|1366x768|dark`;
const SECOND = `${SECOND_CANONICAL}|chromium|1366x768|dark`;
const THIRD = `${THIRD_CANONICAL}|chromium|1366x768|dark`;

const FIRST_CAPTURE = "first.png";
const SHEET = "contact-sheet-1.png";
const OTHER_SHEET = "contact-sheet-2.png";
const CAPTURE_BYTES = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const SHEET_BYTES = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64");
const CAPTURE_SHA = "431ced6916a2a21a156e38701afe55bbd7f88969fbbfc56d7fe099d47f265460";
const SHEET_SHA = "b1ff9c8ea3a780bad09b346c423d2d0e46815926879b18e841d928376a946640";
const OBSERVATIONS = "All route controls are visible and the acquisition source is legible.";
const INSPECTOR = "qa:reviewer-01";

const ARTIFACTS = {
    buildArtifactSha256: BUILD_ARTIFACT_SHA,
    dataFingerprintSha256: DATA_SHA,
    dispositionsSha256: DISPOSITIONS_SHA,
    codexIndexSha256: CODEX_INDEX_SHA,
};

interface VisualCaseFixture {
    caseId: string;
    canonicalId: string;
    engine: string;
    viewport: string;
    theme: string;
    buildSha: string | undefined;
    buildArtifactSha256: string | undefined;
    dataFingerprintSha256: string | undefined;
    dispositionsSha256: string | undefined;
    codexIndexSha256: string | undefined;
    renderedPassed: boolean;
    visuallyInspectedPassed: boolean;
    capturePath: string;
    captureSha256: string | undefined;
    capturedAtUtc: string | undefined;
    contactSheetPath?: string;
    sheetSha256?: string;
    visualVerdict?: string;
    inspector?: string;
    inspectedAt?: string;
    observations?: string;
}

interface SheetFixture {
    path: string;
    sha256: string;
    caseIds?: string[];
    canonicalIds?: string[];
    cases?: Array<{ caseId: string; captureSha256: string }>;
    matrixTuple?: string;
}

const fixtures: string[] = [];
afterEach(() => {
    for (const folder of fixtures.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

function passed(caseId: string) {
    return { caseId, verdict: "passed", observations: OBSERVATIONS };
}

function makeVisualCase(canonicalId: string, capturePath: string, viewport = "1366x768"): VisualCaseFixture {
    return {
        caseId: `${canonicalId}|chromium|${viewport}|dark`,
        canonicalId,
        engine: "chromium",
        viewport,
        theme: "dark",
        buildSha: BUILD_SHA,
        ...ARTIFACTS,
        renderedPassed: true,
        visuallyInspectedPassed: false,
        capturePath,
        captureSha256: CAPTURE_SHA,
        capturedAtUtc: CAPTURED_AT,
    };
}

function fixture() {
    const repoRoot = fs.mkdtempSync(fileURLToPath(new URL("./.visual-qa-", import.meta.url)));
    fixtures.push(repoRoot);
    const file = (name: string) => path.join(repoRoot, name);
    const receiptsPath = "receipts.json";
    const doc = {
        schemaVersion: 2,
        buildSha: BUILD_SHA as string | undefined,
        commitSha: undefined as string | undefined,
        candidateRevision: BUILD_SHA,
        ...ARTIFACTS as {
            buildArtifactSha256: string | undefined;
            dataFingerprintSha256: string | undefined;
            dispositionsSha256: string | undefined;
            codexIndexSha256: string | undefined;
        },
        totalRecords: 92,
        renderedPassedCount: 92,
        records: [
            { canonicalId: FIRST_CANONICAL, renderedPassed: true },
            { canonicalId: SECOND_CANONICAL, renderedPassed: true },
            { canonicalId: THIRD_CANONICAL, renderedPassed: true },
        ],
        visualCases: [
            makeVisualCase(FIRST_CANONICAL, FIRST_CAPTURE),
            makeVisualCase(SECOND_CANONICAL, "second.png"),
            makeVisualCase(THIRD_CANONICAL, "third.png"),
        ] as VisualCaseFixture[] | undefined,
        contactSheets: [
            {
                path: SHEET,
                sha256: SHEET_SHA,
                matrixTuple: "chromium|1366x768|dark",
                caseIds: [FIRST, SECOND],
                cases: [
                    { caseId: FIRST, captureSha256: CAPTURE_SHA },
                    { caseId: SECOND, captureSha256: CAPTURE_SHA },
                ],
            },
            {
                path: OTHER_SHEET,
                sha256: CAPTURE_SHA,
                matrixTuple: "chromium|1366x768|dark",
                caseIds: [THIRD],
                cases: [{ caseId: THIRD, captureSha256: CAPTURE_SHA }],
            },
        ] as Array<string | SheetFixture>,
    };
    for (const rec of doc.visualCases!) fs.writeFileSync(file(rec.capturePath), CAPTURE_BYTES);
    fs.writeFileSync(file(SHEET), SHEET_BYTES);
    fs.writeFileSync(file(OTHER_SHEET), CAPTURE_BYTES);
    const save = () => fs.writeFileSync(file(receiptsPath), JSON.stringify(doc) + "\n");
    save();

    const options = {
        receiptsPath,
        verdicts: [passed(FIRST)],
        sheets: [SHEET],
        buildSha: BUILD_SHA,
        buildArtifactSha256: BUILD_ARTIFACT_SHA,
        inspector: INSPECTOR,
        timestamp: TIMESTAMP,
        repoRoot,
    };
    const run = (overrides: Partial<Parameters<typeof recordVisualInspection>[0]> = {}) => recordVisualInspection({ ...options, ...overrides });
    const raw = () => fs.readFileSync(file(receiptsPath), "utf8");
    const reject = (overrides: Parameters<typeof run>[0], reason: RegExp) => {
        const before = raw();
        expect(() => run(overrides)).toThrow(reason);
        expect(raw()).toBe(before);
    };
    return { doc, file, save, run, raw, reject };
}

describe("acquisition visual inspection recorder", () => {
    it("atomically rejects legacy records-only documents even when screenshots and sheets are valid", () => {
        const { doc, file, save, reject } = fixture();
        doc.visualCases = undefined;
        doc.contactSheets = [{ path: SHEET, caseIds: [FIRST_CANONICAL], sha256: SHEET_SHA }];
        Object.assign(doc.records[0], { capturePath: FIRST_CAPTURE, captureSha256: CAPTURE_SHA });
        save();
        expect(verifyPngFile(file(FIRST_CAPTURE))).toBe(true);
        reject({ verdicts: [passed(FIRST_CANONICAL)] }, /bound visualCases/);
    });

    it("records matrix-case verdicts without crediting the same item at another viewport and preserves DOM totals", () => {
        const { doc, file, raw, save, run, reject } = fixture();
        const mobile = makeVisualCase(FIRST_CANONICAL, "first-mobile.png", "390x844");
        fs.writeFileSync(file(mobile.capturePath), CAPTURE_BYTES);
        doc.visualCases = [doc.visualCases![0], mobile];
        doc.contactSheets = [{
            path: SHEET,
            sha256: SHEET_SHA,
            caseIds: [FIRST],
            cases: [{ caseId: FIRST, captureSha256: SHEET_SHA }],
        }];
        save();
        reject({ verdicts: [passed(FIRST)] }, /contact sheet tile/);

        doc.contactSheets = [{
            path: SHEET,
            sha256: SHEET_SHA,
            caseIds: [FIRST],
            cases: [{ caseId: FIRST, captureSha256: CAPTURE_SHA }],
        }];
        save();
        run({ verdicts: [passed(FIRST)] });
        const result = JSON.parse(raw());
        expect(result).toMatchObject({
            totalRecords: 92,
            renderedPassedCount: 92,
            visualCaseCount: 2,
            visuallyInspectedPassedCount: 1,
            visuallyInspectedFailedCount: 0,
            visuallyInspectedPendingCount: 1,
        });
        expect(result.records).toEqual(doc.records);
        expect(result.visualCases[1]).toEqual(mobile);
    });

    it("rejects the entire attempted batch when one of three verdicts is outside the selected sheet", () => {
        const { reject } = fixture();
        reject(
            { verdicts: [passed(FIRST), passed(SECOND), passed(THIRD)] },
            new RegExp(`No supplied contact sheet covers case ${THIRD.replace(/[|]/g, "\\|")}`),
        );
    });

    it("requires explicit verdicts even when the sheet and renders are valid", () => {
        const { reject } = fixture();
        reject({ verdicts: [] }, /Explicit per-case verdicts/);
    });

    it("rejects a valid PNG sheet registered to a different case", () => {
        const { reject } = fixture();
        reject({ sheets: [OTHER_SHEET], verdicts: [{ ...passed(FIRST), sheetPath: OTHER_SHEET }] }, /No supplied contact sheet covers/);
    });

    it("rejects legacy path-only sheets, canonicalId-only sheets, and prior recordSheetPath fallback", () => {
        const { doc, save, reject } = fixture();
        doc.contactSheets = [SHEET];
        doc.visualCases![0].contactSheetPath = SHEET;
        save();
        reject({}, /No supplied contact sheet covers/);

        doc.contactSheets = [{ path: SHEET, sha256: SHEET_SHA, canonicalIds: [FIRST_CANONICAL] }];
        save();
        reject({}, /Invalid contact sheet metadata/);

        doc.contactSheets = [{
            path: SHEET,
            sha256: SHEET_SHA,
            matrixTuple: "chromium|390x844|dark",
            caseIds: [FIRST],
            cases: [{ caseId: FIRST, captureSha256: CAPTURE_SHA }],
        }];
        save();
        reject({}, /matrix tuple does not match/);
    });

    it("records only the explicit case on a partially reviewed sheet with exact artifact digests", () => {
        const { doc, file, raw, run } = fixture();
        expect(verifyPngFile(file(FIRST_CAPTURE))).toBe(true);
        expect(sha256File(file(FIRST_CAPTURE))).toBe(CAPTURE_SHA);
        run({ sheets: [file(SHEET)] });
        const result = JSON.parse(raw());
        expect(result.visualCases[0]).toMatchObject({
            caseId: FIRST,
            canonicalId: FIRST_CANONICAL,
            visuallyInspectedPassed: true,
            visualVerdict: "passed",
            contactSheetPath: SHEET,
            observations: OBSERVATIONS,
            inspector: INSPECTOR,
            inspectedAt: TIMESTAMP,
            buildSha: BUILD_SHA,
            buildArtifactSha256: BUILD_ARTIFACT_SHA,
            captureSha256: CAPTURE_SHA,
            sheetSha256: SHEET_SHA,
        });
        expect(result.visualCases.slice(1)).toEqual(doc.visualCases!.slice(1));
        expect(result).toMatchObject({
            totalRecords: 92,
            renderedPassedCount: 92,
            visualCaseCount: 3,
            visuallyInspectedPassedCount: 1,
            visuallyInspectedFailedCount: 0,
            visuallyInspectedPendingCount: 2,
        });
    });

    it("clears stale contact sheet metadata when a repeat review uses direct capture", () => {
        const { raw, run } = fixture();
        run();
        expect(JSON.parse(raw()).visualCases[0]).toMatchObject({
            contactSheetPath: SHEET,
            sheetSha256: SHEET_SHA,
        });
        run({ sheets: [], verdicts: [passed(FIRST)] });
        const updated = JSON.parse(raw()).visualCases[0];
        expect(updated).not.toHaveProperty("contactSheetPath");
        expect(updated).not.toHaveProperty("sheetSha256");
        expect(updated.visualVerdict).toBe("passed");
    });

    it.each([
        [FIRST_CAPTURE, undefined, /Missing PNG/],
        [SHEET, undefined, /Missing PNG/],
        [FIRST_CAPTURE, Buffer.from("not a screenshot\n"), /Invalid PNG/],
        [SHEET, Buffer.alloc(0), /Invalid PNG/],
        [SHEET, SHEET_BYTES.subarray(0, 8), /Invalid PNG/],
        [FIRST_CAPTURE, CAPTURE_BYTES.subarray(0, CAPTURE_BYTES.length - 4), /Invalid PNG/],
        [SHEET, SHEET_BYTES.subarray(0, SHEET_BYTES.length - 12), /Invalid PNG/],
        [FIRST_CAPTURE, SHEET_BYTES, /SHA-256 mismatch for capture/],
        [SHEET, CAPTURE_BYTES, /SHA-256 mismatch for contact sheet/],
    ] as const)("rejects a missing, truncated, or altered %s (%#)", (artifact, replacement, reason) => {
        const { file, reject } = fixture();
        if (replacement === undefined) fs.unlinkSync(file(artifact));
        else fs.writeFileSync(file(artifact), replacement);
        reject({}, reason);
    });

    it("rejects stale build SHA, commitSha fallback, and same-marker wrong buildArtifactSha256", () => {
        const { doc, save, reject } = fixture();
        reject({ buildSha: "f".repeat(40) }, /Build SHA does not match/);
        reject({ buildArtifactSha256: OTHER_ARTIFACT_SHA }, /Build artifact SHA-256 does not match/);
        reject({ buildArtifactSha256: undefined }, /explicit build artifact SHA-256/);

        doc.visualCases![0].buildArtifactSha256 = OTHER_ARTIFACT_SHA;
        save();
        reject({}, /not bound to this build and matrix position/);
        doc.visualCases![0].buildArtifactSha256 = BUILD_ARTIFACT_SHA;

        doc.buildSha = undefined;
        doc.commitSha = BUILD_SHA;
        save();
        reject({}, /Build SHA does not match/);
    });

    it("requires valid capture and review timestamps and rejects inspection before capture", () => {
        const { doc, save, reject } = fixture();
        reject({ timestamp: BEFORE_CAPTURE }, /precedes capture timestamp/);
        doc.visualCases![0].capturedAtUtc = "not-a-timestamp";
        save();
        reject({}, /Missing or invalid capture timestamp/);
    });

    it("cannot mark a failed render as visually passed", () => {
        const { doc, save, reject } = fixture();
        doc.visualCases![0].renderedPassed = false;
        save();
        reject({}, /did not pass rendering/);
    });

    it("rejects missing review metadata, unknown cases, duplicate cases, and unsupported verdicts", () => {
        const { reject } = fixture();
        reject({ inspector: undefined }, /explicit inspector/);
        reject({ inspector: " \t " }, /explicit inspector/);
        reject({ buildSha: undefined }, /explicit build SHA/);
        reject({ timestamp: "2026-02-30T13:00:00.000Z" }, /ISO-8601/);
        reject({ verdicts: [{ ...passed(FIRST), observations: "  " }] }, /Observations are required/);
        reject({ verdicts: [passed("unknown")] }, /Unknown browser receipt case/);
        reject({ verdicts: [passed(FIRST), passed(FIRST)] }, /Duplicate verdict/);
        reject({ verdicts: [{ ...passed(FIRST), verdict: "approved" }] }, /Invalid verdict/);
        reject({ sheets: [], verdicts: [{ ...passed(FIRST), sheetPath: SHEET }] }, /not supplied for inspection/);
        reject({ sheets: [SHEET, OTHER_SHEET], verdicts: [passed(FIRST)] }, /No explicit verdict uses supplied contact sheet/);
    });

    it("counts direct pass, failed, and needs-fix verdicts once each, even after corrections", () => {
        const { doc, raw, save, run } = fixture();
        doc.visualCases![1].renderedPassed = false;
        save();
        const verdicts = [
            passed(FIRST),
            { caseId: SECOND, verdict: "failed", observations: "The acquisition section is absent." },
            { caseId: THIRD, verdict: "needs-fix", observations: "The route overflows at mobile width." },
        ];
        const options = { sheets: [], verdicts };
        const expected = {
            totalRecords: 92,
            renderedPassedCount: 92,
            visualCaseCount: 3,
            visuallyInspectedPassedCount: 1,
            visuallyInspectedFailedCount: 2,
            visuallyInspectedPendingCount: 0,
        };
        run(options);
        expect(JSON.parse(raw())).toMatchObject(expected);
        const firstWrite = raw();
        run(options);
        expect(raw()).toBe(firstWrite);
        const result = JSON.parse(firstWrite);
        expect(result.visualCases[0]).not.toHaveProperty("sheetSha256");
        expect(result.visualCases[0]).not.toHaveProperty("contactSheetPath");
        const shared = {
            visuallyInspectedPassed: false,
            inspector: INSPECTOR,
            inspectedAt: TIMESTAMP,
            buildSha: BUILD_SHA,
            buildArtifactSha256: BUILD_ARTIFACT_SHA,
            captureSha256: CAPTURE_SHA,
        };
        expect(result.visualCases[1]).toMatchObject({ ...shared, visualVerdict: "failed", observations: verdicts[1].observations });
        expect(result.visualCases[2]).toMatchObject({ ...shared, visualVerdict: "needs-fix", observations: verdicts[2].observations });

        run({ sheets: [], verdicts: [passed(THIRD)] });
        expect(JSON.parse(raw())).toMatchObject({ ...expected, visuallyInspectedPassedCount: 2, visuallyInspectedFailedCount: 1 });
        expect(JSON.parse(raw()).visualCases[1]).toEqual(result.visualCases[1]);
    });

    it("does not count unbound legacy flags or prior passed cases whose current PNG bytes or metadata are invalid", () => {
        const { doc, file, raw, save, run } = fixture();
        // Unbound legacy flag on case 3
        Object.assign(doc.visualCases![2], { visualVerdict: "passed", visuallyInspectedPassed: true });
        // Validly signed case 2, then we corrupt its PNG on disk before reviewing case 1
        Object.assign(doc.visualCases![1], {
            visualVerdict: "passed",
            visuallyInspectedPassed: true,
            inspector: INSPECTOR,
            inspectedAt: TIMESTAMP,
            observations: OBSERVATIONS,
        });
        save();
        fs.writeFileSync(file(doc.visualCases![1].capturePath), SHEET_BYTES);

        run();
        expect(JSON.parse(raw())).toMatchObject({
            visualCaseCount: 3,
            visuallyInspectedPassedCount: 1,
            visuallyInspectedFailedCount: 0,
            visuallyInspectedPendingCount: 2,
        });

        // Restoring case 2 PNG bytes allows it to be counted again on the next review
        fs.writeFileSync(file(doc.visualCases![1].capturePath), CAPTURE_BYTES);
        run();
        expect(JSON.parse(raw())).toMatchObject({
            visualCaseCount: 3,
            visuallyInspectedPassedCount: 2,
            visuallyInspectedFailedCount: 0,
            visuallyInspectedPendingCount: 1,
        });
    });

    it("supports CLI --build-artifact-sha256, --case, and --verdicts-file inputs and rejects mismatches", () => {
        const { doc, file, raw, save } = fixture();
        for (const rec of doc.visualCases!) rec.capturePath = file(rec.capturePath);
        for (const sheet of doc.contactSheets) if (typeof sheet !== "string") sheet.path = file(sheet.path);
        save();
        const env = { ...process.env, ACQ_MANIFEST_SUMMARY_OUT: file("receipts.json") };
        const cli = (...args: string[]) => spawnSync(process.execPath, [RECORDER_CLI, ...args], { env, encoding: "utf8" });

        const wrongArtifact = cli(
            `--inspector=${INSPECTOR}`,
            `--build-sha=${BUILD_SHA}`,
            `--build-artifact-sha256=${OTHER_ARTIFACT_SHA}`,
            `--sheet=${file(SHEET)}`,
            `--case=${FIRST}:passed:Title: verified`,
        );
        expect(wrongArtifact.status).toBe(1);
        expect(wrongArtifact.stderr).toMatch(/Build artifact SHA-256 does not match/);

        const singleCase = cli(
            `--inspector=${INSPECTOR}`,
            `--build-sha=${BUILD_SHA}`,
            `--build-artifact-sha256=${BUILD_ARTIFACT_SHA}`,
            `--sheet=${file(SHEET)}`,
            `--case=${FIRST}:passed:Title: verified`,
        );
        expect(singleCase.status).toBe(0);
        expect(JSON.parse(raw()).visualCases[0]).toMatchObject({
            caseId: FIRST,
            canonicalId: FIRST_CANONICAL,
            visualVerdict: "passed",
            observations: "Title: verified",
            buildArtifactSha256: BUILD_ARTIFACT_SHA,
            captureSha256: CAPTURE_SHA,
            sheetSha256: SHEET_SHA,
        });

        const verdictsFile = file("verdicts.json");
        fs.writeFileSync(verdictsFile, JSON.stringify([{ caseId: SECOND, verdict: "needs-fix", observations: "Badge clips on mobile." }]));
        const fileRun = cli(
            `--inspector=${INSPECTOR}`,
            `--build-sha=${BUILD_SHA}`,
            `--build-artifact-sha256=${BUILD_ARTIFACT_SHA}`,
            `--sheet=${file(SHEET)}`,
            `--verdicts-file=${verdictsFile}`,
        );
        expect(fileRun.status).toBe(0);
        expect(JSON.parse(raw())).toMatchObject({
            visualCaseCount: 3,
            visuallyInspectedPassedCount: 1,
            visuallyInspectedFailedCount: 1,
            visuallyInspectedPendingCount: 1,
        });

        const both = cli(
            `--inspector=${INSPECTOR}`,
            `--build-sha=${BUILD_SHA}`,
            `--build-artifact-sha256=${BUILD_ARTIFACT_SHA}`,
            `--verdicts-file=${verdictsFile}`,
            `--case=${FIRST}:passed:dup`,
        );
        expect(both.status).toBe(1);
        expect(both.stderr).toMatch(/not both/);
    });
});
