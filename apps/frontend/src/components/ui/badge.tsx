import type { ComponentProps } from 'react';

const tones = {
  default: 'bg-indigo-50 text-brand-700',
  success: 'bg-emerald-50 text-emerald-800',
  danger: 'bg-rose-50 text-rose-800',
  warning: 'bg-amber-50 text-amber-800',
  neutral: 'bg-slate-100 text-slate-700',
};

interface BadgeProps extends ComponentProps<'span'> {
  tone?: keyof typeof tones;
}

export function Badge({ tone = 'default', className = '', ...props }: BadgeProps) {
  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-semibold ${tones[tone]} ${className}`}
      {...props}
    />
  );
}
