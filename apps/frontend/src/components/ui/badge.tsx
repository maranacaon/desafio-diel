import type { ComponentProps } from 'react';

export function Badge({ className = '', ...props }: ComponentProps<'span'>) {
  return (
    <span
      className={`inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-brand-700 ${className}`}
      {...props}
    />
  );
}
