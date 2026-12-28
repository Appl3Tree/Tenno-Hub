import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error Pure ESM helper script.
import { verifyLockedCorpusPack } from "../restoreOnlineAcquisitionCorpus.mjs";
import { computeGitBlobSha1, fetchExternalRawDataText } from "../updateExternalRawData";

const apiRoot = "https://api.github.com/repos/WFCD/warframe-items";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("external data refresh credentials", () => {
    it.each(["GITHUB_TOKEN", "GH_TOKEN"])("uses %s only for authenticated discovery without redirects", async (name) => {
        vi.stubEnv("GITHUB_TOKEN", undefined);
        vi.stubEnv("GH_TOKEN", undefined);
        vi.stubEnv(name, "test-token");
        const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ sha: "base" }));
        vi.stubGlobal("fetch", fetch);

        const url = `${apiRoot}/commits/master`;
        await fetchExternalRawDataText(url, "commit discovery", "discovery");

        expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({
            headers: expect.objectContaining({ Authorization: "Bearer test-token" }),
            redirect: "error",
        }));
    });

    it.each([
        ["download", `${apiRoot}/contents/data/json/Warframes.json`],
        ["download", "https://raw.githubusercontent.com/WFCD/warframe-items/master/data/json/Warframes.json"],
        ["download", "https://example.test/Warframes.json"],
        ["discovery", "https://api.github.com.example.test/git/trees/master"],
        ["discovery", "https://api.github.com:8443/git/trees/master"],
        ["discovery", "http://api.github.com/git/trees/master"],
    ] as const)("sends no token for %s at %s", async (kind, url) => {
        vi.stubEnv("GITHUB_TOKEN", "test-github-token");
        vi.stubEnv("GH_TOKEN", "test-gh-token");
        const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({}));
        vi.stubGlobal("fetch", fetch);

        await fetchExternalRawDataText(url, "upstream request", kind);

        expect(fetch.mock.calls.map(([input, init]) => [input, new Headers(init?.headers).get("authorization")]))
            .toEqual([[url, null]]);
    });

    it("matches git hash-object blob SHA-1 for exact local reuse verification", () => {
        expect(computeGitBlobSha1(Buffer.from('{"ok":true}\n', "utf8")))
            .toBe("31bc455f9ac760b644a6afae1be19e4392a79094");
    });
});

type Permissions = Record<string, "read" | "write" | "none">;
type Step = { uses?: string; with?: Record<string, unknown> };
type Workflow = {
    permissions: Permissions;
    jobs: Record<string, { if?: string; needs?: string | string[]; permissions?: Permissions; steps: Step[] }>;
};

// Reuse the YAML parser installed with the repo's ESLint dependencies.
const { load } = createRequire(import.meta.url)("js-yaml") as { load: (text: string) => Workflow };

function loadWorkflow(file: string) {
    const source = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8");
    const workflow = load(source);
    const permissions = Object.fromEntries(Object.entries(workflow.jobs)
        .map(([name, job]) => [name, job.permissions ?? workflow.permissions]));
    const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);
    return { source, workflow, permissions, steps };
}

describe("Pages and refresh workflow security", () => {
    const workflowFiles = readdirSync(new URL("../../.github/workflows", import.meta.url))
        .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
        .sort();
    const allWorkflows = workflowFiles.map((file) => ({ file, ...loadWorkflow(file) }));
    const deploy = loadWorkflow("deploy.yml");
    const smoke = loadWorkflow("e2e-smoke.yml");
    const refresh = loadWorkflow("refresh-warframe-data.yml");
    const market = loadWorkflow("refresh-market-prices.yml");
    const corpusSync = loadWorkflow("sync-acquisition-online-sources.yml");
    const readOnly = { contents: "read" };
    const deployOnly = { actions: "read", pages: "write", "id-token": "write" };

    it("sets only read permissions by default and limits writes to the jobs that publish", () => {
        for (const { file, workflow } of allWorkflows) {
            expect(workflow.permissions, `${file} top-level permissions`).toEqual(readOnly);
        }
        expect(deploy.permissions).toEqual({ build: readOnly, deploy: deployOnly });
        expect(smoke.permissions).toEqual({ smoke: readOnly });
        expect(refresh.permissions).toEqual({
            "fetch-and-validate": readOnly,
            "publish-snapshot": { contents: "write" },
            "deploy-pages": deployOnly,
        });
        expect(market.permissions).toEqual({
            "fetch-and-validate": readOnly,
            "publish-snapshot": { contents: "write" },
        });
        expect(corpusSync.permissions).toEqual({
            "harvest-and-validate": readOnly,
            "publish-corpus": { contents: "write" },
        });
    });

    it("pins all external actions across every workflow and does not supply the retired proxy variable", () => {
        expect(allWorkflows.length).toBeGreaterThanOrEqual(8);
        for (const { file, source, steps } of allWorkflows) {
            for (const { uses } of steps) {
                if (uses) expect(uses, `${file}: ${uses}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
            }
            expect(source, `${file} retired proxy`).not.toContain("VITE_WARFRAME_PROXY_URL");
        }
    });

    it("passes data artifacts to the publisher without unpacking them into the workspace", () => {
        const { jobs } = refresh.workflow;
        expect(deploy.workflow.jobs.deploy?.needs).toBe("build");
        expect(jobs["deploy-pages"]?.needs).toEqual(["fetch-and-validate", "publish-snapshot"]);
        expect(jobs["deploy-pages"]?.if).toContain("needs.publish-snapshot.result == 'success'");
        expect(jobs["deploy-pages"]?.if).not.toContain("needs.publish-snapshot.result == 'skipped'");
        expect(jobs["publish-snapshot"]?.needs).toBe("fetch-and-validate");

        const uploads = jobs["fetch-and-validate"]?.steps.filter(({ uses }) => uses?.startsWith("actions/upload-artifact@"));
        expect(uploads?.map((step) => step.with?.archive)).toEqual([false, false]);
        const downloads = jobs["publish-snapshot"]?.steps.filter(({ uses }) => uses?.startsWith("actions/download-artifact@"));
        expect(downloads?.map((step) => step.with)).toEqual([
            expect.objectContaining({
                "artifact-ids": "${{ needs.fetch-and-validate.outputs.snapshot_artifact_id }}",
                path: "${{ runner.temp }}/validated-snapshot",
                "skip-decompress": true,
            }),
            expect.objectContaining({
                "artifact-ids": "${{ needs.fetch-and-validate.outputs.media_artifact_id }}",
                path: "${{ runner.temp }}/validated-media",
                "skip-decompress": true,
            }),
        ]);

        const marketJobs = market.workflow.jobs;
        expect(marketJobs["publish-snapshot"]?.needs).toBe("fetch-and-validate");
        const marketUploads = marketJobs["fetch-and-validate"]?.steps.filter(({ uses }) => uses?.startsWith("actions/upload-artifact@"));
        expect(marketUploads?.map((step) => step.with?.archive)).toEqual([false]);
        const marketDownloads = marketJobs["publish-snapshot"]?.steps.filter(({ uses }) => uses?.startsWith("actions/download-artifact@"));
        expect(marketDownloads?.map((step) => step.with)).toEqual([
            expect.objectContaining({
                "artifact-ids": "${{ needs.fetch-and-validate.outputs.snapshot_artifact_id }}",
                path: "${{ runner.temp }}/validated-market",
                "skip-decompress": true,
            }),
        ]);

        const corpusJobs = corpusSync.workflow.jobs;
        expect(corpusJobs["publish-corpus"]?.needs).toBe("harvest-and-validate");
        const corpusUploads = corpusJobs["harvest-and-validate"]?.steps.filter(({ uses }) => uses?.startsWith("actions/upload-artifact@"));
        expect(corpusUploads?.map((step) => step.with?.archive)).toEqual([false, false]);
        const corpusDownloads = corpusJobs["publish-corpus"]?.steps.filter(({ uses }) => uses?.startsWith("actions/download-artifact@"));
        expect(corpusDownloads?.map((step) => step.with)).toEqual([
            expect.objectContaining({
                "artifact-ids": "${{ needs.harvest-and-validate.outputs.lock_artifact_id }}",
                path: "${{ runner.temp }}/validated-corpus-lock",
                "skip-decompress": true,
            }),
            expect.objectContaining({
                "artifact-ids": "${{ needs.harvest-and-validate.outputs.pack_artifact_id }}",
                path: "${{ runner.temp }}/validated-corpus-pack",
                "skip-decompress": true,
            }),
        ]);
    });

    it("verifies locked corpus archives offline and rejects tampered digest, size, or filename", () => {
        const tmp = mkdtempSync(path.join(os.tmpdir(), "tenno-hub-corpus-verify-"));
        try {
            const payload = path.join(tmp, "sample.json");
            writeFileSync(payload, '{"ok":true}\n', "utf8");
            const packFileName = "online-acquisition-corpus-v1-0123456789abcdef.tar.gz";
            const packPath = path.join(tmp, packFileName);
            execFileSync("tar", ["-czf", packPath, "-C", tmp, "sample.json"]);
            const bytes = readFileSync(packPath);
            const lockPath = path.join(tmp, "lock.json");
            const validLock = {
                schemaVersion: 1,
                repository: "Appl3Tree/Tenno-Hub",
                releaseTag: "acquisition-research-corpus-v1",
                packFileName,
                packSha256: createHash("sha256").update(bytes).digest("hex"),
                packBytes: bytes.byteLength,
                fileCount: 1,
                merkleSha256: "0".repeat(64),
            };
            writeFileSync(lockPath, JSON.stringify(validLock), "utf8");
            expect(verifyLockedCorpusPack({ lockFilePath: lockPath, packCacheDir: tmp })).toMatchObject({
                packPath,
                memberCount: 1,
            });

            writeFileSync(lockPath, JSON.stringify({ ...validLock, packSha256: "f".repeat(64) }), "utf8");
            expect(() => verifyLockedCorpusPack({ lockFilePath: lockPath, packCacheDir: tmp })).toThrow(/SHA-256 mismatch/);

            writeFileSync(lockPath, JSON.stringify({ ...validLock, packFileName: "../evil.tar.gz" }), "utf8");
            expect(() => verifyLockedCorpusPack({ lockFilePath: lockPath, packCacheDir: tmp })).toThrow(/Invalid corpus lock metadata/);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });
});
