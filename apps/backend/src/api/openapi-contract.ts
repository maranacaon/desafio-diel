import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

interface Operation {
  responses?: Record<string, { $ref?: string }>;
}

export const spec = parse(readFileSync(join(__dirname, '../../openapi.yaml'), 'utf8')) as {
  paths: Record<string, Record<string, Operation>>;
};

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv as unknown as Parameters<typeof addFormats>[0]);
ajv.addSchema({ ...spec, $id: 'celsius' });

const escape = (segment: string) => segment.replace(/~/g, '~0').replace(/\//g, '~1');

function responseSchema(method: string, template: string, status: number) {
  const response = spec.paths[template]?.[method.toLowerCase()]?.responses?.[String(status)];
  if (!response) throw new Error(`Resposta ${status} não documentada para ${method} ${template}.`);

  const pointer = response.$ref ?? `#/paths/${escape(template)}/${method.toLowerCase()}/responses/${status}`;
  const validate = ajv.getSchema(`celsius${pointer}/content/application~1json/schema`);
  if (!validate) throw new Error(`Esquema JSON não encontrado para ${method} ${template} ${status}.`);
  return validate;
}

// Converte um caminho real (/ambientes/AMB-001/serie?periodo=dia) no caminho documentado.
export function documentedPath(path: string): string {
  return path.split('?')[0].replace(/^\/ambientes\/[^/]+/, '/ambientes/{id}');
}

export function assertContract(method: string, path: string, status: number, body: unknown): void {
  const template = documentedPath(path);
  const validate = responseSchema(method, template, status);
  if (!validate(body)) {
    throw new Error(`${method} ${path} (${status}) diverge do OpenAPI: ${ajv.errorsText(validate.errors)}`);
  }
}

export function assertSpecResolves(): void {
  for (const [template, operations] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      for (const [status, response] of Object.entries(operation.responses ?? {})) {
        const content = response.$ref ? undefined : (response as { content?: Record<string, unknown> }).content;
        if (response.$ref || content?.['application/json']) responseSchema(method, template, Number(status));
      }
    }
  }
}
