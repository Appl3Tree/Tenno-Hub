import { useEffect, useId, useState, type FocusEvent, type KeyboardEvent, type Ref } from "react";
import type { AcquisitionSearchSuggestion, AcquisitionSuggestionContext } from "../../domain/search/acquisitionSearch";

export type AcquisitionSearchInputProps = {
    value: string;
    onChange: (value: string) => void;
    ariaLabel: string;
    placeholder: string;
    className: string;
    type?: "search" | "text";
    role?: string;
    ariaControls?: string;
    ariaExpanded?: boolean;
    ariaActiveDescendant?: string;
    ariaBusy?: boolean;
    inputRef?: Ref<HTMLInputElement>;
    onFocus?: () => void;
    onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
    onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
    onSuggestionsVisibilityChange?: (visible: boolean) => void;
};

export function AcquisitionSearchInput({
    value,
    onChange,
    ariaLabel,
    placeholder,
    className,
    type = "search",
    role,
    ariaControls,
    ariaExpanded,
    ariaActiveDescendant,
    ariaBusy,
    inputRef,
    onFocus,
    onBlur,
    onKeyDown,
    onSuggestionsVisibilityChange,
}: AcquisitionSearchInputProps) {
    const inputId = useId();
    const [focused, setFocused] = useState(false);
    const [suggestionsOpen, setSuggestionsOpen] = useState(false);
    const [caretPosition, setCaretPosition] = useState(value.length);
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const [loadedSuggestionContext, setLoadedSuggestionContext] = useState<AcquisitionSuggestionContext>({ start: 0, end: 0, suggestions: [] });

    useEffect(() => {
        if (!focused || !suggestionsOpen) return;

        let cancelled = false;
        void import("../../domain/search/acquisitionSearch").then(({ getAcquisitionSearchSuggestions }) => {
            if (!cancelled) {
                setLoadedSuggestionContext(getAcquisitionSearchSuggestions(value, caretPosition));
                setHighlightedIndex(0);
            }
        }).catch(() => {
            if (!cancelled) {
                setLoadedSuggestionContext({ start: 0, end: 0, suggestions: [] });
                setHighlightedIndex(0);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [caretPosition, focused, suggestionsOpen, value]);

    const suggestionContext: AcquisitionSuggestionContext = (!focused || !suggestionsOpen)
        ? { start: 0, end: 0, suggestions: [] }
        : loadedSuggestionContext;
    const suggestionsVisible = focused && suggestionsOpen && suggestionContext.suggestions.length > 0;
    const selectedSuggestion = suggestionContext.suggestions[highlightedIndex] ?? suggestionContext.suggestions[0] ?? null;

    useEffect(() => {
        onSuggestionsVisibilityChange?.(suggestionsVisible);
    }, [onSuggestionsVisibilityChange, suggestionsVisible]);

    function applySuggestion(suggestion: AcquisitionSearchSuggestion) {
        const next = `${value.slice(0, suggestionContext.start)}${suggestion.value}${value.slice(suggestionContext.end)}`;
        const nextCaret = suggestionContext.start + suggestion.value.length;
        onChange(next);
        setCaretPosition(nextCaret);
        setSuggestionsOpen(false);
        requestAnimationFrame(() => {
            const input = document.getElementById(inputId) as HTMLInputElement | null;
            input?.focus();
            input?.setSelectionRange(nextCaret, nextCaret);
        });
    }

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        const suggestions = suggestionContext.suggestions;
        if (suggestionsVisible && suggestions.length > 0) {
            if (event.key === "ArrowDown") {
                event.preventDefault();
                event.stopPropagation();
                setHighlightedIndex((current) => (current + 1) % suggestions.length);
                return;
            }
            if (event.key === "ArrowUp") {
                event.preventDefault();
                event.stopPropagation();
                setHighlightedIndex((current) => (current - 1 + suggestions.length) % suggestions.length);
                return;
            }
            if (event.key === "Enter" && selectedSuggestion) {
                const activeToken = value.slice(suggestionContext.start, suggestionContext.end);
                if (activeToken.toLowerCase() === selectedSuggestion.value.toLowerCase()) {
                    setSuggestionsOpen(false);
                } else {
                    event.preventDefault();
                    event.stopPropagation();
                    applySuggestion(selectedSuggestion);
                    return;
                }
            }
            if (event.key === "Escape") setSuggestionsOpen(false);
        }
        onKeyDown?.(event);
    }

    const controls = [suggestionsVisible ? `${inputId}-suggestions` : "", ariaControls ?? ""].filter(Boolean).join(" ") || undefined;

    return (
        <div className="relative min-w-0 flex-1">
            <input
                ref={inputRef}
                id={inputId}
                type={type}
                role={role ?? "combobox"}
                aria-label={ariaLabel}
                aria-autocomplete="list"
                aria-expanded={Boolean(suggestionsVisible || ariaExpanded)}
                aria-controls={controls}
                aria-activedescendant={suggestionsVisible && selectedSuggestion
                    ? `${inputId}-suggestion-${highlightedIndex}`
                    : ariaActiveDescendant}
                aria-busy={ariaBusy}
                autoComplete="off"
                className={className}
                value={value}
                placeholder={placeholder}
                onFocus={(event) => {
                    setFocused(true);
                    setSuggestionsOpen(true);
                    setCaretPosition(event.currentTarget.selectionStart ?? value.length);
                    onFocus?.();
                }}
                onBlur={(event) => {
                    setFocused(false);
                    setSuggestionsOpen(false);
                    onBlur?.(event);
                }}
                onChange={(event) => {
                    onChange(event.target.value);
                    setCaretPosition(event.target.selectionStart ?? event.target.value.length);
                    setSuggestionsOpen(true);
                }}
                onClick={(event) => setCaretPosition(event.currentTarget.selectionStart ?? value.length)}
                onKeyUp={(event) => setCaretPosition(event.currentTarget.selectionStart ?? value.length)}
                onKeyDown={handleKeyDown}
            />
            {suggestionsVisible ? (
                <div
                    id={`${inputId}-suggestions`}
                    role="listbox"
                    aria-label="Acquisition search suggestions"
                    className="wf-popover absolute left-0 right-0 top-full z-[60] mt-1 overflow-hidden rounded-2xl border p-1.5 shadow-xl backdrop-blur-xl"
                >
                    <div className="px-2.5 py-2 text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                        <span className="font-semibold text-[color:var(--wf-text)]">Acquisition filters:</span> <code>source:</code> matches any recorded source; <code>only:</code> requires every recorded source to match. Prefix either with <code>-</code> to exclude.
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                        {suggestionContext.suggestions.map((suggestion, index) => (
                            <button
                                key={`${suggestion.value}:${suggestion.label}`}
                                id={`${inputId}-suggestion-${index}`}
                                type="button"
                                role="option"
                                aria-selected={index === highlightedIndex}
                                className={[
                                    "flex w-full flex-col gap-0.5 rounded-xl px-3 py-2 text-left transition-colors",
                                    index === highlightedIndex
                                        ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                                onMouseEnter={() => setHighlightedIndex(index)}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => applySuggestion(suggestion)}
                            >
                                <span className="font-mono text-xs font-semibold">{suggestion.value}</span>
                                <span className="text-[11px] opacity-80">{suggestion.label} · {suggestion.description}</span>
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}
        </div>
    );
}
