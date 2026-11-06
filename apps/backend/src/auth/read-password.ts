import { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

type TerminalInput = Readable & {
  isTTY?: boolean;
  isRaw?: boolean;
  setRawMode(mode: boolean): unknown;
};

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export async function readPassword(
  prompt: string,
  input: TerminalInput = process.stdin,
  output: Writable = process.stdout,
  signals: EventEmitter = process,
): Promise<string> {
  if (!input.isTTY) throw new Error('É necessário um terminal interativo para definir a senha.');

  const previousRaw = input.isRaw === true;
  const wasFlowing = input.readableFlowing === true;
  const decoder = new StringDecoder('utf8');

  return new Promise((resolve, reject) => {
    let value = '';
    let finished = false;
    let rawModeAttempted = false;

    const finish = (error?: unknown) => {
      if (finished) return;
      finished = true;
      input.removeListener('data', onData);
      input.removeListener('error', onError);
      input.removeListener('end', onEnd);
      input.removeListener('close', onEnd);
      signals.removeListener('SIGINT', onInterrupt);
      signals.removeListener('SIGTERM', onTerminate);

      const cleanupErrors: unknown[] = [];
      try {
        if (rawModeAttempted) input.setRawMode(previousRaw);
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError);
      }
      try {
        if (!wasFlowing) input.pause();
        output.write('\n');
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError);
      }

      if (cleanupErrors.length) {
        reject(new AggregateError(error === undefined ? cleanupErrors : [error, ...cleanupErrors], 'Falha ao restaurar o terminal.'));
      } else if (error !== undefined) {
        reject(error);
      } else {
        resolve(value);
      }
    };

    const onData = (chunk: Buffer | string) => {
      try {
        const text = typeof chunk === 'string' ? chunk : decoder.write(chunk);
        for (const char of text) {
          if (char === '\u0003') return finish(new Error('Operação cancelada.'));
          if (char === '\r' || char === '\n') return finish();
          if (char === '\u007f' || char === '\b') {
            const segments = Array.from(segmenter.segment(value));
            value = value.slice(0, segments[segments.length - 1]?.index ?? 0);
          } else if (char >= ' ') {
            value += char;
          }
        }
      } catch (error) {
        finish(error);
      }
    };
    const onError = (error: Error) => finish(error);
    const onEnd = () => finish(new Error('Entrada encerrada antes da confirmação da senha.'));
    const onInterrupt = () => finish(new Error('Operação cancelada (SIGINT).'));
    const onTerminate = () => finish(new Error('Operação cancelada (SIGTERM).'));

    try {
      input.on('data', onData);
      input.once('error', onError);
      input.once('end', onEnd);
      input.once('close', onEnd);
      signals.once('SIGINT', onInterrupt);
      signals.once('SIGTERM', onTerminate);
      output.write(prompt);
      rawModeAttempted = true;
      input.setRawMode(true);
      input.resume();
    } catch (error) {
      finish(error);
    }
  });
}
