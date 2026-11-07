import { InfoNotice } from '../../../components/ui/info-notice';

export function DataNotice() {
  return (
    <InfoNotice className="mb-4">
      Conforto considera o tempo com leituras válidas; cobertura indica quanto do horário de funcionamento possui leituras.
      Os dados são históricos, não uma transmissão ao vivo.
    </InfoNotice>
  );
}
