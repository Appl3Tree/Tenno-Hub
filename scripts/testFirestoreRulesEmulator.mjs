#!/usr/bin/env node

/**
 * Firestore rules smoke/E2E checks for the local emulator.
 *
 * Run with:
 *   firebase emulators:exec --only firestore "node scripts/testFirestoreRulesEmulator.mjs"
 *
 * The emulator supplies FIRESTORE_EMULATOR_HOST. Authenticated requests use
 * unsigned local-emulator JWTs; production Firestore must never accept these.
 */

const host = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "demo-tenno-hub";
const database = "(default)";
const baseUrl = `http://${host}/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(database)}/documents`;
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const owner = `rules-owner-${runId}`;
const other = `rules-other-${runId}`;
const rootPath = `tennoProgress/${owner}`;
const rootName = `${baseUrl}/${rootPath}`;

function encodeBase64Url(value) {
    return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function authToken(uid) {
    const now = Math.floor(Date.now() / 1000);
    return `${encodeBase64Url({ alg: "none", typ: "JWT" })}.${encodeBase64Url({
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: uid,
        user_id: uid,
        iat: now,
        exp: now + 3600,
    })}.`;
}

function headers(uid) {
    const result = { "Content-Type": "application/json" };
    if (uid) result.Authorization = `Bearer ${authToken(uid)}`;
    return result;
}

function intValue(value) { return { integerValue: String(value) }; }
function stringValue(value) { return { stringValue: value }; }
function manifestFields(revision, chunkCount) {
    return {
        format: intValue(1),
        revision: intValue(revision),
        chunkCount: intValue(chunkCount),
    };
}
function chunkFields(payload) { return { payload: stringValue(payload) }; }
function documentName(path) { return `${baseUrl}/${path}`; }
function update(path, fields) { return { update: { name: documentName(path), fields } }; }
function remove(path) { return { delete: documentName(path) }; }

async function request(method, url, uid, body) {
    const response = await fetch(url, {
        method,
        headers: headers(uid),
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    return { response, body: parsed };
}

async function expectStatus(label, method, url, uid, expected, body) {
    const result = await request(method, url, uid, body);
    if (result.response.status !== expected) {
        throw new Error(`${label}: expected HTTP ${expected}, got ${result.response.status}: ${JSON.stringify(result.body)}`);
    }
    return result;
}

async function commit(label, uid, writes, expected = 200) {
    return expectStatus(label, "POST", `${baseUrl}:commit`, uid, expected, { writes });
}

async function run() {
    console.log(`Testing Firestore rules at ${host} (project ${projectId})`);

    await expectStatus("unauthenticated root read", "GET", rootName, null, 403);
    await expectStatus(
        "unauthenticated root create",
        "POST",
        `${baseUrl}:commit`,
        null,
        403,
        { writes: [update(rootPath, manifestFields(1, 1))] },
    );

    await commit("owner creates root and two chunks", owner, [
        update(rootPath, manifestFields(1, 2)),
        update(`${rootPath}/chunks/0`, chunkFields("first")),
        update(`${rootPath}/chunks/1`, chunkFields("second")),
    ]);
    await expectStatus("owner root read", "GET", rootName, owner, 200);
    await expectStatus("owner chunk read", "GET", documentName(`${rootPath}/chunks/1`), owner, 200);

    await expectStatus("cross-user root read", "GET", rootName, other, 403);
    await expectStatus("cross-user chunk read", "GET", documentName(`${rootPath}/chunks/0`), other, 403);
    await expectStatus(
        "cross-user root write",
        "PATCH",
        rootName,
        other,
        403,
        { fields: manifestFields(2, 2) },
    );
    await expectStatus("cross-user chunk delete", "DELETE", documentName(`${rootPath}/chunks/0`), other, 403);

    await expectStatus(
        "chunk index at chunkCount",
        "PATCH",
        documentName(`${rootPath}/chunks/2`),
        owner,
        403,
        { fields: chunkFields("out of bounds") },
    );
    await expectStatus(
        "chunk index 64",
        "PATCH",
        documentName(`${rootPath}/chunks/64`),
        owner,
        403,
        { fields: chunkFields("out of bounds") },
    );
    await expectStatus(
        "non-string chunk payload",
        "PATCH",
        documentName(`${rootPath}/chunks/0`),
        owner,
        403,
        { fields: { payload: intValue(123) } },
    );
    await expectStatus(
        "extra chunk field",
        "PATCH",
        documentName(`${rootPath}/chunks/0`),
        owner,
        403,
        { fields: { ...chunkFields("x"), extra: stringValue("nope") } },
    );
    await expectStatus(
        "oversized chunk payload",
        "PATCH",
        documentName(`${rootPath}/chunks/0`),
        owner,
        403,
        { fields: chunkFields("x".repeat(100001)) },
    );

    await expectStatus(
        "chunkCount above maximum",
        "PATCH",
        rootName,
        owner,
        403,
        { fields: manifestFields(2, 65) },
    );
    await expectStatus(
        "chunkCount zero",
        "PATCH",
        rootName,
        owner,
        403,
        { fields: manifestFields(2, 0) },
    );
    await expectStatus(
        "root revision must increase by one",
        "PATCH",
        rootName,
        owner,
        403,
        { fields: manifestFields(3, 2) },
    );

    await expectStatus("cross-user root delete", "DELETE", rootName, other, 403);
    await commit("owner deletes root and all chunks", owner, [
        remove(`${rootPath}/chunks/0`),
        remove(`${rootPath}/chunks/1`),
        remove(rootPath),
    ]);
    await expectStatus("deleted root is gone", "GET", rootName, owner, 404);
    await expectStatus("deleted chunk zero is gone", "GET", documentName(`${rootPath}/chunks/0`), owner, 404);
    await expectStatus("deleted chunk one is gone", "GET", documentName(`${rootPath}/chunks/1`), owner, 404);

    console.log("Firestore rules emulator checks passed.");
}

run().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
