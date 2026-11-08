import { InfoNotice } from '../../../components/ui/info-notice';

export function DataNotice() {
  return (
    <InfoNotice className="mb-4">
      Conforto considera o tempo com leituras válidas; cobertura indica quanto do horário de funcionamento possui leituras.
      Os dados vêm de uma reprodução histórica, não de sensores ao vivo.
    </InfoNotice>
  );
}
