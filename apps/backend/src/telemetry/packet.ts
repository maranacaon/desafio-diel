import { createHash } from 'node:crypto';

export interface Packet {
  devId: string;
  timestamp: string;
  timestampMs: number;
  gmt: number;
  samplingTime: number;
  temperatures: number[];
  savedData: boolean;
  payload: string;
  hash: string;
  sequence: number;
}

export function parsePacket(line: string, sequence: number): Packet {
  const value: unknown = JSON.parse(line);

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('O pacote deve ser um objeto JSON.');
  }

  const data = value as Record<string, unknown>;

  if (typeof data.dev_id !== 'string' || !data.dev_id.trim()) {
    throw new Error('dev_id deve ser uma string não vazia.');
  }

  if (typeof data.timestamp !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(data.timestamp)) {
    throw new Error('timestamp deve conter data e hora local no formato YYYY-MM-DDTHH:mm:ss.');
  }

  if (typeof data.GMT !== 'number' || !Number.isInteger(data.GMT) || data.GMT < -12 || data.GMT > 14) {
    throw new Error('GMT deve ser um deslocamento inteiro entre -12 e 14 horas.');
  }

  if (typeof data.samplingTime !== 'number' || !Number.isInteger(data.samplingTime) ||
      data.samplingTime < 1 || data.samplingTime > 32767) {
    throw new Error('samplingTime deve ser um inteiro entre 1 e 32767 segundos.');
  }

  if (!Array.isArray(data.Temperature) || data.Temperature.length === 0 ||
      !data.Temperature.every((item: unknown) => typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= 3.402823466e38)) {
    throw new Error('Temperature deve ser uma lista não vazia de números finitos.');
  }

  if (data.saved_data !== undefined && typeof data.saved_data !== 'boolean') {
    throw new Error('saved_data deve ser booleano quando presente.');
  }

  const offset = `${data.GMT < 0 ? '-' : '+'}${String(Math.abs(data.GMT)).padStart(2, '0')}:00`;
  const timestampMs = Date.parse(`${data.timestamp}${offset}`);
  const localMs = Date.parse(`${data.timestamp}Z`);

  if (!Number.isFinite(timestampMs) || !Number.isFinite(localMs) ||
      new Date(localMs).toISOString().slice(0, 19) !== data.timestamp) {
    throw new Error('timestamp contém uma data ou hora inválida.');
  }

  return {
    devId: data.dev_id,
    timestamp: new Date(timestampMs).toISOString(),
    timestampMs,
    gmt: data.GMT,
    samplingTime: data.samplingTime,
    temperatures: data.Temperature,
    savedData: data.saved_data === true,
    payload: line,
    hash: createHash('sha256').update(line, 'utf8').digest('hex'),
    sequence,
  };
}
