export interface FilterChipOption<T extends string> {
  value: T;
  label: string;
}

interface FilterChipsProps<T extends string> {
  options: FilterChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: FilterChipsProps<T>) {
  return (
    <div
      className={`no-scrollbar flex w-full gap-2 overflow-x-auto py-0.5 pr-1 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition active:scale-95 ${
              active
                ? 'bg-[#111814] text-white'
                : 'bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0] active:bg-[#eceee9]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
