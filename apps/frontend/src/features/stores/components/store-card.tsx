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

export function StoreCard({ store }: { store: Store }) {
  const status = statuses[store.status];

  return (
    <article className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted">{store.cliente_nome}</p>
          <h3 className="mt-1 text-lg font-semibold text-brand-950">{store.nome}</h3>
          <p className="mt-1 text-sm text-muted">{store.cidade} · {store.uf}</p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
        <div>
          <p className="text-xs text-muted">Conforto térmico</p>
          <p className="mt-1 text-xl font-semibold text-brand-950">{formatPercentage(store.conforto.percentage)}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Cobertura dos dados</p>
          <p className="mt-1 text-xl font-semibold text-brand-950">{formatPercentage(store.conforto.coveragePercentage)}</p>
        </div>
      </div>

      <p className="mt-5 text-xs text-muted">
        {store.ambientes.length} {store.ambientes.length === 1 ? 'ambiente' : 'ambientes'}
      </p>
    </article>
  );
}
