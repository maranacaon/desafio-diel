import { ChildProcess, fork } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

let server: ChildProcess | undefined;

test.beforeAll(async () => {
  test.setTimeout(90000);
  const backend = fileURLToPath(new URL('../../backend/', import.meta.url));
  server = fork(resolve(backend, 'src/e2e/server.ts'), [], {
    cwd: backend,
    env: { ...process.env, TS_NODE_PROJECT: resolve(backend, 'tsconfig.json') },
    execArgv: [`--env-file=${resolve(backend, '../../.env')}`, '-r', 'ts-node/register'],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });

  const child = server;
  await new Promise<void>((resolveReady, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('O servidor E2E não iniciou em 60 segundos.'));
    }, 60000);

    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`O servidor E2E encerrou antes de iniciar (código ${code}).`));
    });
    child.once('message', (message) => {
      clearTimeout(timer);
      if (message === 'ready') resolveReady();
      else reject(new Error('Resposta inesperada do servidor E2E.'));
    });
  });
});

test.afterAll(async () => {
  test.setTimeout(45000);
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const child = server;

  await new Promise<void>((resolveClosed, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('O servidor E2E não encerrou em 30 segundos.'));
    }, 30000);

    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolveClosed();
      else reject(new Error(`O servidor E2E encerrou com código ${code}.`));
    });
    child.send('shutdown');
  });
});

test('faz login, filtra lojas e navega pelo histórico do ambiente', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('font-family', /Onest/);
  await expect(page).toHaveTitle('Entrar em Celsius 360');
  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  if (!icon) throw new Error('Ícone da aba não encontrado.');
  const iconResponse = await page.request.get(new URL(icon, page.url()).toString());
  expect(iconResponse.ok()).toBe(true);
  expect(iconResponse.headers()['content-type']).toContain('image/svg+xml');

  await page.getByLabel('E-mail').fill('gestor@example.test');
  await page.getByLabel('Senha').fill('senha-incorreta');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByRole('alert')).toContainText('E-mail ou senha inválidos');

  await page.getByLabel('Senha').fill('senha-e2e-exemplo');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByRole('heading', { name: 'Monitoramento da rede' })).toBeVisible();
  await expect(page).toHaveTitle('Celsius 360');
  await expect(page.getByRole('heading', { name: 'Loja Exemplo' })).toBeVisible();
  await expect(page.getByText('Referência da reprodução (UTC):')).toContainText('12/01/2026, 13:00:00');
  const networkSummary = page.getByRole('region', { name: 'Resumo da rede' });
  await expect(networkSummary).toContainText('Lojas monitoradas');
  await expect(networkSummary).toContainText('Conforto médio da rede');
  const storeCard = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Loja Exemplo' }) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const defaultBorder = await storeCard.evaluate((card) => getComputedStyle(card).borderTopColor);
  const defaultShadow = await storeCard.evaluate((card) => getComputedStyle(card).boxShadow);
  await storeCard.hover();
  await expect.poll(() => storeCard.evaluate((card) => getComputedStyle(card).borderTopColor)).not.toBe(defaultBorder);
  await expect.poll(() => storeCard.evaluate((card) => getComputedStyle(card).boxShadow)).not.toBe(defaultShadow);
  await page.getByRole('heading', { name: 'Monitoramento da rede' }).hover();
  await storeCard.locator('summary').focus();
  await expect.poll(() => storeCard.evaluate((card) => getComputedStyle(card).borderTopColor)).not.toBe(defaultBorder);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(storeCard.getByText('0 ambientes com temperatura fora do esperado')).toHaveCount(2);
  await expect(storeCard.getByText('0 ambientes sem leitura recente')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'Loja Restrita' })).toHaveCount(0);
  expect((await page.request.get('http://127.0.0.1:3197/ambientes/A2')).status()).toBe(404);

  await page.getByLabel('Buscar lojas').fill('inexistente');
  await expect(page.getByText('Nenhuma loja encontrada para os filtros selecionados.')).toBeVisible();
  await page.getByLabel('Buscar lojas').fill('Exemplo');
  await expect(page.getByRole('button', { name: 'Sala Principal' })).toBeHidden();
  await page.getByText('Ver ambientes').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Sala Principal' })).toBeVisible();
  await expect(page.getByText('Dispositivo: Online')).toBeVisible();
  await expect(storeCard.getByText('Conforto confirmado')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Sala Principal' })).toBeHidden();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Monitoramento da rede' })).toBeVisible();
  await expect(page).toHaveTitle('Celsius 360');
  await page.getByText('Ver ambientes').click();
  await page.getByRole('button', { name: 'Sala Principal' }).click();
  await expect(page.getByRole('heading', { name: 'Sala Principal' })).toBeVisible();
  await expect(page.getByText('Dispositivo: D1')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sala Principal' }).getByText('Conforto confirmado', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Histórico de temperatura' })).toBeVisible();
  await expect(page.getByText('Temperatura externa', { exact: true })).toBeVisible();
  const externalPoint = page.locator('circle.recharts-line-dot[fill="#c2410c"]');
  await expect(externalPoint).toHaveCount(1);
  await externalPoint.hover();
  await expect(page.getByText('29 °C')).toBeVisible();
  await page.getByText('Ver leituras em tabela').click();
  const table = page.getByRole('table', { name: 'Temperaturas agregadas por intervalo' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('cell', { name: '23 °C' })).toHaveCount(3);
  await page.getByRole('region', { name: 'Sala Principal' }).getByRole('radio', { name: 'Últimos 7 dias' }).click();
  await expect(page.getByText('A temperatura interna mostra a média das leituras em intervalos de 30 minutos.')).toBeVisible();
  await page.getByText('Ver leituras em tabela').click();
  await expect(table.getByRole('cell', { name: '23 °C' })).toHaveCount(3);

  await page.getByRole('button', { name: 'Voltar para lojas' }).click();
  await expect(page.getByRole('heading', { name: 'Monitoramento da rede' })).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page).toHaveTitle('Entrar em Celsius 360');
  expect((await page.request.get('http://127.0.0.1:3197/lojas')).status()).toBe(401);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page).toHaveTitle('Entrar em Celsius 360');

  await page.getByLabel('E-mail').fill('gestor@example.test');
  await page.getByLabel('Senha').fill('senha-e2e-exemplo');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByRole('heading', { name: 'Monitoramento da rede' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Loja Exemplo' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Resumo da rede' })).toBeVisible();
  await page.context().clearCookies();
  await page.getByRole('radio', { name: 'Últimos 7 dias' }).dispatchEvent('click');
  await expect(page.getByText('Sua sessão expirou. Entre novamente para continuar.')).toBeVisible();
  await expect(page).toHaveTitle('Entrar em Celsius 360');
});

test('o tooltip do gráfico mostra as temperaturas interna e externa sincronizadas', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('E-mail').fill('gestor@example.test');
  await page.getByLabel('Senha').fill('senha-e2e-exemplo');
  await page.getByRole('button', { name: 'Login' }).click();
  await page.getByText('Ver ambientes').click();
  await page.getByRole('button', { name: 'Sala Principal' }).click();
  await expect(page.getByRole('heading', { name: 'Histórico de temperatura' })).toBeVisible();

  const internalPoints = page.locator('circle.recharts-line-dot[fill="#3730a3"]');
  await expect(internalPoints).toHaveCount(2);
  const tooltip = page.locator('.recharts-tooltip-wrapper');

  // Leitura das 09:00 (UTC-3), a mesma hora da temperatura externa: o tooltip traz as duas séries.
  await internalPoints.first().hover();
  await expect(tooltip).toContainText('12/01/2026, 09:00');
  await expect(tooltip).toContainText(/Temperatura média\s*:\s*23 °C/);
  await expect(tooltip).toContainText(/Temperatura externa\s*:\s*29 °C/);

  // Leitura seguinte, sem ponto externo no mesmo horário: o externo não pode acompanhá-la.
  await internalPoints.last().hover();
  await expect(tooltip).toContainText('12/01/2026, 09:55');
  await expect(tooltip).toContainText(/Temperatura média\s*:\s*22 °C/);
  await expect(tooltip).not.toContainText('Temperatura externa');
  await expect(tooltip).not.toContainText('29 °C');

  // Voltar ao primeiro ponto confirma que o tooltip acompanha o cursor, sem ficar preso.
  await internalPoints.first().hover();
  await expect(tooltip).toContainText(/Temperatura externa\s*:\s*29 °C/);
});

test('virtualiza a lista e carrega mais lojas ao rolar', async ({ page }) => {
  const total = 300;
  const requestedPages: number[] = [];
  const store = (index: number) => ({
    id: `L${index}`, nome: `Loja ${String(index).padStart(3, '0')}`, cidade: 'Recife', uf: 'PE',
    cliente_nome: 'Cliente E2E', fuso_horario: 'America/Recife', status: 'online',
    conforto: { percentage: 80, coveragePercentage: 50, operatingComfortPercentage: 40 },
    ambientes: [{ environmentId: `A${index}`, nome: 'Sala', status: 'online',
      thermal: { operating: true, state: 'dentro', lastReadingAt: '2026-01-02T00:00:00Z', lastTemperature: 23 } }],
  });

  await page.route((url) => url.pathname === '/lojas', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const pagina = Number(params.get('pagina'));
    const limite = Number(params.get('limite'));
    requestedPages.push(pagina);
    const dados = Array.from({ length: limite }, (_, offset) => (pagina - 1) * limite + offset + 1)
      .filter((index) => index <= total).map(store);

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': route.request().headers().origin ?? '*',
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify({
        dados,
        paginacao: { pagina, limite, total, paginas: Math.ceil(total / limite) },
        periodo: { inicio: '2026-01-01T00:00:00Z', fim: '2026-01-02T00:00:00Z', referencia: '2026-01-02T00:00:00Z' },
      }),
    });
  });

  await page.goto('/');
  await page.getByLabel('E-mail').fill('gestor@example.test');
  await page.getByLabel('Senha').fill('senha-e2e-exemplo');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByText(`${total} resultado(s)`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Loja 001' })).toBeVisible();

  const cards = page.locator('[data-testid="stores-list"] article');
  expect(await cards.count()).toBeLessThan(total / 4);
  await expect(page.getByRole('heading', { name: 'Loja 300' })).toHaveCount(0);

  // Cada carga traz 50 lojas e aumenta a página, então é preciso continuar rolando até o fim.
  await expect.poll(async () => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    return page.getByText('Todas as lojas foram carregadas.').isVisible();
  }, { timeout: 30000, intervals: [100, 200, 300] }).toBe(true);
  expect(requestedPages.length).toBeGreaterThan(1);
  await expect(page.getByRole('heading', { name: 'Loja 300' })).toBeVisible();
  expect(await cards.count()).toBeLessThan(total / 4);
});

test('atualiza lojas e detalhe ao confirmar novos lotes da reprodução', async ({ page }) => {
  test.setTimeout(45000);
  const advance = async () => {
    if (!server) throw new Error('Servidor E2E indisponível.');
    const child = server;
    await new Promise<void>((resolveAdvance, reject) => {
      const timer = setTimeout(() => {
        child.off('message', onMessage);
        reject(new Error('O lote E2E não foi confirmado a tempo.'));
      }, 10000);
      const onMessage = (message: unknown) => {
        clearTimeout(timer);
        child.off('message', onMessage);
        if (message === 'advanced') resolveAdvance();
        else reject(new Error('Falha ao confirmar o lote E2E.'));
      };
      child.on('message', onMessage);
      child.send('advance');
    });
  };

  await page.goto('/');
  await page.getByLabel('E-mail').fill('gestor@example.test');
  await page.getByLabel('Senha').fill('senha-e2e-exemplo');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByText('Atualizações da reprodução conectadas')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Loja Exemplo' })).toBeVisible();
  await expect(page.getByText('0 ambientes com temperatura fora do esperado')).toHaveCount(2);
  await advance();
  await expect(page.getByText('1 ambiente com temperatura fora do esperado')).toBeVisible({ timeout: 15000 });

  await page.getByText('Ver ambientes').click();
  await page.getByRole('button', { name: 'Sala Principal' }).click();
  await expect(page.getByRole('heading', { name: 'Sala Principal' })).toBeVisible();
  await page.getByText('Ver leituras em tabela').click();
  const table = page.getByRole('table', { name: 'Temperaturas agregadas por intervalo' });
  await expect(table.getByRole('cell', { name: '26 °C' })).toHaveCount(3);
  await advance();
  await expect(table.getByRole('cell', { name: '27 °C' })).toHaveCount(3, { timeout: 15000 });
  await expect(page.getByText('Ver leituras em tabela')).toBeVisible();

  await page.context().setOffline(true);
  try {
    await expect(page.getByText('Atualizações indisponíveis. Tentando reconectar...')).toBeVisible({ timeout: 10000 });
    await advance();
  } finally {
    await page.context().setOffline(false);
  }
  await expect(page.getByText('Atualizações da reprodução conectadas')).toBeVisible({ timeout: 15000 });
  await expect(table.getByRole('cell', { name: '28 °C' })).toHaveCount(3, { timeout: 15000 });
});
