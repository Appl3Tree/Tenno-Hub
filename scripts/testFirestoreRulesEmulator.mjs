#!/usr/bin/env node

/**
 * Firebase Auth and Firestore rules E2E checks for the local emulators.
 *
 * Run with:
 *   npm run test:firebase-emulators
 *
 * Real users are created through the Firebase Auth Emulator. Their issued ID
 * tokens authenticate Firestore REST requests so both Auth and Firestore
 * Security Rules are exercised end to end (including multi-chunk shrink,
 * revision conflict rejection, cross-user isolation, and reauth + cloud wipe
 * + Auth account deletion).
 */

const host = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "demo-tenno-hub";
const database = "(default)";
const resourceRoot = `projects/${projectId}/databases/${database}/documents`;
const baseUrl = `http://${host}/v1/${resourceRoot}`;
const authUrl = `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts`;
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = `Tenno-${runId}-Pass!`;

function headers(token) {
    const result = { "Content-Type": "application/json" };
    if (token) result.Authorization = `Bearer ${token}`;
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
function documentUrl(path) { return `${baseUrl}/${path}`; }
function documentResourceName(path) { return `${resourceRoot}/${path}`; }
function update(path, fields) { return { update: { name: documentResourceName(path), fields } }; }
function remove(path) { return { delete: documentResourceName(path) }; }

async function request(method, url, token, body) {
    const response = await fetch(url, {
        method,
        headers: headers(token),
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    return { response, body: parsed };
}

async function expectStatus(label, method, url, token, expected, body) {
    const result = await request(method, url, token, body);
    if (result.response.status !== expected) {
        throw new Error(`${label}: expected HTTP ${expected}, got ${result.response.status}: ${JSON.stringify(result.body)}`);
    }
    return result;
}

async function commit(label, token, writes, expected = 200) {
    return expectStatus(label, "POST", `${baseUrl}:commit`, token, expected, { writes });
}

async function authRequest(label, action, expected, body) {
    return expectStatus(label, "POST", `${authUrl}:${action}?key=emulator-key`, null, expected, body);
}

async function createUser(label, email) {
    const result = await authRequest(label, "signUp", 200, { email, password, returnSecureToken: true });
    if (!result.body?.localId || !result.body?.idToken) {
        throw new Error(`${label}: Auth Emulator omitted localId or idToken`);
    }
    return { uid: result.body.localId, token: result.body.idToken, email };
}

async function run() {
    console.log(`Testing Firebase Auth at ${authHost} and Firestore rules at ${host} (project ${projectId})`);

    const owner = await createUser("create owner", `owner-${runId}@example.test`);
    const other = await createUser("create other user", `other-${runId}@example.test`);

    await authRequest("duplicate owner registration rejected", "signUp", 400, {
        email: owner.email, password, returnSecureToken: true,
    });
    await authRequest("wrong-password reauthentication rejected", "signInWithPassword", 400, {
        email: owner.email, password: "wrong-password", returnSecureToken: true,
    });
    const reauthenticated = await authRequest("password reauthentication", "signInWithPassword", 200, {
        email: owner.email, password, returnSecureToken: true,
    });
    const ownerToken = reauthenticated.body.idToken;
    const otherToken = other.token;
    const rootPath = `tennoProgress/${owner.uid}`;
    const rootName = `${baseUrl}/${rootPath}`;

    await expectStatus("unauthenticated root read", "GET", rootName, null, 403);
    await expectStatus(
        "unauthenticated root create",
        "POST",
        `${baseUrl}:commit`,
        null,
        403,
        { writes: [update(rootPath, manifestFields(1, 1))] },
    );

    await commit("owner creates root and two chunks", ownerToken, [
        update(rootPath, manifestFields(1, 2)),
        update(`${rootPath}/chunks/0`, chunkFields("first")),
        update(`${rootPath}/chunks/1`, chunkFields("second")),
    ]);
    await expectStatus("owner root read", "GET", rootName, ownerToken, 200);
    await expectStatus("owner chunk read", "GET", documentUrl(`${rootPath}/chunks/1`), ownerToken, 200);

    await expectStatus("cross-user root read", "GET", rootName, otherToken, 403);
    await expectStatus("cross-user chunk read", "GET", documentUrl(`${rootPath}/chunks/0`), otherToken, 403);
    await expectStatus(
        "cross-user root write",
        "PATCH",
        rootName,
        otherToken,
        403,
        { fields: manifestFields(2, 2) },
    );
    await expectStatus("cross-user chunk delete", "DELETE", documentUrl(`${rootPath}/chunks/0`), otherToken, 403);

    await expectStatus(
        "chunk index at chunkCount",
        "PATCH",
        documentUrl(`${rootPath}/chunks/2`),
        ownerToken,
        403,
        { fields: chunkFields("out of bounds") },
    );
    await expectStatus(
        "chunk index 64",
        "PATCH",
        documentUrl(`${rootPath}/chunks/64`),
        ownerToken,
        403,
        { fields: chunkFields("out of bounds") },
    );
    await expectStatus(
        "non-string chunk payload",
        "PATCH",
        documentUrl(`${rootPath}/chunks/0`),
        ownerToken,
        403,
        { fields: { payload: intValue(123) } },
    );
    await expectStatus(
        "extra chunk field",
        "PATCH",
        documentUrl(`${rootPath}/chunks/0`),
        ownerToken,
        403,
        { fields: { ...chunkFields("x"), extra: stringValue("nope") } },
    );
    await expectStatus(
        "oversized chunk payload",
        "PATCH",
        documentUrl(`${rootPath}/chunks/0`),
        ownerToken,
        403,
        { fields: chunkFields("x".repeat(100001)) },
    );

    await expectStatus(
        "chunkCount above maximum",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(2, 65) },
    );
    await expectStatus(
        "chunkCount zero",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(2, 0) },
    );
    await expectStatus(
        "root revision must increase by one",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(3, 2) },
    );

    await commit("owner shrinks to one chunk and increments revision", ownerToken, [
        update(rootPath, manifestFields(2, 1)),
        update(`${rootPath}/chunks/0`, chunkFields("compacted")),
        remove(`${rootPath}/chunks/1`),
    ]);
    await expectStatus("stale trailing chunk removed on shrink", "GET", documentUrl(`${rootPath}/chunks/1`), ownerToken, 404);
    await expectStatus(
        "stale writer conflict (revision 2 again) rejected",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(2, 1) },
    );

    await expectStatus("cross-user root delete", "DELETE", rootName, otherToken, 403);
    const deleteReauth = await authRequest("fresh reauthentication before account deletion", "signInWithPassword", 200, {
        email: owner.email, password, returnSecureToken: true,
    });
    const freshOwnerToken = deleteReauth.body.idToken;

    await commit("owner deletes root and all chunks before deleting Auth account", freshOwnerToken, [
        remove(`${rootPath}/chunks/0`),
        remove(rootPath),
    ]);
    await expectStatus("deleted root is gone", "GET", rootName, freshOwnerToken, 404);
    await expectStatus("deleted chunk zero is gone", "GET", documentUrl(`${rootPath}/chunks/0`), freshOwnerToken, 404);

    await authRequest("delete owner Auth account after cloud wipe", "delete", 200, { idToken: freshOwnerToken });
    await authRequest("deleted owner cannot sign in", "signInWithPassword", 400, {
        email: owner.email, password, returnSecureToken: true,
    });
    const otherLookup = await authRequest("other account remains isolated", "lookup", 200, { idToken: otherToken });
    if (otherLookup.body?.users?.[0]?.localId !== other.uid) {
        throw new Error("Other Auth Emulator account was unexpectedly changed");
    }
    await authRequest("cleanup other Auth account", "delete", 200, { idToken: otherToken });

    console.log("Firebase Auth and Firestore emulator E2E checks passed.");
}

run().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
