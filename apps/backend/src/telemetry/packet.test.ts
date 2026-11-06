import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePacket } from './packet';

const packet = {
  dev_id: 'IOT001', timestamp: '2026-01-12T00:05:31', GMT: -3,
  samplingTime: 30, Temperature: [24.4, 24.5], saved_data: true,
};

test('converte fuso, preserva payload e sequencia', () => {
  const raw = JSON.stringify(packet);
  const parsed = parsePacket(raw, 12);

  assert.equal(parsed.timestamp, '2026-01-12T03:05:31.000Z');
  assert.equal(parsed.payload, raw);
  assert.equal(parsed.sequence, 12);
  assert.equal(parsed.savedData, true);
  assert.equal(parsed.hash, parsePacket(raw, 99).hash);
});

test('rejeita data inválida, fuso, amostras e campos inválidos', () => {
  for (const update of [
    { timestamp: '2026-02-30T00:00:00' }, { GMT: 1.5 }, { GMT: 15 },
    { samplingTime: 0 }, { Temperature: [] }, { Temperature: ['23'] },
    { saved_data: 'true' }, { dev_id: '' },
  ]) {
    assert.throws(() => parsePacket(JSON.stringify({ ...packet, ...update }), 1));
  }

  assert.throws(() => parsePacket('invalid', 1));
});
