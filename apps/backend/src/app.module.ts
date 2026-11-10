import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HealthController } from './health.controller';
import { ApiModule } from './api/api.module';
import { ObservabilityExceptionFilter } from './observability/exception.filter';

@Module({
  imports: [ApiModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: ObservabilityExceptionFilter }],
})
export class AppModule {}
