import type { ComponentPropsWithoutRef } from 'react';

interface CardProps extends ComponentPropsWithoutRef<'section'> {
  as?: 'section' | 'article' | 'div';
  padding?: 'default' | 'compact';
}

export function Card({ as: Element = 'section', padding = 'default', className = '', ...props }: CardProps) {
  return (
    <Element
      className={`rounded-2xl border border-slate-200 bg-white ${padding === 'compact' ? 'p-5' : 'p-6'} shadow-sm ${className}`}
      {...props}
    />
  );
}
