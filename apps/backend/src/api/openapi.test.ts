import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ApiController } from './api.controller';
import { AuthController } from '../auth/auth.controller';
import { HealthController } from '../health.controller';
import { assertSpecResolves, spec } from './openapi-contract';

function routes(): string[] {
  const result: string[] = [];

  for (const controller of [HealthController, ApiController, AuthController]) {
    const base = Reflect.getMetadata(PATH_METADATA, controller) as string;

    for (const name of Object.getOwnPropertyNames(controller.prototype)) {
      const handler = (controller.prototype as unknown as Record<string, object>)[name];
      const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (path === undefined || method === undefined) continue;

      const full = `/${base}/${path}`.replace(/\/+/g, '/').replace(/\/$/, '').replace(/:(\w+)/g, '{$1}');
      result.push(`${RequestMethod[method]} ${full}`);
    }
  }

  return result.sort();
}

test('OpenAPI documenta exatamente as rotas dos controllers', () => {
  const documented = Object.entries(spec.paths)
    .flatMap(([path, operations]) => Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`))
    .sort();

  assert.deepEqual(documented, routes());
});

test('todas as referências do OpenAPI são resolvidas', () => {
  assertSpecResolves();
});
