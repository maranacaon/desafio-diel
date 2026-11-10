import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { aggregateSeries, combineComfort, DeviceStatus, deviceStatus, environmentsMetrics } from '../metrics/metrics';
import { DATABASE } from './tokens';
import { DeviceStateCache } from './device-state';
import { AuthUser } from '../auth/auth.service';
import { replaySnapshot, ReplaySnapshot } from '../telemetry/replay';
import { withReplayRead } from '../telemetry/replay-lock';

type Period = 'dia' | 'semana' | '30dias';
export type PeriodRequest = Period | { start: Date; end: Date };
type StoreStatus = DeviceStatus | 'parcial';

interface SummaryOptions {
  cliente?: string;
  busca?: string;
  periodo: PeriodRequest;
}

interface StoreOptions extends SummaryOptions {
  status: 'todos' | StoreStatus;
  ordenar: 'nome' | 'cidade' | 'conforto';
  ordem: 'asc' | 'desc';
  pagina: number;
  limite: number;
}

interface StoreRow {
  id: string;
  nome: string;
  cidade: string;
  uf: string;
  cliente_id: string;
  cliente_nome: string;
  latitude: number;
  longitude: number;
  fuso_horario: string;
  horario_funcionamento: unknown;
}

function storeStatus(statuses: DeviceStatus[]): StoreStatus {
  if (!statuses.length || statuses.every((item) => item === 'sem_dados')) return 'sem_dados';
  if (statuses.every((item) => item === 'online')) return 'online';
  if (statuses.some((item) => item === 'offline')) return 'offline';
  return 'parcial';
}

@Injectable()
export class ApiService {
  constructor(
    @Inject(DATABASE) private readonly pool: Pool,
    private readonly deviceState: DeviceStateCache,
  ) {}

  private async period(client: PoolClient, periodo: PeriodRequest, requested?: { id: string; sequence: string }) {
    const snapshot = await replaySnapshot(client, requested);

    if (!snapshot) throw new ServiceUnavailableException(
      requested ? 'Fotografia indisponível ou removida. Atualize os dados.' : 'Fotografia da ingestão indisponível. Execute a ingestão de telemetria.',
    );

    const end = snapshot.now;

    if (typeof periodo !== 'string') {
      if (periodo.end > end) throw new BadRequestException('O fim do período não pode superar o relógio da ingestão.');
      return { start: periodo.start, end: periodo.end, snapshot };
    }

    const days = periodo === 'dia' ? 1 : periodo === 'semana' ? 7 : 30;
    return { start: new Date(end.getTime() - days * 86400000), end, snapshot };
  }

  // O status e o último pacote vêm do Redis quando o cache confere com a fotografia;
  // conforto e demais indicadores continuam calculados no PostgreSQL.
  private async metricsFor(client: PoolClient, ids: string[], start: Date, end: Date, snapshot: ReplaySnapshot) {
    const metrics = await environmentsMetrics(client, ids, start, end, snapshot);
    const cached = await this.deviceState.lastPackets(
      snapshot, metrics.flatMap((environment) => environment.deviceId === null ? [] : [environment.deviceId]),
    );
    if (!cached) return metrics;

    return metrics.map((environment) => {
      const lastPacket = environment.deviceId === null ? null : cached.get(environment.deviceId) ?? null;
      return { ...environment, status: deviceStatus(lastPacket, snapshot.now), lastPacketAt: lastPacket?.toISOString() ?? null };
    });
  }

  async listStores(options: StoreOptions, user: AuthUser) {
    return withReplayRead(this.pool, (client) => this.listStoresWithClient(client, options, user));
  }

  async storesSummary(options: SummaryOptions, user: AuthUser) {
    return withReplayRead(this.pool, (client) => this.storesSummaryWithClient(client, options, user));
  }

  private async storesSummaryWithClient(client: PoolClient, options: SummaryOptions, user: AuthUser) {
    const { start, end, snapshot } = await this.period(client, options.periodo);
    const stores = await this.visibleStores(client, options, user);
    const environments = stores.length
      ? await client.query<{ id: string; loja_id: string }>(
        'SELECT id, loja_id FROM ambientes WHERE loja_id = ANY($1::text[]) ORDER BY id',
        [stores.map((row) => row.id)],
      )
      : { rows: [] };
    const metrics = await this.metricsFor(client, environments.rows.map((row) => row.id), start, end, snapshot);
    const storeByEnvironment = new Map(environments.rows.map((row) => [row.id, row.loja_id]));
    const statusesByStore = new Map<string, DeviceStatus[]>();
    for (const environment of metrics) {
      const storeId = storeByEnvironment.get(environment.environmentId);
      if (storeId === undefined) throw new Error(`Loja do ambiente indisponível: ${environment.environmentId}`);
      statusesByStore.set(storeId, [...(statusesByStore.get(storeId) ?? []), environment.status]);
    }

    const lojas = { total: stores.length, online: 0, offline: 0, parcial: 0, sem_dados: 0 };
    for (const store of stores) lojas[storeStatus(statusesByStore.get(store.id) ?? [])] += 1;

    return {
      lojas,
      ambientes: { total: environments.rows.length },
      conforto: combineComfort(metrics.map((environment) => environment.comfort)),
      periodo: {
        inicio: start.toISOString(),
        fim: end.toISOString(),
        referencia: snapshot.now.toISOString(),
        reproducao: snapshot.id,
        sequencia: snapshot.sequence,
      },
    };
  }

  private async visibleStores(client: PoolClient, options: SummaryOptions, user: AuthUser) {
    const rows = await client.query<StoreRow>(`
      SELECT l.id, l.nome, l.cidade, l.uf, l.cliente_id, c.nome AS cliente_nome,
        l.latitude, l.longitude, l.fuso_horario, l.horario_funcionamento
      FROM lojas l JOIN clientes c ON c.id = l.cliente_id
      WHERE ($1::text IS NULL OR l.cliente_id = $1)
        AND ($2::text IS NULL OR strpos(lower(l.nome), lower($2)) > 0
          OR strpos(lower(l.cidade), lower($2)) > 0 OR strpos(lower(c.nome), lower($2)) > 0)
        AND ($3 = 'admin_diel' OR
          ($3 = 'gestor_cliente' AND l.cliente_id = $4) OR
          ($3 = 'gerente_loja' AND l.cliente_id = $4 AND EXISTS
            (SELECT 1 FROM usuario_lojas ul WHERE ul.usuario_id = $5 AND ul.loja_id = l.id)))
      ORDER BY l.id
    `, [options.cliente ?? null, options.busca ?? null, user.perfil, user.cliente_id, user.id]);
    return rows.rows;
  }

  private async listStoresWithClient(client: PoolClient, options: StoreOptions, user: AuthUser) {
    const { start, end, snapshot } = await this.period(client, options.periodo);
    let eligibleRows = await this.visibleStores(client, options, user);
    if (options.status !== 'todos' && eligibleRows.length) {
      const storeIds = eligibleRows.map((row) => row.id);
      const devices = await client.query<{ loja_id: string; dev_id: string | null }>(`
        SELECT a.loja_id, d.dev_id
        FROM ambientes a LEFT JOIN dispositivos d ON d.ambiente_id = a.id
        WHERE a.loja_id = ANY($1::text[])
      `, [storeIds]);
      const cached = await this.deviceState.lastPackets(
        snapshot, devices.rows.flatMap((row) => row.dev_id === null ? [] : [row.dev_id]),
      );

      let statusRows: { loja_id: string; last_packet: Date | null }[];
      if (cached) {
        statusRows = devices.rows.map((row) => ({
          loja_id: row.loja_id, last_packet: row.dev_id === null ? null : cached.get(row.dev_id) ?? null,
        }));
      } else {
        statusRows = (await client.query<{ loja_id: string; last_packet: Date | null }>(`
          SELECT a.loja_id, (
            SELECT max(b.packet_ts) FROM reproducao_pacotes b
            WHERE b.reproducao_id = $2::uuid AND b.sequencia <= $3::bigint
              AND b.dev_id = d.dev_id AND b.packet_ts <= $4::timestamptz
          ) AS last_packet
          FROM ambientes a LEFT JOIN dispositivos d ON d.ambiente_id = a.id
          WHERE a.loja_id = ANY($1::text[])
        `, [storeIds, snapshot.sourceId, snapshot.sequence, snapshot.now])).rows;
      }

      const statuses = new Map<string, DeviceStatus[]>();
      for (const row of statusRows) {
        const values = statuses.get(row.loja_id) ?? [];
        values.push(deviceStatus(row.last_packet, snapshot.now));
        statuses.set(row.loja_id, values);
      }
      eligibleRows = eligibleRows.filter((row) => storeStatus(statuses.get(row.id) ?? []) === options.status);
    }

    const paginateBeforeMetrics = options.ordenar !== 'conforto';
    const offset = (options.pagina - 1) * options.limite;
    const sign = options.ordem === 'asc' ? 1 : -1;
    const candidates = paginateBeforeMetrics
      ? [...eligibleRows].sort((a, b) => {
        const left = options.ordenar === 'cidade' ? a.cidade : a.nome;
        const right = options.ordenar === 'cidade' ? b.cidade : b.nome;
        return sign * left.localeCompare(right, 'pt-BR') || a.id.localeCompare(b.id);
      }).slice(offset, offset + options.limite)
      : eligibleRows;

    const environmentNames = await client.query<{ id: string; nome: string; loja_id: string }>(
      'SELECT id, nome, loja_id FROM ambientes WHERE loja_id = ANY($1::text[]) ORDER BY id',
      [candidates.map((row) => row.id)],
    );
    const namesById = new Map(environmentNames.rows.map((environment) => [environment.id, environment.nome]));
    const metrics = await this.metricsFor(client, environmentNames.rows.map((environment) => environment.id), start, end, snapshot);
    const storeByEnvironment = new Map(environmentNames.rows.map((environment) => [environment.id, environment.loja_id]));
    const metricsByStore = new Map<string, typeof metrics>();
    for (const environment of metrics) {
      const storeId = storeByEnvironment.get(environment.environmentId);
      if (storeId === undefined) throw new Error(`Loja do ambiente indisponível: ${environment.environmentId}`);
      const values = metricsByStore.get(storeId) ?? [];
      values.push(environment);
      metricsByStore.set(storeId, values);
    }
    const stores = [];

    for (const row of candidates) {
      const environments = metricsByStore.get(row.id) ?? [];
      stores.push({
        ...row,
        status: storeStatus(environments.map((environment) => environment.status)),
        conforto: combineComfort(environments.map((environment) => environment.comfort)),
        ambientes: environments.map((environment) => {
          const nome = namesById.get(environment.environmentId);
          if (nome === undefined) throw new Error(`Nome do ambiente indisponível: ${environment.environmentId}`);
          return { ...environment, nome };
        }),
      });
    }

    const filtered = stores.filter((store) => options.status === 'todos' || store.status === options.status);
    filtered.sort((a, b) => {
      if (options.ordenar === 'conforto') {
        const left = a.conforto.percentage;
        const right = b.conforto.percentage;
        if (left === null || right === null) return left === right ? a.id.localeCompare(b.id) : left === null ? 1 : -1;
        return sign * (left - right) || a.id.localeCompare(b.id);
      }
      return sign * a[options.ordenar].localeCompare(b[options.ordenar], 'pt-BR') || a.id.localeCompare(b.id);
    });

    const total = paginateBeforeMetrics ? eligibleRows.length : filtered.length;
    return {
      dados: paginateBeforeMetrics ? filtered : filtered.slice(offset, offset + options.limite),
      paginacao: { pagina: options.pagina, limite: options.limite, total, paginas: Math.ceil(total / options.limite) },
      periodo: {
        inicio: start.toISOString(),
        fim: end.toISOString(),
        referencia: snapshot.now.toISOString(),
        reproducao: snapshot.id,
        sequencia: snapshot.sequence,
      },
    };
  }

  private async findEnvironment(client: PoolClient, id: string, user: AuthUser) {
    const result = await client.query(`
      SELECT a.id, a.nome, a.loja_id, a.conforto_min_c::float8 AS conforto_min_c,
        a.conforto_max_c::float8 AS conforto_max_c, a.horario_funcionamento,
        l.nome AS loja_nome, l.cidade, l.uf, l.fuso_horario, d.dev_id
      FROM ambientes a JOIN lojas l ON l.id = a.loja_id
      LEFT JOIN dispositivos d ON d.ambiente_id = a.id WHERE a.id = $1
        AND ($2 = 'admin_diel' OR
          ($2 = 'gestor_cliente' AND l.cliente_id = $3) OR
          ($2 = 'gerente_loja' AND l.cliente_id = $3 AND EXISTS
            (SELECT 1 FROM usuario_lojas ul WHERE ul.usuario_id = $4 AND ul.loja_id = l.id)))
    `, [id, user.perfil, user.cliente_id, user.id]);

    const row = result.rows[0];
    if (!row) throw new NotFoundException('Ambiente não encontrado.');
    return row;
  }

  async environment(id: string, periodo: PeriodRequest, user: AuthUser) {
    return withReplayRead(this.pool, (client) => this.environmentWithClient(client, id, periodo, user));
  }

  private async environmentWithClient(client: PoolClient, id: string, periodo: PeriodRequest, user: AuthUser) {
    const ambiente = await this.findEnvironment(client, id, user);
    const { start, end, snapshot } = await this.period(client, periodo);
    const [metrics] = await this.metricsFor(client, [id], start, end, snapshot);

    return {
      ambiente,
      indicadores: metrics,
      periodo: {
        inicio: start.toISOString(),
        fim: end.toISOString(),
        referencia: snapshot.now.toISOString(),
        reproducao: snapshot.id,
        sequencia: snapshot.sequence,
      },
    };
  }

  async series(id: string, periodo: PeriodRequest, user: AuthUser, requested?: { id: string; sequence: string }) {
    return withReplayRead(this.pool, (client) => this.seriesWithClient(client, id, periodo, user, requested));
  }

  private async seriesWithClient(client: PoolClient, id: string, periodo: PeriodRequest, user: AuthUser, requested?: { id: string; sequence: string }) {
    const ambiente = await this.findEnvironment(client, id, user);
    const { start, end, snapshot } = await this.period(client, periodo, requested);
    const dados = await aggregateSeries(client, id, start, end, snapshot);
    const weather = await client.query<{ timestamp: Date; temperature: number }>(`
      SELECT ts AS timestamp, temperatura::double precision AS temperature
      FROM temperatura_externa
      WHERE cidade = $1 AND uf = $2 AND ts >= $3 AND ts < $4
      ORDER BY ts
    `, [ambiente.cidade, ambiente.uf, start, end]);
    const duration = end.getTime() - start.getTime();

    return {
      dados,
      temperatura_externa: weather.rows.map((point) => ({
        timestamp: point.timestamp.toISOString(),
        temperature: point.temperature,
      })),
      intervalo_minutos: duration <= 86400000 ? 5 : duration <= 7 * 86400000 ? 30 : 120,
      periodo: {
        inicio: start.toISOString(),
        fim: end.toISOString(),
        referencia: snapshot.now.toISOString(),
        reproducao: snapshot.id,
        sequencia: snapshot.sequence,
      },
    };
  }
}
