import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StoreCard } from './store-card';
import type { Store } from '../stores-api';

const store: Store = {
  id: 'L1', nome: 'Loja teste', cidade: 'Recife', uf: 'PE', cliente_nome: 'Cliente', fuso_horario: 'America/Recife',
  status: 'parcial', conforto: { percentage: 82.25, coveragePercentage: null, operatingComfortPercentage: 41 },
  ambientes: [
    { environmentId: 'A1', nome: 'Sala', status: 'online',
      thermal: { operating: true, state: 'fora', lastReadingAt: '2026-01-12T13:00:00Z', lastTemperature: 26 } },
    { environmentId: 'A2', nome: 'Depósito', status: 'offline',
      thermal: { operating: false, state: 'desconhecido', lastReadingAt: null, lastTemperature: null } },
    { environmentId: 'A3', nome: 'Escritório', status: 'online',
      thermal: { operating: false, state: 'fora', lastReadingAt: '2026-01-12T13:00:00Z', lastTemperature: 28 } },
  ],
};

describe('cartão de loja', () => {
  it('apresenta status, percentual e ausência de dados', () => {
    const markup = renderToStaticMarkup(<StoreCard store={store} onSelectEnvironment={() => {}} />);

    expect(markup).toMatch(/^<article /);
    expect(markup).toContain('hover:border-brand-cyan');
    expect(markup).toContain('focus-within:border-brand-cyan');
    expect(markup).toContain('bg-amber-50');
    expect(markup).toContain('text-amber-800');
    expect(markup).toContain('Loja teste');
    expect(markup).toContain('Parcial');
    expect(markup).toContain('82,3%');
    expect(markup).toContain('41%');
    expect(markup).toContain('Conforto confirmado');
    expect(markup).toContain('Dispositivo: Online');
    expect(markup).toContain('Dispositivo: Offline');
    expect(markup).toContain('Sem dados');
    expect(markup).toContain('3 ambientes');
    expect(markup).toContain('Sala');
    expect(markup).toContain('1 ambiente com temperatura fora do esperado');
    expect(markup).toContain('1 ambiente sem leitura recente');
    expect(markup).toContain('0 ambientes sem leitura recente');
    expect(markup).toContain('Sem leitura recente');
    expect(markup).toContain('Temperatura fora do esperado');
    expect(markup).toContain('Última leitura: 26 °C');
    expect(markup).toContain('<details class=');
    expect(markup).toContain('Ver ambientes');
  });
});
