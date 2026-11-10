import { BadRequestException, Controller, Get, Param, Query, Req, Sse, UseGuards } from '@nestjs/common';
import { ApiService, PeriodRequest } from './api.service';
import { AuthGuard, AuthRequest } from '../auth/auth.guard';
import { sessionToken } from '../auth/auth.service';
import { ReplayStream } from './replay-stream';

type QueryValues = Record<string, unknown>;

function text(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '' || value.length > 200) {
    throw new BadRequestException(`${name} deve ser um texto não vazio de até 200 caracteres.`);
  }
  return value.trim();
}

function integer(value: unknown, name: string, fallback: number, max: number): number {
  const raw = text(value, name);
  if (raw === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) > max) {
    throw new BadRequestException(`${name} deve ser um inteiro entre 1 e ${max}.`);
  }
  return Number(raw);
}

function choice<T extends string>(value: unknown, name: string, choices: readonly T[], fallback: T): T {
  const raw = text(value, name);
  if (raw === undefined) return fallback;
  const selected = choices.find((item) => item === raw);
  if (!selected) throw new BadRequestException(`${name} deve ser: ${choices.join(', ')}.`);
  return selected;
}

function params(query: QueryValues, allowed: readonly string[]): void {
  const invalid = Object.keys(query).filter((key) => !allowed.includes(key));
  if (invalid.length) throw new BadRequestException(`Parâmetros desconhecidos: ${invalid.join(', ')}.`);
}

function period(query: QueryValues): PeriodRequest {
  const inicio = text(query.inicio, 'inicio');
  const fim = text(query.fim, 'fim');
  if ((inicio === undefined) !== (fim === undefined) || (inicio !== undefined && query.periodo !== undefined)) {
    throw new BadRequestException('Informe inicio e fim juntos, sem combinar com periodo.');
  }

  if (inicio !== undefined && fim !== undefined) {
    const parse = (value: string): Date => {
      const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,3})?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/i.exec(value);
      const date = new Date(value);
      const local = match ? new Date(`${match[1]}Z`) : new Date(NaN);
      if (!match || !Number.isFinite(date.getTime()) || !Number.isFinite(local.getTime()) ||
          local.toISOString().slice(0, 19) !== match[1]) {
        throw new BadRequestException('Datas devem estar em ISO 8601 com fuso explícito.');
      }
      return date;
    };
    const start = parse(inicio);
    const end = parse(fim);
    if (start >= end || end.getTime() - start.getTime() > 30 * 86400000) {
      throw new BadRequestException('Intervalo deve ser positivo e ter no máximo 30 dias.');
    }
    return { start, end };
  }

  return choice(query.periodo, 'periodo', ['dia', 'semana', '30dias'] as const, 'dia');
}

@Controller()
@UseGuards(AuthGuard)
export class ApiController {
  constructor(private readonly service: ApiService, private readonly stream: ReplayStream) {}

  @Sse('reproducao/eventos')
  events(@Req() req: AuthRequest) {
    return this.stream.watch(sessionToken(req.headers.cookie));
  }

  @Get('lojas/resumo')
  summary(@Query() query: QueryValues, @Req() req: AuthRequest) {
    params(query, ['cliente', 'busca', 'periodo', 'inicio', 'fim']);
    return this.service.storesSummary({
      cliente: text(query.cliente, 'cliente'),
      busca: text(query.busca, 'busca'),
      periodo: period(query),
    }, req.user);
  }

  @Get('lojas')
  list(@Query() query: QueryValues, @Req() req: AuthRequest) {
    params(query, ['cliente', 'busca', 'status', 'ordenar', 'ordem', 'pagina', 'limite', 'periodo', 'inicio', 'fim']);
    return this.service.listStores({
      cliente: text(query.cliente, 'cliente'),
      busca: text(query.busca, 'busca'),
      status: choice(query.status, 'status', ['todos', 'online', 'offline', 'sem_dados', 'parcial'] as const, 'todos'),
      ordenar: choice(query.ordenar, 'ordenar', ['nome', 'cidade', 'conforto'] as const, 'nome'),
      ordem: choice(query.ordem, 'ordem', ['asc', 'desc'] as const, 'asc'),
      pagina: integer(query.pagina, 'pagina', 1, 100000),
      limite: integer(query.limite, 'limite', 20, 100),
      periodo: period(query),
    }, req.user);
  }

  @Get('ambientes/:id')
  detail(@Param('id') id: string, @Query() query: QueryValues, @Req() req: AuthRequest) {
    params(query, ['periodo', 'inicio', 'fim']);
    const periodo = period(query);
    return this.service.environment(id, periodo, req.user);
  }

  @Get('ambientes/:id/serie')
  series(@Param('id') id: string, @Query() query: QueryValues, @Req() req: AuthRequest) {
    params(query, ['periodo', 'inicio', 'fim', 'reproducao', 'sequencia']);
    const periodo = period(query);
    const idReproducao = text(query.reproducao, 'reproducao');
    const sequencia = text(query.sequencia, 'sequencia');

    if ((idReproducao === undefined) !== (sequencia === undefined) ||
        (idReproducao !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idReproducao)) ||
        (sequencia !== undefined && (!/^[1-9]\d{0,18}$/.test(sequencia) ||
          BigInt(sequencia) > 9223372036854775807n))) {
      throw new BadRequestException('Informe reproducao e sequencia válidas em conjunto.');
    }

    return this.service.series(
      id,
      periodo,
      req.user,
      idReproducao !== undefined && sequencia !== undefined ? { id: idReproducao, sequence: sequencia } : undefined,
    );
  }
}
