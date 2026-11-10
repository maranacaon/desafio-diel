# Celsius 360 — Desafio técnico

Implementação de uma versão reduzida da plataforma Celsius 360 (monitoramento de climatização), baseada no desafio técnico da Diel Energia.

## Status

Todas as funcionalidades obrigatórias e desejáveis do desafio estão implementadas, exceto as listadas em "Não implementado" abaixo:

- `apps/frontend`: React + Vite + TypeScript, com as telas de visão da rede e de detalhe do ambiente, na identidade visual da Diel;
- `apps/backend`: NestJS + TypeScript, com ingestão idempotente, tratamento das amostras, API REST autenticada por perfil e SSE;
- modelagem do cadastro, telemetria bruta e série tratada em PostgreSQL/TimescaleDB, com Redis para a última leitura;
- status, conforto e agregações disponíveis por API REST e pelo terminal;
- histórico horário de temperatura externa via Open-Meteo, exibido no gráfico do ambiente;
- atualização do dashboard durante a ingestão, com notificações SSE autenticadas;
- logs estruturados em JSON (ECS) e Elastic APM opcional, com stack local por perfil do Compose;
- orquestração com Docker Compose: banco, Redis, API e frontend sobem com `docker compose up --build`;
- lista de lojas virtualizada (TanStack Virtual), testes unitários, de integração e E2E, e CI no GitHub Actions.

Não implementado: ingestão por MQTT/Kafka (os dados são reproduzidos a partir do arquivo fornecido), alertas de falha com o respectivo teste E2E de recepção, e WebSocket (o tempo real usa SSE). As justificativas estão em "Principais decisões e trade-offs".

Limitações conhecidas estão descritas nas seções de cada tema e resumidas em "Arquitetura".

## Como executar

Requisitos: Docker (execução completa) e, para desenvolvimento local, Node.js 22+ e npm 10+.

```bash
cp .env.example .env
```

Edite o `.env` antes de continuar: defina `POSTGRES_PASSWORD` com uma senha local única e use a mesma senha em `DATABASE_URL`. Uma senha hexadecimal aleatória evita caracteres que precisariam ser codificados na URL; por exemplo, gere uma com `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`. Não compartilhe nem versione o `.env`.

### Tudo em contêineres (um comando)

```bash
docker compose up --build
```

Sobem PostgreSQL/TimescaleDB, Redis, um job `setup`, a API NestJS e o frontend (nginx). O `setup` aplica as migrations, carrega o cadastro, ingere a telemetria **somente se ainda não houver reprodução** e carrega a temperatura externa (se a Open-Meteo estiver inacessível, apenas avisa). A API só inicia depois que o `setup` termina com sucesso, e o frontend depois que a API responde ao health check. A primeira execução leva cerca de 2 minutos, quase toda na ingestão do arquivo de telemetria.

- Frontend: `http://localhost:5173`; API: `http://localhost:3000` (`/health`). Ajuste `FRONTEND_PORT` e `API_PORT` no `.env` se necessário; se mudar a porta da API, defina também `VITE_API_BASE_URL` e `FRONTEND_ORIGIN` de acordo, pois a URL da API é embutida no bundle e o navegador a acessa diretamente.
- Os arquivos de apoio são montados somente leitura de `Desafio-Tecnico-Dev-Fullstack-Senior-Diel/dados/` (pasta ignorada pelo Git).
- Defina a senha de cada usuário de demonstração (comando interativo, a senha não aparece no terminal):

```bash
docker compose run --rm setup node -r ts-node/register src/auth/set-password.ts USR-001
```

- Para reproduzir a telemetria novamente: `docker compose run --rm setup node -r ts-node/register src/telemetry/ingest-cli.ts`.
- Para zerar tudo, incluindo os dados: `docker compose down -v`.

A imagem da API mantém as dependências de desenvolvimento (ts-node) para que o job `setup` execute os scripts TypeScript; separar uma imagem enxuta só para execução é uma otimização possível. A API não define `NODE_ENV=production` porque o cookie de sessão passaria a ser `Secure` e não funcionaria sobre HTTP puro em alguns navegadores; em um deploy real com HTTPS, defina-o.

### Desenvolvimento local

Suba apenas o banco e o Redis e execute a API e o frontend com Node:

```bash
docker compose up -d postgres redis
npm install
npm run db:migrate
npm run db:seed
npm run auth:senha -- USR-001
npm run telemetry:ingest
npm run weather:ingest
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

O frontend usa Tailwind CSS compilado pelo Vite e tokens de identidade em `apps/frontend/src/styles.css`. Os logos fornecidos ficam em `apps/frontend/src/assets`; o layout e componentes visuais reutilizáveis ficam em `components/layout` e `components/ui`. O login consulta a API, recupera a sessão ao abrir a aplicação e permite sair. A visão geral consulta as lojas acessíveis ao usuário, com busca, filtros e ordenação pela API; a lista é virtualizada com TanStack Virtual: só os cartões visíveis (mais uma margem) ficam no DOM e as próximas páginas de 50 lojas são buscadas conforme a rolagem se aproxima do fim, em 1, 2 ou 3 colunas conforme a largura; o conforto e a cobertura exibidos correspondem ao período selecionado. Cada cartão permite abrir o detalhe do ambiente, com gráfico Recharts, faixa de conforto, temperatura externa horária e tabela de leituras internas agregadas no fuso da loja. Intervalos sem leituras aparecem como lacunas. A interface acompanha o avanço da reprodução, mas status e período usam seu relógio histórico, não dados de sensores ao vivo. Em caso de sessão expirada, a interface retorna ao login. Componentes shadcn/ui e tema escuro ainda não foram implementados.

Os componentes de domínio compõem elementos visuais reutilizáveis quando há padrões compartilhados: por exemplo, os cartões de loja usam `Card` para a superfície e `Badge` para o status. A base `Card` permite escolher a semântica e o espaçamento; efeitos específicos continuam no componente de domínio.

Por padrão o frontend acessa a API em `http://localhost:3000`. Para outra URL, defina `VITE_API_BASE_URL` no ambiente do processo Vite antes de iniciá-lo. Use o mesmo hostname no frontend e na API para o cookie `SameSite=Strict`, e configure `FRONTEND_ORIGIN` com a origem exata do frontend. A recuperação de senha pela interface e uma política de privacidade não estão implementadas.

A fonte Onest é carregada pelo Google Fonts; sem acesso ao serviço, a interface usa fontes sans-serif do sistema. O navegador se conecta ao Google para buscar a fonte.

Execute os testes unitários do frontend com `npm run test --workspace=@celsius/frontend`.

### Teste de ponta a ponta

O teste E2E usa Playwright e Chromium para verificar login inválido e válido, autorização por perfil, busca, navegação pelo detalhe e tabela histórica, troca de período, persistência da sessão, saída, atualizações após novos lotes e reconexão, a sincronia do tooltip do gráfico (temperaturas interna e externa) e a virtualização da lista (300 lojas simuladas, com apenas uma fração no DOM e carregamento ao rolar). Ele usa a API NestJS real com dados fictícios em um schema PostgreSQL temporário; os lotes de teste são inseridos nesse schema, sem alterar cadastros ou usuários da aplicação. Ainda não cobre a recepção de alertas, pois essa funcionalidade não foi implementada.

Com o `.env` configurado e o PostgreSQL/TimescaleDB e Redis ativos, execute:

```bash
docker compose up -d postgres redis
npm install
npx playwright install chromium --no-shell
npm run test:e2e
```

O teste inicia sua própria API em `127.0.0.1:3197` e o Vite em `127.0.0.1:5197`; ambas as portas devem estar livres. Ele precisa de permissão para criar e remover schemas no banco configurado em `DATABASE_URL` e da extensão TimescaleDB disponível em `public`. O schema de teste é removido ao encerrar normalmente, inclusive após falhas do teste. Se o processo for interrompido abruptamente, pode ser necessário remover manualmente o schema `test_e2e_*` específico depois de verificá-lo. Os rastros de falhas ficam em `apps/frontend/test-results`, ignorados pelo Git.

## API REST

Execute o backend com `npm run dev:backend` depois de iniciar PostgreSQL e Redis, aplicar as migrations, carregar o cadastro, definir senhas e executar a ingestão. As rotas de dados exigem sessão autenticada e respeitam o perfil do usuário.

O contrato da API está em [`apps/backend/openapi.yaml`](apps/backend/openapi.yaml) (OpenAPI 3.1). Para visualizá-lo, abra o arquivo no [Swagger Editor](https://editor.swagger.io) ou em uma extensão de OpenAPI do VS Code. Os testes de integração validam as respostas reais contra esse contrato, e `openapi.test.ts` garante que as rotas dos controllers e as documentadas sejam as mesmas, então o documento não fica defasado sem quebrar o `npm run test`.

### Acesso local

Após `npm run db:seed`, defina uma senha individual para cada usuário de demonstração usando `npm run auth:senha -- <ID>`, por exemplo `USR-001`. O comando exige terminal interativo, pede a senha duas vezes sem exibi-la e não a recebe como argumento. O limite é de 12 a 256 unidades UTF-16 (alguns emojis e caracteres compostos ocupam mais de uma). O banco guarda somente o hash com salt (scrypt); a troca encerra sessões anteriores. O seed não redefine senhas. Os e-mails e IDs dos usuários estão no arquivo de cadastro fornecido; não inclua senhas nele.

`POST /auth/login` recebe JSON com `email` e `senha`, valida a origem configurada em `FRONTEND_ORIGIN` e retorna os dados básicos do usuário com um cookie `HttpOnly`, `SameSite=Strict`, válido por 8 horas. O identificador da sessão é aleatório; o banco guarda apenas seu hash. `GET /auth/sessao` devolve o usuário autenticado. `POST /auth/logout` encerra a sessão e remove o cookie; também exige a origem configurada. O frontend envia requisições com `credentials: 'include'` e precisa usar o mesmo hostname (`localhost`) para frontend e backend para que o cookie funcione.

E-mails são comparados sem diferenciar maiúsculas de minúsculas e devem ser únicos dessa forma. Se uma base existente tiver e-mails duplicados que diferem apenas por capitalização, corrija os cadastros antes de aplicar a migration `006_email_unico.sql`.

`GET /lojas`, `GET /lojas/resumo`, `GET /ambientes/:id` e `GET /ambientes/:id/serie` exigem sessão; sem ela retornam 401. Administrador acessa todas as lojas, gestor somente as do seu cliente e gerente somente lojas atribuídas ao seu cliente. Um ambiente fora do escopo retorna 404. `/health` continua público.

Esta configuração é **somente para desenvolvimento local**: ainda não há limitação de tentativas de login, recuperação de senha, limpeza automática de sessões expiradas ou configuração de HTTPS. O cookie usa `Secure` quando `NODE_ENV=production`, mas isso sozinho não torna a aplicação pronta para produção. Não exponha a API na rede.

| Método e rota | Descrição |
| --- | --- |
| `GET /health` | Confirma que o processo HTTP responde; não verifica a saúde das dependências. |
| `GET /lojas` | Lojas, indicadores e ambientes, com filtros, ordenação e paginação. |
| `GET /lojas/resumo` | Resumo da rede: total de lojas por status e conforto médio. Aceita `cliente`, `busca`, `periodo`, `inicio` e `fim`; respeita o escopo do perfil. |
| `GET /ambientes/:id` | Cadastro, dispositivo e indicadores de um ambiente. |
| `GET /ambientes/:id/serie` | Série agregada de um ambiente. |

Todas as consultas de dados aceitam `periodo=dia`, `semana` ou `30dias` (padrão `dia`), ou `inicio` e `fim` em ISO 8601 com fuso explícito, sem combinar com `periodo`. O intervalo personalizado é `[inicio, fim)`, com duração máxima de 30 dias e fim até o relógio da reprodução. O campo `periodo` da resposta contém início, fim, referência, ID da `reproducao` e `sequencia` do lote confirmado; status usa a referência mesmo quando o período é anterior.

A rota de série aceita `reproducao` e `sequencia` em conjunto para consultar a mesma fotografia de um detalhe anterior. O frontend envia esses campos junto com o intervalo do detalhe e confere a referência recebida. Sem esses parâmetros, a API seleciona o último lote confirmado da reprodução atual. Uma fotografia identifica o progresso da ingestão, não apenas uma data: o timestamp pode voltar quando chega um pacote atrasado.

`GET /lojas` aceita também:

- `cliente`: ID exato do cliente; `busca`: parte do nome da loja, cidade ou cliente, sem distinguir maiúsculas.
- `status`: `online`, `offline`, `sem_dados`, `parcial` ou `todos` (padrão). Loja `online` tem todos os ambientes online; `offline` tem ao menos um offline; `sem_dados` não tem ambientes ou nenhum tem dados; `parcial` combina ambientes online e sem dados.
- `ordenar`: `nome` (padrão), `cidade` ou `conforto` (percentual entre leituras válidas); `ordem`: `asc` (padrão) ou `desc`. Conforto sem dados fica no final.
- `pagina` (padrão 1) e `limite` (padrão 20, máximo 100). A resposta contém `dados` e `paginacao` com `pagina`, `limite`, `total` e `paginas`.

Exemplos:

```text
http://localhost:3000/lojas?cliente=CLI-001&pagina=1&limite=10&ordenar=nome
http://localhost:3000/ambientes/AMB-001?periodo=semana
http://localhost:3000/ambientes/AMB-001/serie?inicio=2026-02-10T00:00:00Z&fim=2026-02-11T00:00:00Z
```

Parâmetros inválidos retornam HTTP 400, ambiente desconhecido retorna 404 e fotografia indisponível retorna 503. As séries não incluem pontos para intervalos vazios. O PostgreSQL é a fonte de verdade tanto do progresso quanto do histórico; o Redis não é usado para calcular as métricas de conforto. O **status** (online, offline, sem dados) e o último pacote de cada dispositivo vêm do Redis, sem consultar o banco, quando o cache confere com a fotografia da resposta (mesmo `replayId` e mesma `sequencia`, todas as chaves presentes e nenhum pacote posterior à referência). Em qualquer divergência, ou se o Redis estiver fora, a API recalcula a partir do PostgreSQL e registra um aviso, então a resposta é a mesma nos dois caminhos. O filtro de status da listagem usa essa mesma fonte. Para ordenação por nome ou cidade, ordena e pagina as lojas acessíveis antes de calcular as métricas completas da página. Para ordenação por conforto, calcula as métricas de todas as lojas que passaram pelos filtros antes de ordená-las e paginá-las. Em ambos os casos, os ambientes selecionados são calculados numa única consulta ao banco, reutilizando a mesma regra do detalhe.

### Medição de desempenho da rede e do detalhe

Com PostgreSQL/TimescaleDB e Redis ativos e `.env` configurado, `npm run benchmark:stores` cria um schema PostgreSQL isolado com dados sintéticos e inicia uma API temporária autenticada em uma porta local aleatória. Ele mede as quatro consultas HTTP da visão de rede, os indicadores de um ambiente, sua série de 30 dias e o carregamento sequencial de indicadores mais série (como no fluxo do frontend), com uma chamada de aquecimento e três medições por cenário. Por padrão são 200 lojas, três ambientes por loja e 30 dias com uma leitura por hora por ambiente; todos os dispositivos estão online. `BENCH_STORES` (1 a 1000) e `BENCH_SAMPLES` (1 a 20) podem ser definidos no ambiente para variar a massa e o número de medições. O detalhe é medido para o primeiro ambiente da massa. O schema é removido ao término normal, inclusive em caso de erro; uma interrupção abrupta pode deixar um schema `bench_stores_*` que deve ser identificado antes de qualquer limpeza manual.

O benchmark valida o total e tamanho da página, mas usa dados mais esparsos que os sensores reais e não simula usuários simultâneos, SSE, navegador, ingestão concorrente ou variações de hardware e rede. Os tempos são apenas uma referência local, não uma garantia de desempenho em produção.

Na execução mais recente, com a massa padrão, a mediana de três medições após aquecimento foi:

| Cenário | Mediana |
| --- | ---: |
| Nome, último dia | 26 ms |
| Cliente, última semana | 27 ms |
| Status online, último dia | 22 ms |
| Conforto, 30 dias | 453 ms |

Medições históricas em execuções separadas registraram medianas de 3.900 ms, 1.583 ms, 2.263 ms e 3.213 ms, respectivamente, antes das otimizações da visão da rede. Uma medição intermediária de conforto após a primeira otimização foi de 3.652 ms; a consulta em lote reduziu-a para 491 ms. A variação entre execuções locais pode influenciar esses valores.

O cálculo de conforto ainda abrange todas as lojas elegíveis e precisa ser avaliado com dados mais densos e concorrência.

Na mesma execução mais recente, o detalhe do ambiente A1-1 teve estas medianas:

| Cenário | Mediana |
| --- | ---: |
| Indicadores do ambiente | 15 ms |
| Série agregada de 30 dias (720 leituras sintéticas) | 15 ms |
| Carregamento sequencial de indicadores e série | 27 ms |

Esses resultados não justificam, por si só, otimizar a consulta do detalhe. O carregamento combinado mede respostas HTTP sequenciais no servidor local, não renderização do navegador. Os dados sintéticos têm uma leitura por hora, contra amostras mais frequentes no arquivo real; o benchmark também não simula usuários simultâneos, SSE, ingestão concorrente ou variações de hardware e rede. Os tempos são referências locais, não uma garantia de desempenho em produção.

Cada ambiente retornado em `GET /lojas` inclui `thermal`: horário de funcionamento (`operating`), situação térmica (`state`), e data e valor da última leitura válida (`lastReadingAt` e `lastTemperature`). Os cartões contam separadamente os ambientes fora da faixa e com situação desconhecida, em funcionamento e fora do horário.

### Atualizações da reprodução

`GET /reproducao/eventos` é um fluxo SSE que exige o cookie de sessão. A API consulta a fotografia confirmada no PostgreSQL a cada 2 segundos por conexão e envia uma notificação genérica quando ela muda, inclusive no início e após reconexão. O evento não contém dados de lojas ou dispositivos: o frontend busca os dados novamente nas rotas REST, que continuam aplicando as permissões por perfil. A sessão é revalidada em cada consulta; se expirar ou for revogada, o fluxo é encerrado.

O navegador agrupa notificações em intervalos de pelo menos 5 segundos e evita sobrepor requisições da mesma tela, preservando a fotografia exibida enquanto a próxima é carregada. Se a conexão cair, a interface informa a indisponibilidade e tenta reconectar; a notificação inicial após a reconexão recupera o progresso mais recente, sem reproduzir cada evento perdido. Erros de consulta são exibidos e podem ser tentados novamente. O detalhe e sua série continuam vinculados à mesma fotografia.

Para observar as atualizações, configure `INGEST_DELAY_MS` e, se necessário, `INGEST_BATCH_SIZE` no `.env`, inicie frontend e backend e execute `npm run telemetry:ingest`. As atualizações representam a reprodução histórica de um arquivo, não uma conexão com sensores. A implementação consulta o banco por conexão e as notificações indicam que houve progresso global, sem identificar a origem; são necessários testes de carga e uma estratégia de distribuição antes de escalar para muitos usuários ou instâncias.

## Observabilidade

A API emite **logs estruturados** e, de forma opcional, envia traços e erros ao **Elastic APM**.

### Logs estruturados

O backend escreve no stdout uma linha JSON por evento, no padrão [ECS](https://www.elastic.co/guide/en/ecs/current/index.html): `@timestamp`, `log.level`, `message`, `service.name`, `trace.id` e `transaction.id` (quando o APM está ativo), além de `error.type`, `error.message` e `error.stack_trace` nos erros. Cada requisição gera uma linha com `http.request.method`, `url.path`, `http.route`, `http.response.status_code`, `event.duration` (nanossegundos), `user.id` e `user.roles`.

- O nível é `info` para sucesso, `warn` para 4xx, requisições lentas e conexões interrompidas, e `error` para 5xx. O limite de lentidão é `SLOW_REQUEST_MS` (padrão 1000).
- `x-request-id` é aceito do cliente (se tiver até 64 caracteres seguros) ou gerado, devolvido na resposta e registrado em `http.request.id`, para correlacionar a tela com o log.
- Query string, cookies, cabeçalhos e corpo nunca são registrados. O `/health` saudável é omitido.
- `LOG_LEVEL` (`debug`, `info`, `warn`, `error`, `fatal` ou `silent`) controla o volume.

### Elastic APM (opcional)

O agente `elastic-apm-node` só é iniciado quando `ELASTIC_APM_SERVER_URL` está definida; sem ela, nada muda. Ele rastreia as transações HTTP (nomeadas pela rota, como `GET /lojas`), as consultas ao PostgreSQL e os erros 5xx capturados pelo filtro de exceções. Variáveis: `ELASTIC_APM_SERVER_URL`, `ELASTIC_APM_SECRET_TOKEN`, `ELASTIC_APM_SERVICE_NAME` (padrão `celsius-360-api`) e `ELASTIC_APM_ENVIRONMENT`. Cabeçalhos HTTP não são capturados.

Para ver os dados localmente, suba a stack opcional (Elasticsearch, Kibana e APM Server 8.15.5, todos publicados apenas em `127.0.0.1`):

```bash
docker compose --profile observability up -d
```

Depois defina `ELASTIC_APM_SERVER_URL=http://127.0.0.1:8200` no `.env`, reinicie a API, faça algumas requisições e abra o Kibana em `http://127.0.0.1:5601`, em Observability > APM > Services.

A stack roda em modo de demonstração: nó único, segurança do Elasticsearch desativada e 512 MB de heap. Ela usa alguns GB de memória, por isso fica fora do `docker compose up` padrão. Em produção, ative a segurança e use `ELASTIC_APM_SECRET_TOKEN`.

### Decisões e trade-offs

- **Logs em JSON no stdout** seguem o princípio de logs como fluxo de eventos: a coleta (Filebeat, Elastic Agent ou o driver do Docker) fica fora da aplicação, e o `trace.id` permite abrir o log a partir de uma transação no Kibana. Não adicionei uma biblioteca de log (Pino, Winston): o formato é pequeno e testado, e evita uma dependência a mais.
- **O middleware de requisições vive em `main.ts`**, não no módulo, para não gerar ruído nos testes de integração e E2E.
- **Agente opt-in**: o agente instrumenta módulos ao serem carregados, então precisa ser o primeiro import de `main.ts`. Ele fica desativado por padrão para o `docker compose up` e os testes não dependerem da stack Elastic.
- **Não instrumentado**: o frontend (sem APM de navegador) e o fluxo SSE, registrado apenas quando a conexão é encerrada. Os scripts de terminal de ingestão e clima não enviam traços ao APM, mas emitem o mesmo formato ECS, com `service.name` próprio (`celsius-360-ingest` e `celsius-360-weather`) e, na ingestão, um evento por lote (`event.action`, `celsius.batch`, `celsius.packets`, `celsius.processed`).
- Os demais scripts utilitários (migração, seed, métricas, retenção, benchmark) continuam imprimindo texto simples, pois sua saída é feita para leitura no terminal.

## Ingestão de telemetria

Coloque os arquivos de apoio na pasta ignorada `Desafio-Tecnico-Dev-Fullstack-Senior-Diel/dados/` ou ajuste `CADASTRO_PATH` e `TELEMETRIA_PATH` no `.env`. Os caminhos relativos são resolvidos a partir de `apps/backend`. Após subir os serviços, instalar dependências e executar as migrations, `npm run telemetry:ingest` lê o JSONL linha a linha, em ordem, e grava pacotes em lotes. `INGEST_BATCH_SIZE` controla o tamanho do lote (padrão 500) e `INGEST_DELAY_MS` a pausa entre lotes (padrão 0, sem pausa); altere-os no `.env` para observar a reprodução gradualmente. O comando encerra após processar o arquivo.

O timestamp local do pacote corresponde à última amostra e é convertido para UTC com o deslocamento `GMT`. O pacote original é guardado como texto e identificado pelo SHA-256 dos seus bytes UTF-8 (sem a quebra de linha), além de dispositivo e instante. Pacotes idênticos não são inseridos novamente, mas pacotes de conteúdo diferente no mesmo instante são preservados. Falhas de leitura ou validação interrompem o processamento com o número da linha; lotes anteriores permanecem persistidos e o comando pode ser repetido. Um bloqueio no PostgreSQL impede duas ingestões simultâneas.

Cada valor da lista é associado ao seu instante: a última amostra usa o timestamp do pacote e as anteriores são calculadas retrocedendo pelo `samplingTime`. As leituras `-127` e `85 °C` são excluídas da série tratada, mas permanecem no pacote bruto; não há interpolação de lacunas. Para o mesmo dispositivo e instante, prevalece a última **leitura válida** na ordem do arquivo, inclusive quando chega em um pacote atrasado. A gravação bruta e a tratada de cada lote ocorre na mesma transação.

Após atualizar uma instalação existente, execute `npm run db:migrate`. A migration de fontes é aditiva e mantém as reproduções anteriores consultáveis, sem associá-las automaticamente a arquivos cuja identidade não foi registrada. Não é necessário reingerir para manter essas fotografias. Em uma instalação sem nenhuma reprodução, a API responde 503 até o primeiro lote ser confirmado.

### Temperatura externa

Depois de executar a ingestão de telemetria, carregue o histórico com `npm run weather:ingest`. O comando usa a primeira e a última amostra tratada da fonte da reprodução atual para definir o intervalo em UTC e consulta a API histórica da [Open-Meteo](https://open-meteo.com/en/docs/historical-weather-api) para cada cidade/UF cadastrada. Quando há mais de uma loja na cidade, usa a média de suas coordenadas. Não é necessária chave de API para este uso de demonstração.

Todas as respostas são validadas antes de gravar; se alguma consulta falhar, a transação não atualiza o histórico. Valores horários nulos são omitidos, e reexecutar o comando atualiza os registros existentes pela chave cidade, UF e instante. A migration `009_temperatura_externa_uf.sql` amplia a tabela inicial e só infere a UF de registros antigos quando há uma correspondência não ambígua.

O detalhe do ambiente inclui a série externa no endpoint `GET /ambientes/:id/serie`, junto da série interna. O gráfico exibe as temperaturas externas horárias como uma linha separada e atribui os dados à Open-Meteo. A série meteorológica é histórica estimada para a localização da loja; não representa uma medição feita por um sensor externo no local. Se o histórico não tiver sido carregado ou não houver dados para um período, a tela informa a indisponibilidade sem bloquear as leituras internas.

Cada execução cria uma reprodução identificada separadamente, mas arquivos idênticos compartilham os pacotes e versões materializados na primeira execução com essa identidade. A identidade usa SHA-256 dos bytes completos, incluindo a ordem e as quebras de linha, e uma versão das regras de processamento. Antes de iniciar a reprodução, o arquivo é copiado para um diretório temporário exclusivo e a identidade é calculada a partir dessa cópia; a leitura usa a mesma cópia. Portanto, é necessário espaço temporário igual ao tamanho do arquivo. O diretório é removido ao final; após interrupção abrupta do processo, pode ser necessário remover manualmente o diretório `celsius-telemetry-*` correspondente no diretório temporário do sistema.

Pacotes repetidos são preservados na ordem do arquivo, e a maior sequência de leitura válida prevalece. Dados, versões e progresso do lote são confirmados na mesma transação. Uma fonte incompleta pode ser retomada por uma nova reprodução do mesmo arquivo, sem duplicar os lotes já materializados. Se as regras de interpretação dos pacotes mudarem, `PROCESSING_VERSION` em [`ingest.ts`](./apps/backend/src/telemetry/ingest.ts) deve ser incrementada para impedir o reaproveitamento de versões incompatíveis. Após erro ou interrupção, o último lote confirmado continua consultável; reiniciar o comando cria uma nova reprodução, inicialmente indisponível até confirmar seu primeiro lote.

As tabelas legadas de pacotes brutos e leituras consolidadas continuam preservadas; sua precedência entre execuções pressupõe o mesmo arquivo na mesma ordem e não é usada pela API. A primeira reprodução de um arquivo armazena as versões; as seguintes compartilham esses dados, mas ainda registram seus próprios lotes. Arquivos diferentes e reproduções antigas continuam ocupando espaço; não há limpeza automática.

### Retenção manual de reproduções

Os comandos abaixo listam reproduções, verificam o que seria removido e, somente com confirmação explícita, removem os IDs informados:

```bash
npm run telemetry:retention -- listar
npm run telemetry:retention -- verificar <ID-DA-REPRODUCAO>
npm run telemetry:retention -- remover --confirmar <ID-DA-REPRODUCAO>
```

É possível informar mais de um ID separado por espaços. A verificação mostra os IDs e quantidades de lotes, pacotes e leituras que seriam removidos, sem alterar dados. A remoção é irreversível; revise os IDs e faça backup quando necessário. A reprodução atual nunca pode ser removida. A reprodução que mantém uma fonte compartilhada também não pode ser removida enquanto outra reprodução depender dela, a menos que todas as dependentes sejam incluídas na mesma operação. Reproduções antigas sem identidade registrada continuam independentes.

A limpeza não acontece durante a ingestão e aguarda as consultas da API e do comando de métricas em andamento. Uma fotografia removida entre as chamadas de detalhe e série retorna indisponibilidade, e a interface orienta a atualizar. Integrações que consultem diretamente as tabelas devem usar o mesmo bloqueio de leitura em [`replay-lock.ts`](./apps/backend/src/telemetry/replay-lock.ts). A exclusão libera espaço para reutilização pelo PostgreSQL, mas não garante redução imediata dos arquivos no disco; não execute `VACUUM FULL` automaticamente.

Após cada lote persistido, o Redis recebe a última amostra por dispositivo em `celsius:telemetry:device:<dev_id>`; timestamps mais antigos não substituem o estado mais recente dentro da mesma reprodução, e em caso de empate prevalece a última ocorrência. Cada estado inclui `replayId`; `celsius:telemetry:replay`, `:sequence` e `:clock` identificam o lote atualizado no cache. Dispositivos ainda não encontrados na nova reprodução podem manter chaves antigas: a API confere o ID e a sequência antes de usar o cache e, se não conferirem, consulta o PostgreSQL. Se o Redis falhar após o commit, a ingestão falha, mas a fotografia confirmada no PostgreSQL permanece válida e o cache pode estar desatualizado. Reexecute a ingestão para reconstruí-lo. O cache não descarta leituras espúrias.

Esta etapa reproduz o arquivo diretamente; MQTT e ingestão de sensores em tempo real ainda não foram implementados. O SSE acompanha o progresso confirmado dessa reprodução.

Para validar a ingestão:

```bash
npm run test --workspace=@celsius/backend
npm run test:integration
```

O teste de integração precisa de PostgreSQL e Redis ativos e cria um schema e chaves Redis isolados e temporários.

## Indicadores e agregações

Os cálculos em [`metrics.ts`](./apps/backend/src/metrics/metrics.ts) usam uma fotografia formada por reprodução, sequência confirmada e horário do último pacote do lote. Para experimentar com a ingestão concluída dos dados fornecidos:

```bash
npm run metrics -- ambiente AMB-001 2026-02-10T02:59:56Z 2026-02-11T02:59:56Z 2026-02-11T02:59:56Z
npm run metrics -- loja LOJA-RJ-001 2026-02-10T02:59:56Z 2026-02-11T02:59:56Z 2026-02-11T02:59:56Z
```

Os argumentos são tipo, identificador, início, fim e referência, todos os horários em ISO 8601 com fuso explícito. A referência informada deve coincidir com a do último lote da reprodução atual. O período é `[início, fim)` e o fim não pode superar a referência. A consulta de ambiente retorna também uma série agregada em JSON; a de loja consolida os ambientes cadastrados.

- **Status:** `sem_dados` se não há pacote até a referência; `online` se o último pacote tem até 15 minutos de idade, inclusive; caso contrário, `offline`. O status do ambiente é o do seu dispositivo. A regra usa o horário de envio do pacote bruto, não se a última temperatura é válida.
- **Situação térmica atual:** usa a última leitura válida conhecida na fotografia, anterior ou igual à referência. Uma leitura de até 12 minutos, inclusive, é comparada com os limites inclusivos da faixa: `dentro` ou `fora`; sem leitura ou com leitura mais antiga, a situação é `desconhecido`. A última leitura e seu horário continuam disponíveis mesmo desatualizados. Leituras espúrias não são usadas. Pacotes e correções posteriores à sequência da fotografia não são considerados.
- **Horário atual:** o ambiente está em funcionamento quando a referência pertence ao intervalo cadastrado, incluindo o início e excluindo o fim, no fuso da loja. Horários que atravessam a meia-noite são considerados; sem horário cadastrado no dia, o ambiente é considerado fora do horário. A situação térmica é exibida em ambos os casos. Ela não indica se o ar-condicionado está ligado.
- **Conforto:** a faixa mínima e máxima é inclusiva. Cada leitura tratada representa até 60 segundos, ou até a próxima leitura, o que vier primeiro. Apenas as interseções com o horário de funcionamento do ambiente, no fuso da loja, contam. Tempos sem leitura são lacunas: `percentage` é tempo na faixa dividido pelo tempo coberto; `coveragePercentage` é tempo coberto dividido pelo tempo de funcionamento; e `operatingComfortPercentage` é tempo na faixa dividido pelo tempo de funcionamento. Este último mostra a parcela comprovadamente confortável, sem afirmar que as lacunas são desconfortáveis. Sem tempo de funcionamento, os percentuais são `null`; sem tempo coberto, conforto nas leituras e parcela comprovadamente confortável são `null`, e a cobertura é zero se houver funcionamento.
- **Loja:** somamos tempos confortáveis e cobertos de todos os ambientes antes de dividir. A cobertura considera a soma do tempo de funcionamento dos ambientes.
- **Série:** médias, mínimos, máximos e contagem em intervalos UTC de 5 minutos para até um dia, 30 minutos para até uma semana e 2 horas para períodos maiores. Não são criados pontos vazios: consumidores devem identificar intervalos ausentes para exibir lacunas.

As consultas incluem somente pacotes e versões até a sequência da fotografia selecionada; um período anterior continua refletindo o que já era conhecido nessa fotografia, não o estado conhecido naquela data. O progresso é publicado por lote, não por linha individual. O cadastro não é versionado: alterações de loja, dispositivo, horários ou limites também afetam consultas de fotografias antigas. A listagem consulta os ambientes em lote; o comando de métricas por loja ainda os consulta individualmente. Consulte as limitações da medição da visão da rede acima.

Para orientar o limite de 12 minutos, foi feita uma análise do JSONL fornecido, em ordem de chegada, com lotes de 500 pacotes e referência igual ao timestamp do último pacote de cada lote. Para cada fotografia foram selecionadas, por dispositivo cadastrado, as leituras válidas conhecidas até a sequência do lote e até a referência. Nas 362 fotografias e 25 dispositivos (9.050 combinações, independentemente do horário de funcionamento), o percentual de leituras ausentes ou mais antigas que o limite foi: 60 segundos: 75,55%; 180 segundos: 47,62%; 360 segundos: 0,44%; 720 segundos: 0,27%; 900 segundos: 0,27%. A análise inclui o início da reprodução e pacotes atrasados; não mede a precisão da temperatura nem garante os mesmos resultados com outro arquivo ou tamanho de lote. Os 12 minutos são uma escolha para esta demonstração, não uma norma.

## Modelagem de dados

Migrations SQL versionadas em [`apps/backend/src/database/migrations`](./apps/backend/src/database/migrations), aplicadas por um runner simples que registra o histórico em `schema_migrations`.

- **Cadastro** (`clientes`, `lojas`, `ambientes`, `dispositivos`, `usuarios`, `usuario_lojas`): tabelas relacionais com chaves estrangeiras e `CHECK`s (faixa de conforto válida, `admin_diel` sem cliente). O dispositivo é uma tabela própria ligada 1:1 ao ambiente, o que permite trocar o hardware sem alterar o ambiente. Horários de funcionamento ficam em `JSONB`, pois variam por dia da semana.
- **Telemetria bruta** (`telemetria_bruta`): hypertable do TimescaleDB, particionada por dia, com compressão após 7 dias. A coluna `payload_original` preserva o texto recebido; registros anteriores à migration podem ter esse campo nulo. Escrita em lote e compressão são escolhas voltadas à escala, mas a capacidade de 20 GB/dia ainda precisa de testes de carga e planejamento de retenção.
  - Sem chave estrangeira para `dispositivos`: os dados trazem pacotes de um dispositivo não cadastrado (`IOT099`, 481 pacotes) que não podem ser perdidos nem bloquear a ingestão.
  - Chave primária `(dev_id, packet_ts, payload_hash)`: a reingestão é idempotente. Os dados trazem 1.099 pares `(dev_id, timestamp)` repetidos; pacotes idênticos são descartados, e pacotes com mesmo timestamp e conteúdo diferente são preservados para análise.
- **Série tratada** (`leituras_tratadas`): uma amostra válida por dispositivo e instante, com a sequência de origem para desempate e reprocessamento idempotente do mesmo arquivo.
- **Reprodução** (`reproducoes`, `reproducao_atual`, `reproducao_lotes`, `reproducao_pacotes`, `reproducao_leituras`): progresso por execução e eventos compartilhados por identidade de arquivo, inclusive versões substituídas e pacotes repetidos. As tabelas são relacionais, sem compressão ou retenção automática; não foram dimensionadas para produção.
- **Temperatura externa** (`temperatura_externa`): histórico horário por cidade (Open-Meteo).
- **Redis**: cache da última leitura bruta de cada dispositivo, gravado a cada lote. A API o lê para o status e o último pacote dos dispositivos (com fallback ao PostgreSQL); o conforto continua calculado no PostgreSQL.

## Arquitetura

```mermaid
flowchart LR
  File[telemetrias.jsonl + cadastro.json] --> Setup[Job setup: migrations, seed, ingestão]
  Weather[Open-Meteo] --> Setup
  Setup --> PG[(PostgreSQL + TimescaleDB<br/>cadastro, telemetria bruta,<br/>série tratada, reprodução)]
  Setup --> Redis[(Redis<br/>última leitura por dispositivo)]
  PG --> API[API NestJS<br/>REST + SSE]
  Redis -->|status e último pacote| API
  API --> Web[Frontend React<br/>nginx]
  API -.logs ECS / APM opcional.-> Elastic[(Elastic APM)]
```

Tudo sobe com `docker compose up --build`: `postgres`, `redis`, `setup` (job de uso único), `api` e `frontend`. A stack Elastic é opcional (`--profile observability`).

### Principais decisões e trade-offs

- **Fonte dos dados: arquivo, não broker.** O desafio entrega um JSONL "como chegou ao broker MQTT". A ingestão lê o arquivo em lotes, em ordem, simulando a chegada contínua (`INGEST_DELAY_MS` permite acompanhar). MQTT/Kafka fariam sentido com sensores reais, mas acrescentariam um serviço sem benefício para este conjunto de dados. A camada de ingestão (`ingest.ts`) recebe pacotes e é independente da origem, então trocar o leitor de arquivo por um consumidor de broker não mexe no restante.
- **PostgreSQL + TimescaleDB para tudo.** Cadastro (relacional, com integridade) e telemetria (série temporal, com hypertable, compressão e escrita em lote) ficam no mesmo servidor, mas em tabelas com naturezas diferentes. Reduz a operação para um desafio de uma pessoa. Para 20 GB/dia seria necessário testar carga, definir retenção e provavelmente separar o armazenamento bruto (por exemplo, objeto/colunar) do banco de consulta; essa capacidade **não foi medida** aqui.
- **Dado cru preservado, série tratada derivada.** O pacote original é guardado (`payload_original`) e a série tratada descarta leituras espúrias (-127 e 85 °C) e resolve duplicatas e pacotes atrasados. A reingestão é idempotente por chave `(dev_id, packet_ts, payload_hash)`.
- **Consistência acima de cache.** O conforto é calculado a partir do PostgreSQL, em uma fotografia (reprodução + sequência confirmada). O Redis guarda a última leitura de cada dispositivo e a API o usa para o status e o último pacote, mas **só quando o cache confere com a fotografia** (mesma reprodução e sequência, chaves completas, nenhum pacote posterior à referência); caso contrário, ou com o Redis fora do ar, recalcula no PostgreSQL. Assim o cache acelera a visão da rede sem poder mostrar um estado diferente do banco. O cálculo de conforto não passa pelo Redis, e o PostgreSQL ainda calcula o último pacote nas consultas de métricas; remover esse cálculo redundante é uma otimização futura.
- **Tempo real com SSE, não WebSocket.** O fluxo é unidirecional (servidor para o navegador), funciona sobre HTTP com o cookie de sessão e reconecta sozinho. A notificação é genérica e o frontend busca os dados novamente pelas rotas REST, que aplicam as permissões por perfil. O navegador agrupa as notificações em intervalos de pelo menos 5 segundos. Cada conexão consulta o banco a cada 2 s: para muitos usuários seria preciso compartilhar essa consulta entre conexões.
- **"Agora" é o relógio da reprodução**, o horário do último pacote processado, como pede o desafio. Por isso status e períodos não dependem do relógio real.
- **Visão da rede para centenas de lojas.** Filtros e ordenação acontecem na API, que pagina o resultado (máximo de 100 por página), e a faixa "Resumo da rede" é uma consulta própria. O frontend **virtualiza a lista** com TanStack Virtual: mantém no DOM só os cartões visíveis, com altura medida dinamicamente (o cartão expande) e carregamento incremental de 50 lojas por vez. Num refresh ao vivo, recarrega as páginas já carregadas sem esconder a lista. O custo é não haver "ir para a página N"; o teste E2E gera 300 lojas e confere que só uma fração vai ao DOM.
- **Multi-tenant na API.** O perfil do usuário (administrador, gestor de cliente, gerente de lojas) filtra o que cada rota devolve; o frontend não decide permissões.
- **Qualidade.** Testes unitários, de integração (PostgreSQL e Redis reais, em schema temporário) e E2E com Playwright; logs estruturados ECS e APM opcional (veja "Observabilidade"). O GitHub Actions ([ci.yml](.github/workflows/ci.yml)) roda build, testes unitários, de integração e E2E a cada push na `main` e a cada pull request, com PostgreSQL/TimescaleDB e Redis como serviços.
- **Limitações assumidas.** Ver os avisos de segurança da seção "Acesso local" (sem limite de tentativas de login nem HTTPS) e as ressalvas de escala nas seções de ingestão e modelagem.
