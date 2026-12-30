export function WarframeAccountIdHelp() {
    return (
        <div className="space-y-2 leading-relaxed text-[color:var(--wf-text-muted)]">
            <p>Your Warframe Account ID is a <strong>24-character hex string</strong>, not your in-game name or forum ID.</p>
            <ol className="list-decimal space-y-1 pl-5">
                <li>
                    Sign in at{" "}
                    <a
                        href="https://www.warframe.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-sm text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        warframe.com
                    </a>{" "}
                    in this browser.
                </li>
                <li>
                    On the Warframe tab, open Developer Tools (<kbd>F12</kbd> or right-click and choose <strong>Inspect</strong>).
                    Go to <strong>Application → Cookies</strong> in Chrome, Edge or Brave, or <strong>Storage → Cookies</strong> in Firefox. Select <code>https://www.warframe.com</code>.
                </li>
                <li>Copy only the <strong>Value</strong> from the <code>gid</code> row. Paste it into <strong>Warframe Account ID</strong> in Tenno Hub. Don’t copy other cookies or share your ID publicly.</li>
            </ol>
            <p>If <code>gid</code> isn’t listed, check that you’re signed in on the Warframe tab, then reload it.</p>
            <p>
                <strong>Optional:</strong> In the latest Profile Sync extension’s popup, select <strong>Allow profile sync</strong>, then <strong>Enable Account ID detection</strong>.
                Leave the Account ID blank when fetching your profile in Tenno Hub. If you enter it yourself, no cookie permission is needed.
            </p>
        </div>
    );
}

export function WarframeAccountIdHelpDisclosure() {
    return (
        <details className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3">
            <summary className="min-h-11 cursor-pointer rounded-lg py-3 text-sm font-medium text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                How to find your Warframe Account ID
            </summary>
            <div className="pb-3 text-sm">
                <WarframeAccountIdHelp />
            </div>
        </details>
    );
}
