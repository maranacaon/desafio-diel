export function App() {
  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <span className="eyebrow">Diel Energia</span>
          <h1>Celsius 360</h1>
        </div>
        <span className="connection-status">
          <span className="status-dot" />
          Ambiente preparado
        </span>
      </header>

      <section className="hero">
        <p className="eyebrow">Monitoramento inteligente</p>
        <h2>Infraestrutura inicial pronta para receber a rede.</h2>
        <p>
          O dashboard será conectado ao pipeline de telemetria nas próximas
          etapas.
        </p>
      </section>
    </main>
  );
}

