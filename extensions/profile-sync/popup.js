const api = globalThis.browser?.runtime?.sendMessage ? globalThis.browser : globalThis.chrome;
const COOKIE_PERMISSION = { permissions: ["cookies"] };
const consentButton = document.getElementById("consent");
const detectionSection = document.getElementById("account-detection");
const detectionButton = document.getElementById("account-detection-button");
const status = document.getElementById("consent-status");
const detectionStatus = document.getElementById("account-detection-status");
let consented = false;

async function refreshDetectionStatus() {
    if (!consented) {
        detectionStatus.textContent = "";
        return;
    }
    try {
        const granted = await api.permissions.contains(COOKIE_PERMISSION);
        detectionStatus.textContent = granted
            ? "Optional Account ID detection is enabled."
            : "Optional Account ID detection is off. You can still enter your Account ID manually in Tenno Hub.";
    } catch {
        detectionStatus.textContent = "";
    }
}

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
        detectionSection.hidden = !consented;
        await refreshDetectionStatus();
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

detectionButton.addEventListener("click", async () => {
    detectionButton.disabled = true;
    try {
        // Only request the optional permission from a deliberate popup click.
        const granted = await api.permissions.request(COOKIE_PERMISSION);
        detectionStatus.textContent = granted
            ? "Optional Account ID detection is enabled. Sign in to https://www.warframe.com in this browser to detect your Account ID."
            : "Optional Account ID detection was not enabled. Enter your Warframe Account ID manually in Tenno Hub.";
    } catch {
        detectionStatus.textContent = "Could not enable optional Account ID detection.";
    } finally {
        detectionButton.disabled = false;
    }
});

api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.hasOwn(changes, "profileSyncConsent")) void updateConsent();
});
void updateConsent();
