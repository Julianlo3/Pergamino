interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
}: SegmentedControlProps<T>) {
  return (
    <div
      className="grid rounded-[14px] bg-[#e8ebe7] p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`rounded-[10px] font-semibold transition ${
              size === 'sm'
                ? 'min-h-[34px] text-xs'
                : 'min-h-[40px] text-[13px]'
            } ${
              active
                ? 'bg-white text-[#111814] shadow-[0_1px_3px_rgba(17,24,20,0.08)]'
                : 'text-[#5a655e] active:text-[#111814]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
