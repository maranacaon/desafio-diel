import './observability/apm';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AppLogger } from './observability/logger';
import { requestLogging } from './observability/request-logging';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: new AppLogger() });

  app.use(requestLogging());
  app.enableCors({ origin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173', credentials: true });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
