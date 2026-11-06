import { AppShell } from './components/layout/app-shell';
import { Badge } from './components/ui/badge';
import { Card } from './components/ui/card';

export function App() {
  return (
    <AppShell>
      <div className="mb-8">
        <p className="mb-2 text-sm font-semibold text-brand-700">Celsius 360</p>
        <h1 className="text-3xl font-semibold tracking-tight text-brand-950 sm:text-4xl">
          Monitoramento da rede
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">
          Acompanhe os ambientes e a temperatura dos seus equipamentos em um só lugar.
        </p>
      </div>

      <Card>
        <Badge>Em desenvolvimento</Badge>
        <h2 className="mt-5 text-xl font-semibold text-brand-950">
          O dashboard está sendo preparado
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Nas próximas etapas, você poderá consultar lojas, indicadores de conforto e
          histórico de temperatura por ambiente.
        </p>
      </Card>
    </AppShell>
  );
}
