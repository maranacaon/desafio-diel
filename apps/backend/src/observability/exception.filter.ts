import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { captureError } from './apm';

// Envia ao APM os erros 5xx; o log estruturado do erro continua sendo emitido pelo Nest via AppLogger.
@Catch()
export class ObservabilityExceptionFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) captureError(exception);
    super.catch(exception, host);
  }
}
