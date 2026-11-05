# Celsius 360 — Desafio técnico

Implementação incremental de uma plataforma de monitoramento de climatização, baseada no desafio técnico da Diel Energia.

## Status

O primeiro marco inicializa o monorepo com:

- `apps/frontend`: React + Vite + TypeScript;
- `apps/backend`: NestJS + TypeScript;
- workspace npm para executar os dois projetos;
- endpoint inicial `GET /health`;
- interface visual inicial preparada para receber o dashboard.

## Como executar

Requisitos: Node.js 22+, npm 10+ e Docker.

```bash
cp .env.example .env
docker compose up -d
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

O PostgreSQL do container é publicado em `localhost:5433` (e não 5432) para não conflitar com instalações locais do Postgres. Ajuste `POSTGRES_PORT` e `DATABASE_URL` no `.env` se necessário. `db:migrate` e `db:seed` são idempotentes.

Em outro terminal:

```bash
npm run dev:backend
```

O frontend fica em `http://localhost:5173` e o health check em `http://localhost:3000/health`.

## Modelagem de dados

Migrations SQL versionadas em [`apps/backend/src/database/migrations`](./apps/backend/src/database/migrations), aplicadas por um runner simples que registra o histórico em `schema_migrations`.

- **Cadastro** (`clientes`, `lojas`, `ambientes`, `dispositivos`, `usuarios`, `usuario_lojas`): tabelas relacionais com chaves estrangeiras e `CHECK`s (faixa de conforto válida, `admin_diel` sem cliente). O dispositivo é uma tabela própria ligada 1:1 ao ambiente, o que permite trocar o hardware sem alterar o ambiente. Horários de funcionamento ficam em `JSONB`, pois variam por dia da semana.
- **Telemetria bruta** (`telemetria_bruta`): hypertable do TimescaleDB, particionada por dia, com compressão após 7 dias. Guarda o pacote como chegou. Dimensiona bem para ~20 GB/dia: escrita em lote, chunks pequenos, compressão colunar e retenção/descarte por chunk.
  - Sem chave estrangeira para `dispositivos`: os dados trazem pacotes de um dispositivo não cadastrado (`IOT099`, 481 pacotes) que não podem ser perdidos nem bloquear a ingestão.
  - Chave primária `(dev_id, packet_ts, payload_hash)`: a reingestão é idempotente. Os dados trazem 1.099 pares `(dev_id, timestamp)` repetidos; pacotes idênticos são descartados, e pacotes com mesmo timestamp e conteúdo diferente são preservados para análise.
- **Série tratada** (`leituras_tratadas`): uma amostra por dispositivo e instante, já sem duplicatas e valores espúrios (há leituras de `-127` e `85`, códigos de erro típicos de sensor).
- **Temperatura externa** (`temperatura_externa`): histórico horário por cidade (Open-Meteo).
- **Redis**: estado atual de cada dispositivo (última leitura e status), usado na visão da rede.

## Arquitetura planejada

```mermaid
flowchart LR
  Sensors[Telemetrias JSONL / MQTT] --> Ingestion[Ingestão NestJS]
  Ingestion --> Raw[(PostgreSQL)]
  Ingestion --> Series[(TimescaleDB)]
  Ingestion --> Cache[(Redis: estado atual)]
  Series --> API[API REST + SSE]
  Cache --> API
  API --> Web[Dashboard React]
  Weather[Open-Meteo] --> Ingestion
```

## Marcos de implementação

1. Inicializar frontend e backend.
2. Adicionar Docker Compose, documentação e infraestrutura local.
3. Modelar cadastro, telemetria bruta e séries temporais.
4. Implementar ingestão idempotente e enriquecimento de dados.
5. Expor histórico, relatórios e atualizações em tempo real.
6. Construir as telas de visão da rede e detalhe do ambiente.
7. Adicionar testes, E2E, logs estruturados e observabilidade.

Cada marco será entregue em um commit separado, com validação executável.

