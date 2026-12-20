type Props = {
    label: string;
    value: number;
    onChange: (v: number) => void;
    min?: number;
};

export default function NumberField(props: Props) {
    return (
        <label className="flex flex-col gap-1">
            <span className="text-sm text-[color:var(--wf-text)]">{props.label}</span>
            <input
                className="rounded-lg bg-[color:var(--wf-surface-input)] border border-[color:var(--wf-border-input)] px-3 py-2 text-[color:var(--wf-text-strong)]"
                type="number"
                min={props.min ?? 0}
                value={Number.isFinite(props.value) ? props.value : 0}
                onChange={(e) => props.onChange(Number(e.target.value))}
            />
        </label>
    );
}
