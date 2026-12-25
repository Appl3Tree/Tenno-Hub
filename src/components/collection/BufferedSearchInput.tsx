import { forwardRef, startTransition, useState, type InputHTMLAttributes } from "react";

const NO_PENDING_VALUES: ReadonlySet<string> = new Set();

export interface BufferedSearchInputProps
    extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange"> {
    value: string;
    onValueChange: (nextValue: string) => void;
    onImmediateChange?: (nextValue: string) => void;
    resetSeq?: number;
}

export const BufferedSearchInput = forwardRef<HTMLInputElement, BufferedSearchInputProps>(
    function BufferedSearchInput(
        { value, onValueChange, onImmediateChange, resetSeq, ...rest },
        forwardedRef,
    ) {
        const [state, setState] = useState(() => ({ value, resetSeq, draft: value, pending: NO_PENDING_VALUES }));
        let draft = state.draft;
        const reset = !Object.is(state.resetSeq, resetSeq);
        if (reset || state.value !== value) {
            let pending = NO_PENDING_VALUES;
            if (!reset && value !== draft && state.pending.has(value)) {
                // An older transition committed; keep the newer text in the input.
                const remaining = new Set(state.pending);
                remaining.delete(value);
                pending = remaining;
            } else {
                draft = value;
            }
            setState({ value, resetSeq, draft, pending });
        }

        return (
            <input
                {...rest}
                ref={forwardedRef}
                value={draft}
                onChange={(event) => {
                    const next = event.target.value;
                    setState((previous) => ({
                        ...previous,
                        draft: next,
                        pending: next === "" ? NO_PENDING_VALUES
                            : previous.pending.has(next) ? previous.pending : new Set(previous.pending).add(next),
                    }));
                    onImmediateChange?.(next);

                    if (next === "") onValueChange("");
                    else startTransition(() => onValueChange(next));
                }}
            />
        );
    },
);
