import { faCircleInfo } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';

export function DataNotice() {
  return (
    <p className="mb-4 flex items-start gap-2 text-xs leading-5 text-muted">
      <FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" className="mt-1 shrink-0 text-brand-700" />
      <span>
        Conforto considera o tempo com leituras válidas; cobertura indica quanto do horário de funcionamento possui leituras.
        Os dados são históricos, não uma transmissão ao vivo.
      </span>
    </p>
  );
}
