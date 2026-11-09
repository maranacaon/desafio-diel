import { Card } from '../../../components/ui/card';
import { ChipGroup } from '../../../components/ui/chip-group';
import type { Period, Sort, StoreFilters, StoreStatus } from '../stores-api';

interface FiltersProps {
  filters: StoreFilters;
  search: string;
  onSearch: (value: string) => void;
  onChange: (value: Partial<Omit<StoreFilters, 'busca' | 'pagina'>>) => void;
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

function FilterSelect<T extends string>({ label, value, options, onChange }: SelectProps<T>) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
      {label}
      <select value={value} onChange={(event) => {
        const selected = options.find((option) => option.value === event.target.value);
        if (selected) onChange(selected.value);
      }} className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-ink focus:outline-2 focus:outline-brand-500">
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

const statuses: { value: StoreStatus | 'todos'; label: string }[] = [
  { value: 'todos', label: 'Todos' },
  { value: 'online', label: 'Online' },
  { value: 'offline', label: 'Offline' },
  { value: 'parcial', label: 'Parcial' },
  { value: 'sem_dados', label: 'Sem dados' },
];

const periods: { value: Period; label: string }[] = [
  { value: 'dia', label: 'Últimas 24 horas' },
  { value: 'semana', label: 'Últimos 7 dias' },
  { value: '30dias', label: 'Últimos 30 dias' },
];

const sorts: { value: Sort; label: string }[] = [
  { value: 'nome', label: 'Nome' },
  { value: 'cidade', label: 'Cidade' },
  { value: 'conforto', label: 'Conforto nas leituras válidas' },
];

export function StoreFiltersPanel({ filters, search, onSearch, onChange }: FiltersProps) {
  return (
    <Card as="div" padding="compact" className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,2fr)_1fr_1fr]">
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          Buscar lojas
          <input type="search" value={search} maxLength={200} onChange={(event) => onSearch(event.target.value)}
            placeholder="Nome, cidade ou cliente" className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-normal text-ink placeholder:text-slate-400 focus:outline-2 focus:outline-brand-500" />
        </label>

        <FilterSelect label="Ordenar por" value={filters.ordenar} options={sorts} onChange={(ordenar) => onChange({ ordenar })} />

        <FilterSelect label="Ordem" value={filters.ordem} options={[
          { value: 'asc', label: 'Crescente' }, { value: 'desc', label: 'Decrescente' },
        ]} onChange={(ordem) => onChange({ ordem })} />
      </div>

      <div className="grid gap-4 border-t border-slate-100 pt-4 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-xs font-semibold text-muted">Status</p>

          <ChipGroup label="Status" value={filters.status} options={statuses} onChange={(status) => onChange({ status })} />
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold text-muted">Período</p>

          <ChipGroup label="Período" value={filters.periodo} options={periods} onChange={(periodo) => onChange({ periodo })} />
        </div>
      </div>
    </Card>
  );
}
