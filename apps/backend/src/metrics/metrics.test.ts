import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineComfort, deviceStatus, summarizeComfort } from './metrics';

test('status usa o limite inclusivo de quinze minutos', () => {
  const now = new Date('2026-01-12T12:15:00Z');
  assert.equal(deviceStatus(null, now), 'sem_dados');
  assert.equal(deviceStatus(new Date('2026-01-12T12:00:00Z'), now), 'online');
  assert.equal(deviceStatus(new Date('2026-01-12T11:59:59Z'), now), 'offline');
  assert.throws(() => deviceStatus(new Date('2026-01-12T12:16:00Z'), now));
});

test('conforto usa tempo coberto e consolidação ponderada', () => {
  const first = summarizeComfort(60, 60, 120);
  const second = summarizeComfort(180, 0, 360);
  const store = combineComfort([first, second]);

  assert.equal(first.percentage, 100);
  assert.equal(store.percentage, 25);
  assert.equal(store.coveragePercentage, 50);
  assert.equal(first.operatingComfortPercentage, 50);
  assert.equal(store.operatingComfortPercentage, 12.5);
  assert.equal(summarizeComfort(60, 0, 120).operatingComfortPercentage, 0);
  assert.equal(summarizeComfort(0, 0, 100).percentage, null);
  assert.equal(summarizeComfort(0, 0, 100).operatingComfortPercentage, null);
  assert.equal(summarizeComfort(0, 0, 0).coveragePercentage, null);
  assert.equal(summarizeComfort(0, 0, 0).operatingComfortPercentage, null);
  assert.throws(() => summarizeComfort(20, 21, 100));
});
