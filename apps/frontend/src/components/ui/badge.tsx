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
  dot?: boolean;
}

const dotTones: Record<keyof typeof tones, string> = {
  default: 'bg-brand-500',
  success: 'bg-emerald-500',
  danger: 'bg-rose-500',
  warning: 'bg-amber-500',
  neutral: 'bg-slate-400',
};

export function Badge({ tone = 'default', dot = false, className = '', children, ...props }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${tones[tone]} ${className}`}
      {...props}
    >
      {dot && <span aria-hidden="true" data-badge-dot className={`h-2 w-2 rounded-full ${dotTones[tone]}`} />}
      {children}
    </span>
  );
}
