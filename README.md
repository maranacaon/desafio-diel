# Celsius 360 — Desafio técnico

Implementação incremental de uma plataforma de monitoramento de climatização, baseada no desafio técnico da Diel Energia.

## Status

O projeto conta atualmente com:

- `apps/frontend`: React + Vite + TypeScript;
- `apps/backend`: NestJS + TypeScript;
- workspace npm para executar os dois projetos;
- endpoint inicial `GET /health`;
- fundação visual do frontend com Tailwind CSS, componentes reutilizáveis e identidade Celsius 360;
- modelagem do cadastro e ingestão de telemetria a partir do arquivo JSONL;
- cálculos de status, conforto e agregação disponíveis pelo terminal e por API REST.

## Como executar

Requisitos: Node.js 22+, npm 10+ e Docker.

```bash
cp .env.example .env
```

Edite o `.env` antes de continuar: defina `POSTGRES_PASSWORD` com uma senha local única e use a mesma senha em `DATABASE_URL`. Uma senha hexadecimal aleatória evita caracteres que precisariam ser codificados na URL; por exemplo, gere uma com `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`. Não compartilhe nem versione o `.env`.

```bash
docker compose up -d
npm install
npm run db:migrate
npm run db:seed
npm run auth:senha -- USR-001
npm run telemetry:ingest
npm run dev
```

O PostgreSQL do container é publicado em `127.0.0.1:5433` (e não 5432) para não conflitar com instalações locais do Postgres. Ajuste `POSTGRES_PORT` e `DATABASE_URL` no `.env` se necessário. Use `127.0.0.1` em vez de `localhost` nas URLs de PostgreSQL e Redis, pois `localhost` pode resolver para IPv6. `db:migrate` e `db:seed` são idempotentes.

PostgreSQL e Redis são publicados apenas em `127.0.0.1`, para acesso pelo próprio computador. O Redis não tem autenticação configurada: não exponha sua porta para a rede. O Compose exige `POSTGRES_PASSWORD`, mas alterar essa variável não troca a senha de um banco já inicializado em volume persistente. Nesse caso, mantenha a senha existente em `POSTGRES_PASSWORD` e `DATABASE_URL`, ou altere a senha do usuário no PostgreSQL antes de atualizar ambos os valores; não apague o volume para trocar a senha.

Em outro terminal:

```bash
npm run dev:backend
```

O frontend fica em `http://localhost:5173` e o health check em `http://localhost:3000/health`.

## Frontend

O frontend usa Tailwind CSS compilado pelo Vite e tokens de identidade em `apps/frontend/src/styles.css`. Os logos fornecidos ficam em `apps/frontend/src/assets`; o layout e componentes visuais reutilizáveis ficam em `components/layout` e `components/ui`. O login consulta a API, recupera a sessão ao abrir a aplicação e permite sair. A visão geral consulta as lojas acessíveis ao usuário, com busca, filtros, ordenação e paginação pela API; o conforto e a cobertura exibidos correspondem ao período selecionado. Cada cartão permite abrir o detalhe do ambiente, com gráfico Recharts, faixa de conforto e tabela de leituras agregadas no fuso da loja. Intervalos sem leituras aparecem como lacunas. Status e período usam o relógio histórico da ingestão, não dados ao vivo. Em caso de sessão expirada, a interface retorna ao login. Virtualização, tempo real, componentes shadcn/ui e tema escuro ainda não foram implementados.

Por padrão o frontend acessa a API em `http://localhost:3000`. Para outra URL, defina `VITE_API_BASE_URL` no ambiente do processo Vite antes de iniciá-lo. Use o mesmo hostname no frontend e na API para o cookie `SameSite=Strict`, e configure `FRONTEND_ORIGIN` com a origem exata do frontend. A recuperação de senha pela interface e uma política de privacidade não estão implementadas.

Execute os testes unitários do frontend com `npm run test --workspace=@celsius/frontend`.

## API REST

Execute o backend com `npm run dev:backend` depois de iniciar PostgreSQL e Redis, aplicar as migrations, carregar o cadastro, definir senhas e executar a ingestão. As rotas de dados exigem sessão autenticada e respeitam o perfil do usuário.

### Acesso local

Após `npm run db:seed`, defina uma senha individual para cada usuário de demonstração usando `npm run auth:senha -- <ID>`, por exemplo `USR-001`. O comando exige terminal interativo, pede a senha duas vezes sem exibi-la e não a recebe como argumento. O limite é de 12 a 256 unidades UTF-16 (alguns emojis e caracteres compostos ocupam mais de uma). O banco guarda somente o hash com salt (scrypt); a troca encerra sessões anteriores. O seed não redefine senhas. Os e-mails e IDs dos usuários estão no arquivo de cadastro fornecido; não inclua senhas nele.

`POST /auth/login` recebe JSON com `email` e `senha`, valida a origem configurada em `FRONTEND_ORIGIN` e retorna os dados básicos do usuário com um cookie `HttpOnly`, `SameSite=Strict`, válido por 8 horas. O identificador da sessão é aleatório; o banco guarda apenas seu hash. `GET /auth/sessao` devolve o usuário autenticado. `POST /auth/logout` encerra a sessão e remove o cookie; também exige a origem configurada. O frontend envia requisições com `credentials: 'include'` e precisa usar o mesmo hostname (`localhost`) para frontend e backend para que o cookie funcione.

E-mails são comparados sem diferenciar maiúsculas de minúsculas e devem ser únicos dessa forma. Se uma base existente tiver e-mails duplicados que diferem apenas por capitalização, corrija os cadastros antes de aplicar a migration `006_email_unico.sql`.

`GET /lojas`, `GET /ambientes/:id` e `GET /ambientes/:id/serie` exigem sessão; sem ela retornam 401. Administrador acessa todas as lojas, gestor somente as do seu cliente e gerente somente lojas atribuídas ao seu cliente. Um ambiente fora do escopo retorna 404. `/health` continua público.

Esta configuração é **somente para desenvolvimento local**: ainda não há limitação de tentativas de login, recuperação de senha, limpeza automática de sessões expiradas ou configuração de HTTPS. O cookie usa `Secure` quando `NODE_ENV=production`, mas isso sozinho não torna a aplicação pronta para produção. Não exponha a API na rede.

| Método e rota | Descrição |
| --- | --- |
| `GET /health` | Confirma que o processo HTTP responde; não verifica a saúde das dependências. |
| `GET /lojas` | Lojas, indicadores e ambientes, com filtros, ordenação e paginação. |
| `GET /ambientes/:id` | Cadastro, dispositivo e indicadores de um ambiente. |
| `GET /ambientes/:id/serie` | Série agregada de um ambiente. |

Todas as consultas de dados aceitam `periodo=dia`, `semana` ou `30dias` (padrão `dia`), ou `inicio` e `fim` em ISO 8601 com fuso explícito, sem combinar com `periodo`. O intervalo personalizado é `[inicio, fim)`, com duração máxima de 30 dias e fim até o relógio de ingestão. O campo `periodo` da resposta contém início, fim e referência; status usa a referência mesmo quando o período é anterior.

`GET /lojas` aceita também:

- `cliente`: ID exato do cliente; `busca`: parte do nome da loja, cidade ou cliente, sem distinguir maiúsculas.
- `status`: `online`, `offline`, `sem_dados`, `parcial` ou `todos` (padrão). Loja `online` tem todos os ambientes online; `offline` tem ao menos um offline; `sem_dados` não tem ambientes ou nenhum tem dados; `parcial` combina ambientes online e sem dados.
- `ordenar`: `nome` (padrão), `cidade` ou `conforto`; `ordem`: `asc` (padrão) ou `desc`. Conforto sem dados fica no final.
- `pagina` (padrão 1) e `limite` (padrão 20, máximo 100). A resposta contém `dados` e `paginacao` com `pagina`, `limite`, `total` e `paginas`.

Exemplos:

```text
http://localhost:3000/lojas?cliente=CLI-001&pagina=1&limite=10&ordenar=nome
http://localhost:3000/ambientes/AMB-001?periodo=semana
http://localhost:3000/ambientes/AMB-001/serie?inicio=2026-02-10T00:00:00Z&fim=2026-02-11T00:00:00Z
```

Parâmetros inválidos retornam HTTP 400, ambiente desconhecido retorna 404 e relógio ausente no Redis retorna 503. As séries não incluem pontos para intervalos vazios. O relógio usado vem de `celsius:telemetry:clock` no Redis; o histórico é consultado no PostgreSQL, não no cache. A listagem calcula métricas de todas as lojas candidatas antes de filtrar status e paginar, para manter o resultado correto; essa abordagem ainda precisa de otimização e testes de carga para centenas de lojas.

As limitações de referência histórica descritas em **Indicadores e agregações** também se aplicam à API. Ainda faltam a contagem de ambientes atualmente fora da faixa, SSE/WebSocket e documentação OpenAPI.

## Ingestão de telemetria

Coloque os arquivos de apoio na pasta ignorada `Desafio-Tecnico-Dev-Fullstack-Senior-Diel/dados/` ou ajuste `CADASTRO_PATH` e `TELEMETRIA_PATH` no `.env`. Os caminhos relativos são resolvidos a partir de `apps/backend`. Após subir os serviços, instalar dependências e executar as migrations, `npm run telemetry:ingest` lê o JSONL linha a linha, em ordem, e grava pacotes em lotes. `INGEST_BATCH_SIZE` controla o tamanho do lote (padrão 500) e `INGEST_DELAY_MS` a pausa entre lotes (padrão 0, sem pausa); altere-os no `.env` para observar a reprodução gradualmente. O comando encerra após processar o arquivo.

O timestamp local do pacote corresponde à última amostra e é convertido para UTC com o deslocamento `GMT`. O pacote original é guardado como texto e identificado pelo SHA-256 dos seus bytes UTF-8 (sem a quebra de linha), além de dispositivo e instante. Pacotes idênticos não são inseridos novamente, mas pacotes de conteúdo diferente no mesmo instante são preservados. Falhas de leitura ou validação interrompem o processamento com o número da linha; lotes anteriores permanecem persistidos e o comando pode ser repetido. Um bloqueio no PostgreSQL impede duas ingestões simultâneas.

Cada valor da lista é associado ao seu instante: a última amostra usa o timestamp do pacote e as anteriores são calculadas retrocedendo pelo `samplingTime`. As leituras `-127` e `85 °C` são excluídas da série tratada, mas permanecem no pacote bruto; não há interpolação de lacunas. Para o mesmo dispositivo e instante, prevalece a última **leitura válida** na ordem do arquivo, inclusive quando chega em um pacote atrasado. A gravação bruta e a tratada de cada lote ocorre na mesma transação.

Para preencher a série após atualizar uma instalação existente, execute novamente `npm run db:migrate` e `npm run telemetry:ingest`. A precedência das leituras usa o número da linha: a reexecução idempotente pressupõe o **mesmo arquivo, na mesma ordem**. Arquivos diferentes ou reordenados ainda não têm identificador de origem nem suporte a reprocessamento seguro.

Após cada lote persistido, o Redis recebe a última amostra de cada dispositivo na chave `celsius:telemetry:device:<dev_id>`; timestamps mais antigos não substituem o estado mais recente. Em caso de empate, prevalece a última ocorrência no arquivo. `celsius:telemetry:clock` guarda o timestamp do último pacote processado, inclusive se estiver atrasado. Caso o Redis falhe após a gravação no PostgreSQL, o comando falha: execute-o novamente com o mesmo arquivo para reconstruir o cache sem duplicar os dados. Ao repetir o arquivo, o relógio avança novamente desde o início enquanto os estados dos dispositivos não retrocedem. O cache ainda não calcula status ou descarta leituras espúrias.

Esta etapa reproduz o arquivo diretamente; MQTT e transmissão em tempo real ainda não foram implementados.

Para validar a ingestão:

```bash
npm run test --workspace=@celsius/backend
npm run test:integration
```

O teste de integração precisa de PostgreSQL e Redis ativos e cria um schema e chaves Redis isolados e temporários.

## Indicadores e agregações

Os cálculos em [`metrics.ts`](./apps/backend/src/metrics/metrics.ts) usam o horário de referência informado pelo chamador. Para uma ingestão já concluída, use como referência o horário do último pacote processado, conforme o desafio. Para experimentar com os dados fornecidos:

```bash
npm run metrics -- ambiente AMB-001 2026-02-10T02:59:56Z 2026-02-11T02:59:56Z 2026-02-11T02:59:56Z
npm run metrics -- loja LOJA-RJ-001 2026-02-10T02:59:56Z 2026-02-11T02:59:56Z 2026-02-11T02:59:56Z
```

Os argumentos são tipo, identificador, início, fim e referência, todos os horários em ISO 8601 com fuso explícito. O período é `[início, fim)` e o fim não pode superar a referência. A consulta de ambiente retorna também uma série agregada em JSON; a de loja consolida os ambientes cadastrados.

- **Status:** `sem_dados` se não há pacote até a referência; `online` se o último pacote tem até 15 minutos de idade, inclusive; caso contrário, `offline`. O status do ambiente é o do seu dispositivo. A regra usa o horário de envio do pacote bruto, não se a última temperatura é válida.
- **Conforto:** a faixa mínima e máxima é inclusiva. Cada leitura tratada representa até 60 segundos, ou até a próxima leitura, o que vier primeiro. Apenas as interseções com o horário de funcionamento do ambiente, no fuso da loja, contam. Tempos sem leitura são lacunas: conforto é tempo na faixa dividido pelo tempo coberto, e cobertura é tempo coberto dividido pelo tempo de funcionamento. Sem denominador, o percentual é `null`.
- **Loja:** somamos tempos confortáveis e cobertos de todos os ambientes antes de dividir. A cobertura considera a soma do tempo de funcionamento dos ambientes.
- **Série:** médias, mínimos, máximos e contagem em intervalos UTC de 5 minutos para até um dia, 30 minutos para até uma semana e 2 horas para períodos maiores. Não são criados pontos vazios: consumidores devem identificar intervalos ausentes para exibir lacunas.

**Limitação:** a consulta usa o estado atual do PostgreSQL, não uma fotografia do que já havia chegado em uma reprodução histórica. Durante reingestão, ou ao consultar uma referência anterior à ingestão completa, pacotes recebidos depois da referência e correções de amostras podem influenciar os resultados. Não use esses indicadores como tempo real até implementar controle de progresso e estado histórico por reprodução. A consolidação por loja consulta os ambientes individualmente e ainda não foi testada para centenas de lojas.

## Modelagem de dados

Migrations SQL versionadas em [`apps/backend/src/database/migrations`](./apps/backend/src/database/migrations), aplicadas por um runner simples que registra o histórico em `schema_migrations`.

- **Cadastro** (`clientes`, `lojas`, `ambientes`, `dispositivos`, `usuarios`, `usuario_lojas`): tabelas relacionais com chaves estrangeiras e `CHECK`s (faixa de conforto válida, `admin_diel` sem cliente). O dispositivo é uma tabela própria ligada 1:1 ao ambiente, o que permite trocar o hardware sem alterar o ambiente. Horários de funcionamento ficam em `JSONB`, pois variam por dia da semana.
- **Telemetria bruta** (`telemetria_bruta`): hypertable do TimescaleDB, particionada por dia, com compressão após 7 dias. A coluna `payload_original` preserva o texto recebido; registros anteriores à migration podem ter esse campo nulo. Escrita em lote e compressão são escolhas voltadas à escala, mas a capacidade de 20 GB/dia ainda precisa de testes de carga e planejamento de retenção.
  - Sem chave estrangeira para `dispositivos`: os dados trazem pacotes de um dispositivo não cadastrado (`IOT099`, 481 pacotes) que não podem ser perdidos nem bloquear a ingestão.
  - Chave primária `(dev_id, packet_ts, payload_hash)`: a reingestão é idempotente. Os dados trazem 1.099 pares `(dev_id, timestamp)` repetidos; pacotes idênticos são descartados, e pacotes com mesmo timestamp e conteúdo diferente são preservados para análise.
- **Série tratada** (`leituras_tratadas`): uma amostra válida por dispositivo e instante, com a sequência de origem para desempate e reprocessamento idempotente do mesmo arquivo.
- **Temperatura externa** (`temperatura_externa`): histórico horário por cidade (Open-Meteo).
- **Redis**: cache da última leitura bruta de cada dispositivo; o cálculo de status e sua utilização pela visão da rede ainda serão implementados.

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
