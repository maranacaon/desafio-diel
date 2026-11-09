import type { Store, StoreStatus } from '../stores-api';

const statuses: Record<StoreStatus, { label: string; className: string }> = {
  online: { label: 'Online', className: 'bg-emerald-50 text-emerald-800' },
  offline: { label: 'Offline', className: 'bg-rose-50 text-rose-800' },
  parcial: { label: 'Parcial', className: 'bg-amber-50 text-amber-800' },
  sem_dados: { label: 'Sem dados', className: 'bg-slate-100 text-slate-700' },
};

function formatPercentage(value: number | null): string {
  return value === null ? 'Sem dados' : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)}%`;
}

function environmentCount(count: number): string {
  return `${count} ${count === 1 ? 'ambiente' : 'ambientes'}`;
}

export function StoreCard({ store, onSelectEnvironment }: { store: Store; onSelectEnvironment: (id: string) => void }) {
  const status = statuses[store.status];
  const summary = (operating: boolean, state: 'fora' | 'desconhecido') =>
    store.ambientes.filter((environment) => environment.thermal.operating === operating && environment.thermal.state === state).length;
  const date = new Intl.DateTimeFormat('pt-BR', { timeZone: store.fuso_horario, dateStyle: 'short', timeStyle: 'short' });
  const stateLabels = { dentro: 'Temperatura dentro do esperado', fora: 'Temperatura fora do esperado', desconhecido: 'Sem leitura recente' };

  return (
    <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-[border-color,box-shadow] duration-200 hover:border-brand-cyan hover:shadow-[0_0_24px_rgba(66,182,205,0.22)] focus-within:border-brand-cyan focus-within:shadow-[0_0_24px_rgba(66,182,205,0.22)] motion-reduce:transition-none">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted">{store.cliente_nome}</p>

          <h3 className="mt-1 break-words text-lg font-semibold text-brand-950">{store.nome}</h3>

          <p className="mt-1 text-xs text-muted">
            {environmentCount(store.ambientes.length)}
          </p>

          <p className="mt-2 text-sm text-muted">{store.cidade} · {store.uf}</p>
        </div>

        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
        <div>
          <p className="text-xs text-muted">Conforto nas leituras válidas</p>

          <p className="mt-1 text-xl font-semibold text-brand-950">{formatPercentage(store.conforto.percentage)}</p>
        </div>

        <div>
          <p className="text-xs text-muted">Cobertura dos dados</p>

          <p className="mt-1 text-xl font-semibold text-brand-950">{formatPercentage(store.conforto.coveragePercentage)}</p>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-xs text-muted">Conforto confirmado</p>

        <p className="mt-1 text-xl font-semibold text-brand-950">{formatPercentage(store.conforto.operatingComfortPercentage)}</p>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <p className="text-xs font-semibold text-ink">Situação térmica dos ambientes</p>

        <div className="mt-3 grid gap-3 text-xs leading-5 text-muted">
          {[{ label: 'Aberto', operating: true }, { label: 'Fechado', operating: false }].map(({ label, operating }) => (
            <div key={label}>
              <p className="font-semibold text-ink">{label}</p>
              <p>{environmentCount(summary(operating, 'fora'))} com temperatura fora do esperado</p>
              <p>{environmentCount(summary(operating, 'desconhecido'))} sem leitura recente</p>
            </div>
          ))}
        </div>
      </div>

      {store.ambientes.length > 0 && (
        <details className="group mt-5 border-t border-slate-100 pt-4">
          <summary className="flex list-none items-center justify-between gap-2 text-sm font-semibold text-brand-700 hover:text-brand-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 [&::-webkit-details-marker]:hidden">
            Ver ambientes
            <span aria-hidden="true" className="text-lg leading-none transition-transform group-open:rotate-180 motion-reduce:transition-none">⌄</span>
          </summary>

          <ul className="mt-3 divide-y divide-slate-100" aria-label={`Ambientes de ${store.nome}`}>
            {store.ambientes.map((environment) => (
              <li key={environment.environmentId} className="py-3 first:pt-0 last:pb-0">
                <button type="button" onClick={() => onSelectEnvironment(environment.environmentId)}
                  className="text-left text-sm font-medium text-brand-700 underline decoration-brand-500/40 underline-offset-2 hover:text-brand-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
                  {environment.nome}
                </button>

                <p className="mt-1 text-xs leading-5 text-muted">
                  {environment.thermal.operating ? 'Aberto' : 'Fechado'} · {stateLabels[environment.thermal.state]}
                </p>

                <p className="mt-1 text-xs leading-5 text-muted">Dispositivo: {statuses[environment.status].label}</p>

                {environment.thermal.lastReadingAt !== null && environment.thermal.lastTemperature !== null && (
                  <p className="mt-1 text-xs leading-5 text-muted">
                    Última leitura: {environment.thermal.lastTemperature.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} °C em{' '}
                    <time dateTime={environment.thermal.lastReadingAt}>{date.format(new Date(environment.thermal.lastReadingAt))}</time>
                    {' '}({store.fuso_horario})
                  </p>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
