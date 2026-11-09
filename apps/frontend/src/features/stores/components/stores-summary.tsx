import { Card } from '../../../components/ui/card';
import type { StoresSummary } from '../stores-api';

function formatPercentage(value: number | null): string {
  return value === null ? 'Sem dados' : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)}%`;
}

const dots = { online: 'bg-emerald-500', offline: 'bg-rose-500' };

export function StoresSummaryBar({ summary }: { summary: StoresSummary }) {
  const { lojas } = summary;
  const items: { label: string; value: string; dot?: string }[] = [
    { label: 'Lojas monitoradas', value: String(lojas.total) },
    { label: 'Lojas com todos os ambientes online', value: String(lojas.online), dot: dots.online },
    { label: 'Lojas com ambientes offline', value: String(lojas.offline), dot: dots.offline },
    { label: 'Conforto médio da rede', value: formatPercentage(summary.conforto.percentage) },
  ];

  return (
    <Card as="section" padding="compact" aria-label="Resumo da rede"
      className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-0 xl:divide-x xl:divide-slate-100">
      {items.map((item) => (
        <div key={item.label} className="xl:px-5 xl:first:pl-0 xl:last:pr-0">
          <p className="flex items-center gap-2 text-xs text-muted">
            {item.dot && <span aria-hidden="true" className={`size-2 rounded-full ${item.dot}`} />}
            {item.label}
          </p>

          <p className="mt-2 text-xl font-semibold text-brand-950">{item.value}</p>
        </div>
      ))}
    </Card>
  );
}
