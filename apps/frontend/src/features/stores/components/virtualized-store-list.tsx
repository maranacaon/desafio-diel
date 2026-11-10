import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/button';
import type { Store } from '../stores-api';
import type { StoresList } from '../use-stores';
import { StoreCard } from './store-card';

const GAP = 16;
const LOAD_AHEAD_ROWS = 3;

function columnsFor(width: number): number {
  if (width >= 1280) return 3;
  if (width >= 768) return 2;
  return 1;
}

function useColumns(): number {
  const [columns, setColumns] = useState(() => columnsFor(window.innerWidth));
  useEffect(() => {
    const update = () => setColumns(columnsFor(window.innerWidth));
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return columns;
}

export function VirtualizedStoreList({ list, onLoadMore, onSelectEnvironment }: {
  list: StoresList;
  onLoadMore: () => void;
  onSelectEnvironment: (id: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const columns = useColumns();
  const { stores, hasMore, loadingMore, moreError } = list;

  // O conteúdo acima da lista pode mudar de altura (resumo, avisos), então a margem é remedida a cada render.
  useLayoutEffect(() => {
    const top = (container.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
    setScrollMargin((current) => Math.abs(current - top) < 1 ? current : top);
  });

  const virtualizer = useWindowVirtualizer({
    count: stores.length,
    estimateSize: () => 260,
    overscan: 4,
    gap: GAP,
    lanes: columns,
    scrollMargin,
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.length > 0 ? items[items.length - 1].index : -1;

  useEffect(() => {
    if (hasMore && !loadingMore && !moreError && lastIndex >= stores.length - columns * LOAD_AHEAD_ROWS) onLoadMore();
  }, [hasMore, loadingMore, moreError, lastIndex, stores.length, columns, onLoadMore]);

  return (
    <>
      <div ref={container} data-testid="stores-list" style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {items.map((item) => {
          const store: Store = stores[item.index];
          return (
            <div
              key={store.id}
              ref={virtualizer.measureElement}
              data-index={item.index}
              style={{
                position: 'absolute', top: 0,
                left: `${(item.lane * 100) / columns}%`,
                width: `${100 / columns}%`,
                paddingRight: item.lane < columns - 1 ? GAP : 0,
                transform: `translateY(${item.start - scrollMargin}px)`,
              }}
            >
              <StoreCard store={store} onSelectEnvironment={onSelectEnvironment} />
            </div>
          );
        })}
      </div>

      <div className="mt-6 flex flex-col items-center gap-3 text-sm text-muted">
        {loadingMore && <p role="status">Carregando mais lojas...</p>}
        {moreError && (
          <>
            <p role="alert" className="text-rose-700">{moreError}</p>
            <Button type="button" onClick={onLoadMore}>Tentar novamente</Button>
          </>
        )}
        {!hasMore && stores.length > 0 && <p>Todas as lojas foram carregadas.</p>}
      </div>
    </>
  );
}
