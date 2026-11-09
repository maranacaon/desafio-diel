interface ChipGroupProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}

export function ChipGroup<T extends string>({ label, value, options, onChange, className = '' }: ChipGroupProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex flex-wrap gap-2 ${className}`}>
      {options.map((option) => {
        const selected = option.value === value;

        return (
          <button key={option.value} type="button" role="radio" aria-checked={selected} onClick={() => onChange(option.value)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
              selected
                ? 'border-brand-700 bg-white text-brand-700 shadow-sm'
                : 'border-transparent bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-brand-950'}`}>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
