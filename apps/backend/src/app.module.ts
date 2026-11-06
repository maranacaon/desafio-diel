import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { ApiModule } from './api/api.module';

@Module({
  imports: [ApiModule],
  controllers: [HealthController],
})
export class AppModule {}
