import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { readPassword } from './read-password';

class TestTerminal extends PassThrough {
  isTTY = true;
  isRaw = false;
  modes: boolean[] = [];

  setRawMode(mode: boolean): this {
    this.isRaw = mode;
    this.modes.push(mode);
    return this;
  }
}

function setup(initialRaw = false) {
  const input = new TestTerminal();
  input.isRaw = initialRaw;
  const output = new PassThrough();
  let written = '';
  output.on('data', (chunk: Buffer) => { written += chunk.toString(); });
  const signals = new EventEmitter();
  const result = readPassword('Senha: ', input, output, signals);
  return { input, signals, result, written: () => written };
}

test('remove grafemas completos e mantém a entrada oculta', async () => {
  const { input, signals, result, written } = setup();
  const text = Buffer.from('abc👩‍💻\u007fe\u0301\b😀\u007f!');
  const emoji = text.indexOf(Buffer.from('👩'));
  input.write(text.subarray(0, emoji + 2));
  input.write(text.subarray(emoji + 2));
  input.write('\r');

  assert.equal(await result, 'abc!');
  assert.equal(written(), 'Senha: \n');
  assert.deepEqual(input.modes, [true, false]);
  assert.equal(input.listenerCount('data'), 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
});

test('restaura modo raw anterior e trata cancelamento por Ctrl+C', async () => {
  const { input, result } = setup(true);
  input.write('secreta\u0003');
  await assert.rejects(result, /Operação cancelada/);
  assert.deepEqual(input.modes, [true, true]);
});

test('restaura terminal e remove listeners em sinais e falhas de entrada', async () => {
  for (const event of ['SIGINT', 'SIGTERM', 'error', 'end', 'close'] as const) {
    const { input, signals, result } = setup();
    if (event === 'error') input.emit('error', new Error('Falha de leitura'));
    else if (event === 'end' || event === 'close') input.emit(event);
    else signals.emit(event);

    await assert.rejects(result, event === 'error' ? /Falha de leitura/ : /cancelada|encerrada/);
    assert.deepEqual(input.modes, [true, false]);
    assert.equal(input.listenerCount('data'), 0);
    assert.equal(input.listenerCount('error'), 0);
    assert.equal(signals.listenerCount('SIGINT'), 0);
    assert.equal(signals.listenerCount('SIGTERM'), 0);
  }
});

test('recusa entrada que não seja terminal', async () => {
  const input = new TestTerminal();
  input.isTTY = false;
  await assert.rejects(readPassword('Senha: ', input, new PassThrough(), new EventEmitter()), /terminal interativo/);
  assert.deepEqual(input.modes, []);
});

test('restaura o terminal se a ativação do modo raw falhar', async () => {
  class FailingTerminal extends TestTerminal {
    setRawMode(mode: boolean): this {
      super.setRawMode(mode);
      if (mode) throw new Error('Falha ao ativar modo raw');
      return this;
    }
  }
  const input = new FailingTerminal();
  const signals = new EventEmitter();
  await assert.rejects(readPassword('Senha: ', input, new PassThrough(), signals), /Falha ao ativar modo raw/);
  assert.deepEqual(input.modes, [true, false]);
  assert.equal(input.listenerCount('data'), 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
});
