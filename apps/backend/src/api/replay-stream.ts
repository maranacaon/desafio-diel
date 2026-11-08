import { Inject, Injectable, Logger, MessageEvent, UnauthorizedException } from '@nestjs/common';
import { Pool } from 'pg';
import { Observable, from, interval, of } from 'rxjs';
import { catchError, exhaustMap, map, startWith, takeWhile } from 'rxjs/operators';
import { AuthService } from '../auth/auth.service';
import { replaySnapshot } from '../telemetry/replay';
import { DATABASE } from './tokens';

@Injectable()
export class ReplayStream {
  private readonly logger = new Logger(ReplayStream.name);

  constructor(
    @Inject(DATABASE) private readonly pool: Pool,
    private readonly auth: AuthService,
  ) {}

  watch(token: string | null): Observable<MessageEvent> {
    let previous: string | undefined;

    return interval(2000).pipe(
      startWith(0),
      exhaustMap(() => from(this.read(token)).pipe(
        map((key): MessageEvent => {
          if (key !== previous) {
            previous = key;
            return { type: 'atualizacao', data: {} };
          }
          return { type: 'heartbeat', data: {} };
        }),
        catchError((error: unknown) => {
          if (error instanceof UnauthorizedException) {
            return of<MessageEvent>({ type: 'sessao-expirada', data: {} });
          }
          this.logger.error('Falha ao acompanhar a reprodução.', error instanceof Error ? error.stack : String(error));
          return of<MessageEvent>({ type: 'indisponivel', data: {} });
        }),
      )),
      takeWhile((event) => event.type !== 'sessao-expirada' && event.type !== 'indisponivel', true),
    );
  }

  private async read(token: string | null): Promise<string> {
    await this.auth.authenticate(token);
    const snapshot = await replaySnapshot(this.pool);
    return snapshot ? `${snapshot.id}:${snapshot.sequence}` : 'indisponivel';
  }
}
