import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWeatherResponse } from './weather';

test('interpreta horários da Open-Meteo como UTC e ignora valores ausentes', () => {
  assert.deepEqual(parseWeatherResponse({
    hourly: {
      time: ['2026-01-12T00:00', '2026-01-12T01:00', '2026-01-12T02:00'],
      temperature_2m: [27.5, null, 28],
    },
  }), [
    { timestamp: '2026-01-12T00:00:00.000Z', temperature: 27.5 },
    { timestamp: '2026-01-12T02:00:00.000Z', temperature: 28 },
  ]);
});

test('rejeita resposta incompleta, horários inválidos e temperaturas inválidas', () => {
  assert.throws(() => parseWeatherResponse({}), /séries horárias compatíveis/);
  assert.throws(() => parseWeatherResponse({
    hourly: { time: ['2026-02-30T00:00'], temperature_2m: [20] },
  }), /horário inválido/);
  assert.throws(() => parseWeatherResponse({
    hourly: { time: ['2026-01-12T00:00', '2026-01-12T00:00'], temperature_2m: [20, 21] },
  }), /fora de ordem/);
  assert.throws(() => parseWeatherResponse({
    hourly: { time: ['2026-01-12T00:00'], temperature_2m: ['20'] },
  }), /temperatura inválida/);
});
