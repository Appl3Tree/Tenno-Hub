import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    auth: { currentUser: { uid: "test-user", email: "tenno@example.com" } },
    signInWithPopup: vi.fn(),
    signInWithEmailAndPassword: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    linkWithPopup: vi.fn(),
    linkWithCredential: vi.fn(),
    credential: vi.fn(),
}));

vi.mock("firebase/app", () => ({ getApps: () => [], initializeApp: () => ({}) }));
vi.mock("firebase/firestore", () => ({ getFirestore: () => ({}) }));
vi.mock("firebase/auth", () => ({
    getAuth: () => mocks.auth,
    GoogleAuthProvider: class {},
    EmailAuthProvider: { credential: mocks.credential },
    onAuthStateChanged: vi.fn(),
    signOut: vi.fn(),
    signInWithPopup: mocks.signInWithPopup,
    signInWithEmailAndPassword: mocks.signInWithEmailAndPassword,
    createUserWithEmailAndPassword: mocks.createUserWithEmailAndPassword,
    sendPasswordResetEmail: mocks.sendPasswordResetEmail,
    linkWithPopup: mocks.linkWithPopup,
    linkWithCredential: mocks.linkWithCredential,
}));

import { signIn, signInEmail, registerEmail, resetPassword, linkGoogle, linkPassword } from "../firebaseRuntime";

describe("Firebase authentication methods", () => {
    beforeEach(() => vi.clearAllMocks());
    it("supports Google and email sign-in and registration", () => {
        signIn();
        signInEmail("tenno@example.com", "password");
        registerEmail("tenno@example.com", "password");
        expect(mocks.signInWithPopup).toHaveBeenCalledWith(mocks.auth, expect.any(Object));
        expect(mocks.signInWithEmailAndPassword).toHaveBeenCalledWith(mocks.auth, "tenno@example.com", "password");
        expect(mocks.createUserWithEmailAndPassword).toHaveBeenCalledWith(mocks.auth, "tenno@example.com", "password");
    });
    it("sends reset emails and links providers to the current user", () => {
        resetPassword("tenno@example.com");
        linkGoogle();
        linkPassword("tenno@example.com", "password");
        expect(mocks.sendPasswordResetEmail).toHaveBeenCalledWith(mocks.auth, "tenno@example.com");
        expect(mocks.linkWithPopup).toHaveBeenCalledWith(mocks.auth.currentUser, expect.any(Object));
        expect(mocks.credential).toHaveBeenCalledWith("tenno@example.com", "password");
        expect(mocks.linkWithCredential).toHaveBeenCalledWith(mocks.auth.currentUser, mocks.credential.mock.results[0].value);
    });
});
