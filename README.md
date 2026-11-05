# Celsius 360 — Desafio técnico

Implementação incremental de uma plataforma de monitoramento de climatização, baseada no desafio técnico da Diel Energia.

## Status

O primeiro marco inicializa o monorepo com:

- `apps/frontend`: React + Vite + TypeScript;
- `apps/backend`: NestJS + TypeScript;
- workspace npm para executar os dois projetos;
- endpoint inicial `GET /health`;
- interface visual inicial preparada para receber o dashboard.

Os arquivos de apoio do desafio (PDF, `cadastro.json` e `telemetrias.jsonl`) ficam fora do repositório, em `Desafio-Tecnico-Dev-Fullstack-Senior-Diel/`, e são ignorados pelo Git.

## Como executar

Requisitos: Node.js 22+, npm 10+ e Docker.

```bash
npm install
npm run dev
```

Em outro terminal:

```bash
npm run dev:backend
```

O frontend fica em `http://localhost:5173` e o health check em `http://localhost:3000/health`.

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

