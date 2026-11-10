import { Inject, Injectable, Logger } from '@nestjs/common';
import { ReplaySnapshot } from '../telemetry/replay';
import { REDIS, RedisClient } from './tokens';

@Injectable()
export class DeviceStateCache {
  private readonly logger = new Logger(DeviceStateCache.name);
  private readonly prefix = process.env.INGEST_CACHE_PREFIX ?? 'celsius:telemetry';

  constructor(@Inject(REDIS) private readonly redis: RedisClient) {}

  // Devolve o último pacote de cada dispositivo, ou null quando o cache não é confiável
  // para a fotografia pedida (outra reprodução, outra sequência, chave ausente ou Redis fora).
  async lastPackets(snapshot: ReplaySnapshot, devIds: string[]): Promise<Map<string, Date> | null> {
    if (!devIds.length) return new Map();

    try {
      const [replay, sequence, ...states] = await this.redis.mGet([
        `${this.prefix}:replay`,
        `${this.prefix}:sequence`,
        ...devIds.map((id) => `${this.prefix}:device:${id}`),
      ]);

      if (replay !== snapshot.id || sequence !== snapshot.sequence) return null;

      const result = new Map<string, Date>();
      for (const [index, raw] of states.entries()) {
        if (raw === null) return null;
        const state = JSON.parse(raw) as { replayId?: string; timestamp?: string };
        const timestamp = new Date(state.timestamp ?? '');
        if (state.replayId !== snapshot.id || !Number.isFinite(timestamp.getTime()) || timestamp > snapshot.now) return null;
        result.set(devIds[index], timestamp);
      }
      return result;
    } catch (error) {
      this.logger.warn(`Cache de estado indisponível, usando o PostgreSQL: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }
}
