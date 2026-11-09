import { InfoNotice } from '../../../components/ui/info-notice';

export function DataNotice() {
  return (
    <InfoNotice className="mb-4">
      O conforto térmico mostra a porcentagem do tempo com leituras válidas em que a temperatura esteve dentro da faixa esperada, durante o horário de funcionamento.
      A cobertura indica quanto desse horário possui leituras válidas.
      O conforto confirmado é a parte do horário de funcionamento com leituras válidas dentro da faixa.
      Períodos sem leituras não são classificados como confortáveis ou desconfortáveis.
      A situação atual usa a última leitura válida de até 12 minutos, inclusive fora do horário de funcionamento.
      Aberto e fechado referem-se ao horário de funcionamento de cada ambiente.
    </InfoNotice>
  );
}
