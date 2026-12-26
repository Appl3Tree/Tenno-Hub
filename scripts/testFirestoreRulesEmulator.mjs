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
function manifestFields(revision, chunkCount, format = 2) {
    return {
        format: intValue(format),
        revision: intValue(revision),
        chunkCount: intValue(chunkCount),
    };
}
function chunkFields(payload, revision) {
    const fields = { payload: stringValue(payload) };
    if (revision !== undefined) fields.revision = intValue(revision);
    return fields;
}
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

    const otherRootPath = `tennoProgress/${other.uid}`;
    await commit("other user creates isolated format-2 snapshot", otherToken, [
        update(otherRootPath, manifestFields(1, 1)),
        update(`${otherRootPath}/chunks/0`, chunkFields("other-private", 1)),
    ]);

    await commit("legacy format-1 manifest create rejected", ownerToken, [
        update(rootPath, manifestFields(1, 1, 1)),
        update(`${rootPath}/chunks/0`, chunkFields("legacy", 1)),
    ], 403);
    await commit("unrevisioned chunk create rejected", ownerToken, [
        update(rootPath, manifestFields(1, 1, 2)),
        update(`${rootPath}/chunks/0`, chunkFields("missing-rev")),
    ], 403);

    await commit("owner creates format-2 root and two revision-bound chunks", ownerToken, [
        update(rootPath, manifestFields(1, 2)),
        update(`${rootPath}/chunks/0`, chunkFields("first", 1)),
        update(`${rootPath}/chunks/1`, chunkFields("second", 1)),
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
        "standalone chunk overwrite without manifest revision increment rejected",
        "PATCH",
        documentUrl(`${rootPath}/chunks/0`),
        ownerToken,
        403,
        { fields: chunkFields("tampered", 1) },
    );
    await expectStatus(
        "active chunk delete while manifest exists rejected",
        "DELETE",
        documentUrl(`${rootPath}/chunks/0`),
        ownerToken,
        403,
    );

    await commit("chunk write with mismatched revision rejected", ownerToken, [
        update(rootPath, manifestFields(2, 2)),
        update(`${rootPath}/chunks/0`, chunkFields("mismatch", 1)),
        update(`${rootPath}/chunks/1`, chunkFields("ok", 2)),
    ], 403);

    await commit("owner grows to three chunks at revision 2", ownerToken, [
        update(rootPath, manifestFields(2, 3)),
        update(`${rootPath}/chunks/0`, chunkFields("g0", 2)),
        update(`${rootPath}/chunks/1`, chunkFields("g1", 2)),
        update(`${rootPath}/chunks/2`, chunkFields("g2", 2)),
    ]);

    await commit("format downgrade from 2 to 1 rejected", ownerToken, [
        update(rootPath, manifestFields(3, 1, 1)),
        update(`${rootPath}/chunks/0`, chunkFields("downgrade", 3)),
    ], 403);

    await commit(
        "chunk index at chunkCount",
        ownerToken,
        [
            update(rootPath, manifestFields(3, 3)),
            update(`${rootPath}/chunks/3`, chunkFields("out of bounds", 3)),
        ],
        403,
    );
    await commit(
        "chunk index 64",
        ownerToken,
        [
            update(rootPath, manifestFields(3, 64)),
            update(`${rootPath}/chunks/64`, chunkFields("out of bounds", 3)),
        ],
        403,
    );
    await commit(
        "non-string chunk payload",
        ownerToken,
        [
            update(rootPath, manifestFields(3, 3)),
            update(`${rootPath}/chunks/0`, { payload: intValue(123), revision: intValue(3) }),
        ],
        403,
    );
    await commit(
        "extra chunk field",
        ownerToken,
        [
            update(rootPath, manifestFields(3, 3)),
            update(`${rootPath}/chunks/0`, { ...chunkFields("x", 3), extra: stringValue("nope") }),
        ],
        403,
    );
    await commit(
        "oversized chunk payload",
        ownerToken,
        [
            update(rootPath, manifestFields(3, 3)),
            update(`${rootPath}/chunks/0`, chunkFields("x".repeat(100001), 3)),
        ],
        403,
    );

    await expectStatus(
        "chunkCount above maximum",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(3, 65) },
    );
    await expectStatus(
        "chunkCount zero",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(3, 0) },
    );
    await expectStatus(
        "root revision must increase by one",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(4, 3) },
    );

    await commit("owner shrinks from three chunks to one chunk and increments revision", ownerToken, [
        update(rootPath, manifestFields(3, 1)),
        update(`${rootPath}/chunks/0`, chunkFields("compacted", 3)),
        remove(`${rootPath}/chunks/1`),
        remove(`${rootPath}/chunks/2`),
    ]);
    await expectStatus("stale trailing chunk 1 removed on shrink", "GET", documentUrl(`${rootPath}/chunks/1`), ownerToken, 404);
    await expectStatus("stale trailing chunk 2 removed on shrink", "GET", documentUrl(`${rootPath}/chunks/2`), ownerToken, 404);
    await expectStatus(
        "stale writer conflict (revision 3 again) rejected",
        "PATCH",
        rootName,
        ownerToken,
        403,
        { fields: manifestFields(3, 1) },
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

    // Simulate idempotent retry after interrupted Auth deletion when manifest is already absent.
    await commit("idempotent retry chunk wipe succeeds when manifest already absent", freshOwnerToken, [
        remove(`${rootPath}/chunks/0`),
        remove(`${rootPath}/chunks/1`),
    ]);

    await authRequest("delete owner Auth account after cloud wipe", "delete", 200, { idToken: freshOwnerToken });
    await authRequest("deleted owner cannot sign in", "signInWithPassword", 400, {
        email: owner.email, password, returnSecureToken: true,
    });
    const otherLookup = await authRequest("other account remains isolated", "lookup", 200, { idToken: otherToken });
    if (otherLookup.body?.users?.[0]?.localId !== other.uid) {
        throw new Error("Other Auth Emulator account was unexpectedly changed");
    }
    await expectStatus("other user root snapshot remains intact", "GET", `${baseUrl}/${otherRootPath}`, otherToken, 200);
    await expectStatus("other user chunk snapshot remains intact", "GET", documentUrl(`${otherRootPath}/chunks/0`), otherToken, 200);
    await commit("cleanup other user Firestore data", otherToken, [
        remove(`${otherRootPath}/chunks/0`),
        remove(otherRootPath),
    ]);
    await authRequest("cleanup other Auth account", "delete", 200, { idToken: otherToken });

    console.log("Firebase Auth and Firestore emulator E2E checks passed.");
}

run().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
