import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StoreCard } from './store-card';
import type { Store } from '../stores-api';

const store: Store = {
  id: 'L1', nome: 'Loja teste', cidade: 'Recife', uf: 'PE', cliente_nome: 'Cliente',
  status: 'parcial', conforto: { percentage: 82.25, coveragePercentage: null },
  ambientes: [{ environmentId: 'A1', nome: 'Sala', status: 'online' }],
};

describe('cartão de loja', () => {
  it('apresenta status, percentual e ausência de dados', () => {
    const markup = renderToStaticMarkup(<StoreCard store={store} onSelectEnvironment={() => {}} />);

    expect(markup).toContain('Loja teste');
    expect(markup).toContain('Parcial');
    expect(markup).toContain('82,3%');
    expect(markup).toContain('Sem dados');
    expect(markup).toContain('1 ambiente');
    expect(markup).toContain('Sala');
  });
});
