import { forwardRef, startTransition, useEffect, useRef, useState, type InputHTMLAttributes } from "react";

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
        const [state, setState] = useState(() => ({
            draft: value,
            syncedValue: value,
            syncedResetSeq: resetSeq,
            inFlight: [] as string[],
        }));
        const latestCallbackRef = useRef(onValueChange);

        useEffect(() => {
            latestCallbackRef.current = onValueChange;
        }, [onValueChange]);

        let activeState = state;
        if (state.syncedResetSeq !== resetSeq) {
            activeState = { draft: value, syncedValue: value, syncedResetSeq: resetSeq, inFlight: [] };
            setState(activeState);
        } else if (state.syncedValue !== value) {
            if (value === state.draft) {
                activeState = { ...state, syncedValue: value, inFlight: [] };
            } else {
                const idx = state.inFlight.indexOf(value);
                activeState = idx !== -1
                    ? {
                        ...state,
                        syncedValue: value,
                        inFlight: [...state.inFlight.slice(0, idx), ...state.inFlight.slice(idx + 1)],
                    }
                    : { draft: value, syncedValue: value, syncedResetSeq: resetSeq, inFlight: [] };
            }
            setState(activeState);
        }

        return (
            <input
                {...rest}
                ref={forwardedRef}
                value={activeState.draft}
                onChange={(event) => {
                    const next = event.target.value;
                    onImmediateChange?.(next);

                    if (next === "") {
                        setState((prev) => ({ ...prev, draft: "", inFlight: [] }));
                        latestCallbackRef.current("");
                        return;
                    }

                    setState((prev) => ({
                        ...prev,
                        draft: next,
                        inFlight: prev.inFlight.includes(next) ? prev.inFlight : [...prev.inFlight, next],
                    }));
                    startTransition(() => {
                        latestCallbackRef.current(next);
                    });
                }}
            />
        );
    },
);
