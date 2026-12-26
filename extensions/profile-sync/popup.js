const api = globalThis.browser?.runtime?.sendMessage ? globalThis.browser : globalThis.chrome;
const consentButton = document.getElementById("consent");
const cookieButton = document.getElementById("cookie-fallback");
const status = document.getElementById("consent-status");
const cookieStatus = document.getElementById("cookie-status");
let consented = false;

async function updateConsent(message = { type: "tenno-hub:get-consent-status" }) {
    consentButton.disabled = true;
    try {
        const result = await api.runtime.sendMessage(message);
        if (!result.ok) {
            status.textContent = result.error;
            return;
        }
        consented = result.consented;
        status.textContent = consented ? "Profile sync is allowed." : "Profile sync is off.";
        consentButton.textContent = consented ? "Disable sync and clear binding" : "Allow profile sync";
        cookieButton.hidden = !consented;
        if (!consented) cookieStatus.textContent = "";
    } catch {
        status.textContent = "Could not read the extension’s sync permission.";
    } finally {
        consentButton.disabled = false;
    }
}

consentButton.addEventListener("click", () => {
    void updateConsent(consented
        ? { type: "tenno-hub:revoke-consent" }
        : { type: "tenno-hub:set-consent", consented: true });
});

cookieButton.addEventListener("click", async () => {
    cookieButton.disabled = true;
    try {
        // Only request the optional permission from a deliberate popup click.
        const granted = await api.permissions.request({ permissions: ["cookies"] });
        cookieStatus.textContent = granted ? "Cookie fallback is enabled." : "Cookie fallback was not enabled.";
    } catch {
        cookieStatus.textContent = "Could not enable the cookie fallback.";
    } finally {
        cookieButton.disabled = false;
    }
});

api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.hasOwn(changes, "profileSyncConsent")) void updateConsent();
});
void updateConsent();
