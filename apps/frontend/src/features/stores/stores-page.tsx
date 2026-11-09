import { Button } from '../../components/ui/button';
import { DataNotice } from './components/data-notice';
import { StoreCard } from './components/store-card';
import { StoreFiltersPanel } from './components/store-filters';
import { StoresSummaryBar } from './components/stores-summary';
import { useStores } from './use-stores';
import { useStoresSummary } from './use-stores-summary';

export function StoresPage({ onSessionExpired, onSelectEnvironment, revision }: {
  onSessionExpired: () => void;
  onSelectEnvironment: (id: string) => void;
  revision: number;
}) {
  const { filters, search, setSearch, state, updateFilters, setPage, retry } = useStores(onSessionExpired, revision);
  const summary = useStoresSummary(filters, onSessionExpired, revision);

  return (
    <section aria-labelledby="stores-title">
      <div className="mb-7">
        <p className="mb-2 text-sm font-semibold text-brand-700">Visão geral</p>
        <h1 id="stores-title" className="text-3xl font-semibold tracking-tight text-brand-950 sm:text-4xl">Monitoramento da <span className="text-brand-500">rede</span></h1>
        <div aria-hidden="true" className="mt-3 h-0.5 w-12 rounded-full bg-brand-cyan" />
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">
          Acompanhe o status e o conforto térmico das lojas disponíveis para seu perfil.
        </p>
      </div>

      <StoreFiltersPanel filters={filters} search={search} onSearch={setSearch} onChange={updateFilters} />

      {summary.status === 'ready' && <StoresSummaryBar summary={summary.data} />}

      <div className="mt-8">
        {state.status === 'loading' && <p role="status" className="rounded-2xl bg-white p-6 text-muted">Carregando lojas...</p>}
        {state.status === 'error' && (
          <div className="rounded-2xl border border-rose-100 bg-white p-6">
            <p role="alert" className="mb-4 text-sm text-rose-700">{state.message}</p>
            <Button type="button" onClick={retry}>Tentar novamente</Button>
          </div>
        )}
        {state.status === 'ready' && (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-brand-950">Lojas</h2>
                <p className="mt-1 text-sm text-muted">{state.data.paginacao.total} resultado(s)</p>
              </div>

              <p className="text-xs text-muted">
                Referência da reprodução (UTC):{' '}
                <time dateTime={state.data.periodo.referencia}>
                  {new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(state.data.periodo.referencia))}
                </time>
              </p>
            </div>
            <DataNotice />

            {state.data.dados.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-muted">Nenhuma loja encontrada para os filtros selecionados.</p>
            ) : (
              <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
                {state.data.dados.map((store) => <StoreCard key={store.id} store={store} onSelectEnvironment={onSelectEnvironment} />)}
              </div>
            )}

            {state.data.paginacao.paginas > 1 && (
              <nav aria-label="Paginação das lojas" className="mt-6 flex flex-wrap items-center justify-center gap-4">
                <Button type="button" disabled={filters.pagina <= 1} onClick={() => setPage(filters.pagina - 1)}>Anterior</Button>
                <span className="text-sm text-muted">Página {filters.pagina} de {state.data.paginacao.paginas}</span>
                <Button type="button" disabled={filters.pagina >= state.data.paginacao.paginas} onClick={() => setPage(filters.pagina + 1)}>Próxima</Button>
              </nav>
            )}
          </>
        )}
      </div>
    </section>
  );
}
