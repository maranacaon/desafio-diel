import type { InputHTMLAttributes } from 'react';

interface FormFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
}

export function FormField({ id, label, ...props }: FormFieldProps) {
  return (
    <div className="rounded-lg border border-[#deddf2] bg-white px-3 py-2 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
      <label htmlFor={id} className="block text-xs font-semibold text-[#15105c]">{label}</label>
      <input id={id} className="mt-1 block w-full bg-transparent text-sm text-ink outline-none placeholder:text-gray-400" {...props} />
    </div>
  );
}
