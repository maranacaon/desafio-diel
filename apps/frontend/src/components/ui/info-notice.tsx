import { faCircleInfo } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ReactNode } from 'react';

export function InfoNotice({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <p className={`flex items-start gap-2 text-xs leading-5 text-muted ${className}`}>
      <FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" className="mt-1 shrink-0 text-brand-700" />

      <span>{children}</span>
    </p>
  );
}
