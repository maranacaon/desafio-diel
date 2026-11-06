import { createClient } from 'redis';

export const DATABASE = Symbol('DATABASE');
export const REDIS = Symbol('REDIS');
export type RedisClient = ReturnType<typeof createClient>;
