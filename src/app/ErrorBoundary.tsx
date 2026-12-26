// ===== FILE: src/app/ErrorBoundary.tsx =====
import { Component, type ReactNode } from "react";

interface Props {
    children: ReactNode;
    /** Page name shown in the error UI. */
    page?: string;
    fallback?: ReactNode;
}

interface State {
    error: Error | null;
    copied: boolean;
}

function buildSafeErrorReference(page?: string): string {
    const build = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "development";
    return `Code: PAGE_RENDER_FAILED\nSurface: ${page ?? "App"}\nBuild: ${build}`;
}

export default class ErrorBoundary extends Component<Props, State> {
    state: State = { error: null, copied: false };

    static getDerivedStateFromError(error: Error): Partial<State> {
        return { error, copied: false };
    }

    override componentDidCatch(error: Error, info: { componentStack: string }) {
        if (import.meta.env.DEV) console.error("[ErrorBoundary]", error, info.componentStack);
    }

    handleReset = () => this.setState({ error: null, copied: false });

    handleCopySummary = () => {
        if (!this.state.error || typeof navigator === "undefined" || !navigator.clipboard) return;
        const summary = buildSafeErrorReference(this.props.page);
        void navigator.clipboard.writeText(summary).then(() => {
            this.setState({ copied: true });
        }).catch(() => undefined);
    };

    override render() {
        const { error, copied } = this.state;
        if (!error) return this.props.children;
        if (this.props.fallback !== undefined) return this.props.fallback;
        const safeSummary = buildSafeErrorReference(this.props.page);

        return (
            <section aria-labelledby="page-error-title" className="flex min-h-[60vh] flex-col items-center justify-center gap-6 p-8 text-center">
                <div aria-hidden="true" className="text-5xl">⚠️</div>
                <div>
                    <h1 id="page-error-title" className="mb-1 text-xl font-semibold text-[color:var(--wf-text-strong)]">
                        Something went wrong{this.props.page ? ` on ${this.props.page}` : ""}.
                    </h1>
                    <p role="alert" className="text-sm text-[color:var(--wf-text-muted)]">
                        This page could not be displayed. Try again or copy the diagnostic reference for support.
                    </p>
                </div>
                <details className="w-full max-w-xl rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 text-left">
                    <summary className="cursor-pointer text-sm text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]">
                        Diagnostic summary (redacted)
                    </summary>
                    <pre className="mt-2 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[color:var(--wf-surface-2)] p-3 text-xs text-[color:var(--wf-danger)]">
                        {safeSummary}
                    </pre>
                    <div className="mt-2 flex justify-end">
                        <button
                            type="button"
                            onClick={this.handleCopySummary}
                            className="min-h-8 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        >
                            {copied ? "Copied summary" : "Copy safe summary"}
                        </button>
                    </div>
                </details>
                <button
                    type="button"
                    onClick={this.handleReset}
                    className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)]"
                >
                    Try again
                </button>
            </section>
        );
    }
}
