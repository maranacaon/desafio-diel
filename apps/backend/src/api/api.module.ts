import { Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { createPool } from '../database/db';
import { ApiController } from './api.controller';
import { ApiService } from './api.service';
import { DATABASE, REDIS, RedisClient } from './tokens';

@Module({
  controllers: [ApiController],
  providers: [
    { provide: DATABASE, useFactory: createPool },
    {
      provide: REDIS,
      useFactory: async (): Promise<RedisClient> => {
        const url = process.env.REDIS_URL;
        if (!url) throw new Error('REDIS_URL não definida.');

        const client = createClient({ url });
        client.on('error', (error) => console.error('Erro Redis:', error));
        await client.connect();
        return client;
      },
    },
    ApiService,
    {
      provide: 'API_CLEANUP',
      inject: [DATABASE, REDIS],
      useFactory: (pool: Pool, redis: RedisClient): OnApplicationShutdown => ({
        async onApplicationShutdown() {
          if (redis.isOpen) await redis.quit();
          await pool.end();
        },
      }),
    },
  ],
})
export class ApiModule {}
