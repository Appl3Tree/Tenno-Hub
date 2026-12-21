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
        const [draft, setDraft] = useState(value);
        const latestCallbackRef = useRef(onValueChange);
        const latestTypedRef = useRef(value);
        const inFlightValuesRef = useRef<Set<string>>(new Set());
        const prevResetSeqRef = useRef(resetSeq);

        useEffect(() => {
            latestCallbackRef.current = onValueChange;
        }, [onValueChange]);

        useEffect(() => {
            if (prevResetSeqRef.current !== resetSeq) {
                prevResetSeqRef.current = resetSeq;
                inFlightValuesRef.current.clear();
                latestTypedRef.current = value;
                setDraft(value);
                return;
            }
            if (value === latestTypedRef.current) {
                inFlightValuesRef.current.clear();
                return;
            }
            if (inFlightValuesRef.current.has(value)) {
                inFlightValuesRef.current.delete(value);
                return;
            }
            inFlightValuesRef.current.clear();
            latestTypedRef.current = value;
            setDraft(value);
        }, [value, resetSeq]);

        return (
            <input
                {...rest}
                ref={forwardedRef}
                value={draft}
                onChange={(event) => {
                    const next = event.target.value;
                    latestTypedRef.current = next;
                    setDraft(next);
                    onImmediateChange?.(next);

                    if (next === "") {
                        inFlightValuesRef.current.clear();
                        latestCallbackRef.current("");
                        return;
                    }

                    inFlightValuesRef.current.add(next);
                    startTransition(() => {
                        latestCallbackRef.current(next);
                    });
                }}
            />
        );
    },
);
