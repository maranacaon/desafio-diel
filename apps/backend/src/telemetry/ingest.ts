import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { Packet, parsePacket } from './packet';

type RedisClient = ReturnType<typeof createClient>;

const UPDATE_CACHE = `
local records = cjson.decode(ARGV[1])
for _, record in ipairs(records) do
  local key = ARGV[2] .. ':device:' .. record.devId
  local current = redis.call('GET', key)
  if not current then
    redis.call('SET', key, cjson.encode(record))
  else
    local old = cjson.decode(current)
    if record.timestampMs > old.timestampMs or
       (record.timestampMs == old.timestampMs and record.sequence >= old.sequence) then
      redis.call('SET', key, cjson.encode(record))
    end
  end
end
redis.call('SET', ARGV[2] .. ':clock', ARGV[3])
return #records
`;

export interface IngestOptions {
  path: string;
  batchSize: number;
  delayMs: number;
  cachePrefix: string;
}

export async function ingest(pool: Pool, redis: RedisClient, options: IngestOptions): Promise<number> {
  const client = await pool.connect();
  let locked = false;

  try {
    const result = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext('celsius-telemetry-ingest')) AS locked",
    );
    locked = result.rows[0].locked;

    if (!locked) throw new Error('Já existe uma ingestão em execução.');

    let batch: Packet[] = [];
    let lineNumber = 0;
    const lines = createInterface({ input: createReadStream(options.path, { encoding: 'utf8' }), crlfDelay: Infinity });

    for await (const line of lines) {
      lineNumber++;

      try {
        batch.push(parsePacket(line, lineNumber));
      } catch (error) {
        throw new Error(`Linha ${lineNumber}: ${error instanceof Error ? error.message : String(error)}`);
      }

      if (batch.length === options.batchSize) {
        await persistBatch(client, redis, batch, options.cachePrefix);
        batch = [];

        if (options.delayMs > 0) await sleep(options.delayMs);
      }
    }

    if (batch.length > 0) await persistBatch(client, redis, batch, options.cachePrefix);

    return lineNumber;
  } finally {
    try {
      if (locked) await client.query("SELECT pg_advisory_unlock(hashtext('celsius-telemetry-ingest'))");
    } finally {
      client.release();
    }
  }
}

async function persistBatch(client: import('pg').PoolClient, redis: RedisClient, batch: Packet[], prefix: string): Promise<void> {
  const records = batch.map((packet) => ({
    packet_ts: packet.timestamp, dev_id: packet.devId, payload_hash: packet.hash,
    gmt: packet.gmt, sampling_time: packet.samplingTime, temperaturas: packet.temperatures,
    saved_data: packet.savedData, seq: packet.sequence, payload_original: packet.payload,
  }));
  
  await client.query(`
    INSERT INTO telemetria_bruta
      (packet_ts, dev_id, payload_hash, gmt, sampling_time, temperaturas, saved_data, seq, payload_original)
    SELECT packet_ts, dev_id, payload_hash, gmt, sampling_time, temperaturas, saved_data, seq, payload_original
    FROM jsonb_to_recordset($1::jsonb) AS p(
      packet_ts timestamptz, dev_id text, payload_hash text, gmt smallint, sampling_time smallint,
      temperaturas real[], saved_data boolean, seq bigint, payload_original text
    )
    ON CONFLICT (dev_id, packet_ts, payload_hash) DO NOTHING
  `, [JSON.stringify(records)]);

  const latest = new Map<string, Packet>();

  for (const packet of batch) {
    const current = latest.get(packet.devId);
    if (!current || packet.timestampMs >= current.timestampMs) latest.set(packet.devId, packet);
  }

  const states = [...latest.values()].map((packet) => ({
    devId: packet.devId, timestamp: packet.timestamp, timestampMs: packet.timestampMs,
    temperature: packet.temperatures[packet.temperatures.length - 1], sequence: packet.sequence,
  }));

  await redis.eval(UPDATE_CACHE, {
    arguments: [JSON.stringify(states), prefix, batch[batch.length - 1].timestamp],
  });
}
