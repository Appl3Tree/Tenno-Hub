import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchExternalRawDataText } from "../updateExternalRawData";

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
});

type Permissions = Record<string, "read" | "write" | "none">;
type Step = { uses?: string; with?: Record<string, unknown> };
type Workflow = {
    permissions: Permissions;
    jobs: Record<string, { needs?: string | string[]; permissions?: Permissions; steps: Step[] }>;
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
    const deploy = loadWorkflow("deploy.yml");
    const smoke = loadWorkflow("e2e-smoke.yml");
    const refresh = loadWorkflow("refresh-warframe-data.yml");
    const readOnly = { contents: "read" };
    const deployOnly = { actions: "read", pages: "write", "id-token": "write" };

    it("sets only read permissions by default and limits writes to the jobs that publish", () => {
        for (const { workflow } of [deploy, smoke, refresh]) {
            expect(workflow.permissions).toEqual(readOnly);
        }
        expect(deploy.permissions).toEqual({ build: readOnly, deploy: deployOnly });
        expect(smoke.permissions).toEqual({ smoke: readOnly });
        expect(refresh.permissions).toEqual({
            "fetch-and-validate": readOnly,
            "publish-snapshot": { contents: "write" },
            "deploy-pages": deployOnly,
        });
    });

    it("pins external actions and does not supply the retired proxy variable", () => {
        for (const { steps } of [deploy, smoke, refresh]) {
            for (const { uses } of steps) {
                if (uses) expect(uses).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
            }
        }
        expect(deploy.source).not.toContain("VITE_WARFRAME_PROXY_URL");
        expect(refresh.source).not.toContain("VITE_WARFRAME_PROXY_URL");
    });

    it("passes data artifacts to the publisher without unpacking them into the workspace", () => {
        const { jobs } = refresh.workflow;
        expect(deploy.workflow.jobs.deploy?.needs).toBe("build");
        expect(jobs["deploy-pages"]?.needs).toEqual(["fetch-and-validate", "publish-snapshot"]);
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
    });
});
