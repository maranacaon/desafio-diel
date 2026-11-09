import type { ComponentPropsWithoutRef } from 'react';

interface CardProps extends ComponentPropsWithoutRef<'section'> {
  as?: 'section' | 'article' | 'div';
  padding?: 'default' | 'compact';
}

export function Card({ as: Element = 'section', padding = 'default', className = '', ...props }: CardProps) {
  return (
    <Element
      className={`rounded-2xl border border-slate-200/70 bg-white ${padding === 'compact' ? 'p-5' : 'p-6'} shadow-[0_8px_30px_rgba(21,17,68,0.07)] ${className}`}
      {...props}
    />
  );
}
