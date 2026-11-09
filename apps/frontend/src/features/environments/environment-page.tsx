import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import type { Period } from '../stores/stores-api';
import { TemperatureChart } from './components/temperature-chart';
import { useEnvironment } from './use-environment';

const statusLabels = { online: 'Online', offline: 'Offline', sem_dados: 'Sem dados' };
const statusTones = { online: 'success', offline: 'danger', sem_dados: 'neutral' } as const;
const periods: { value: Period; label: string }[] = [
  { value: 'dia', label: 'Últimas 24 horas' },
  { value: 'semana', label: 'Últimos 7 dias' },
  { value: '30dias', label: 'Últimos 30 dias' },
];

function percentage(value: number | null) {
  return value === null ? 'Sem dados' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

export function EnvironmentPage({ id, onBack, onSessionExpired, revision }: {
  id: string; onBack: () => void; onSessionExpired: () => void; revision: number;
}) {
  const { period, setPeriod, state, retry } = useEnvironment(id, onSessionExpired, revision);

  return (
    <section aria-labelledby="environment-title">
      <button type="button" onClick={onBack} className="mb-6 text-sm font-medium text-brand-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-500">
        ← Voltar para lojas
      </button>

      {state.status === 'loading' && <p role="status" className="text-muted">Carregando ambiente...</p>}

      {state.status === 'error' && (
        <div className="rounded-2xl border border-rose-100 bg-white p-6">
          <p role="alert" className="mb-4 text-sm text-rose-700">{state.message}</p>

          <Button type="button" onClick={retry}>Tentar novamente</Button>
        </div>
      )}

      {state.status === 'ready' && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <p className="text-sm font-semibold text-brand-700">{state.data.detail.ambiente.loja_nome}</p>

              <h1 id="environment-title" className="mt-2 text-3xl font-semibold text-brand-950">{state.data.detail.ambiente.nome}</h1>

              <p className="mt-2 text-sm text-muted">Dispositivo: {state.data.detail.ambiente.dev_id ?? 'Não vinculado'}</p>
            </div>

            <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
              Período
              <select value={period} onChange={(event) => {
                const selected = periods.find((item) => item.value === event.target.value);
                if (selected) setPeriod(selected.value);
              }} className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm text-ink focus:outline-2 focus:outline-brand-500">
                {periods.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>

          <p className="mt-5 text-xs leading-5 text-muted">
            Dados da reprodução histórica. Referência para o status:{' '}
            {new Intl.DateTimeFormat('pt-BR', { timeZone: state.data.detail.ambiente.fuso_horario, dateStyle: 'short', timeStyle: 'short' }).format(new Date(state.data.detail.periodo.referencia))}
            {' '}({state.data.detail.ambiente.fuso_horario}).
          </p>

          <Card as="div" padding="compact" className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-0 xl:divide-x xl:divide-slate-100">
            <div className="xl:pr-5">
              <p className="text-xs text-muted">Status</p>

              <Badge tone={statusTones[state.data.detail.indicadores.status]} dot className="mt-2">
                {statusLabels[state.data.detail.indicadores.status]}
              </Badge>
            </div>

            {[
              ['Conforto nas leituras válidas', percentage(state.data.detail.indicadores.comfort.percentage)],
              ['Conforto confirmado', percentage(state.data.detail.indicadores.comfort.operatingComfortPercentage)],
              ['Cobertura dos dados', percentage(state.data.detail.indicadores.comfort.coveragePercentage)],
            ].map(([label, value]) => (
              <div key={label} className="xl:px-5">
                <p className="text-xs text-muted">{label}</p>

                <p className="mt-2 text-xl font-semibold text-brand-950">{value}</p>
              </div>
            ))}
          </Card>

          <p className="mt-3 text-xs leading-5 text-muted">
            O conforto confirmado é a parte do horário de funcionamento com leituras válidas dentro da faixa.
            Períodos sem leituras não são classificados como confortáveis ou desconfortáveis; consulte a cobertura.
          </p>

          <Card className="mt-6 p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-brand-950">Histórico de temperatura</h2>

            <p className="mt-1 text-sm text-muted">Faixa de conforto: {state.data.detail.ambiente.conforto_min_c} °C a {state.data.detail.ambiente.conforto_max_c} °C</p>

            <div className="mt-5">
              <TemperatureChart series={state.data.series} min={state.data.detail.ambiente.conforto_min_c}
                max={state.data.detail.ambiente.conforto_max_c} timeZone={state.data.detail.ambiente.fuso_horario} />
            </div>
          </Card>
        </>
      )}
    </section>
  );
}
