export type HealthStatus = 'healthy' | 'unhealthy' | 'down' | 'unknown';

export interface ApiSummary {
  id: number;
  name: string;
  type: string;
  baseUrl: string;
  healthStatus: HealthStatus;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  createdAt: string;
}

export interface ApiDetail extends ApiSummary {
  schemaUrl: string | null;
  healthCheckUrl: string | null;
  /** String JSON escapat din GET /apis/{id} — nu obiect. */
  schema: string | null;
}

/** Răspuns 201 POST /apis/rest — fără câmp schema. */
export interface CreateRestApiResponse {
  id: number;
  name: string;
  type: string;
  baseUrl: string;
  schemaUrl: string | null;
  healthCheckUrl: string | null;
  healthStatus: HealthStatus;
  createdAt: string;
}

export interface CreateRestApiRequest {
  name: string;
  baseUrl: string;
  schemaUrl: string;
  healthCheckUrl?: string;
}

export interface SchemaVersion {
  versionNumber: number;
  fetchedAt: string;
  sizeBytes: number;
}

export interface SchemaDiff {
  from: number;
  to: number;
  added: string[];
  removed: string[];
  unchanged: number;
}

export interface RefreshResult {
  message: string;
  version: number;
}

export interface AskResult {
  question: string;
  answer: string;
}

export interface OpenApiParameter {
  name: string;
  in: string;
  required?: boolean;
}

export interface OpenApiEndpoint {
  method: string;
  path: string;
  summary?: string;
  parameters: OpenApiParameter[];
  hasBody: boolean;
  /** Body JSON precompletat (pretty-printed), generat din schema OpenAPI a request body-ului. */
  bodyExample?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Parsează schema escapată (string JSON) din GET /apis/{id}. */
export function parseSchema(raw: string | null | undefined): Record<string, unknown> | null {
  if (raw == null || raw === '') return null;

  let value: unknown = raw;
  for (let i = 0; i < 2 && typeof value === 'string'; i++) {
    value = JSON.parse(value);
  }
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** Aceleași 8 verbe pe care le acceptă backendul în diff (ApisController.OperationNames). */
const HTTP_OPERATIONS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

interface OpenApiOperation {
  summary?: string;
  parameters?: OpenApiParameter[];
  requestBody?: {
    content?: Record<string, { schema?: OpenApiSchema; example?: unknown }>;
  };
}

interface OpenApiSchema {
  $ref?: string;
  type?: string;
  format?: string;
  example?: unknown;
  default?: unknown;
  enum?: unknown[];
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  allOf?: OpenApiSchema[];
  oneOf?: OpenApiSchema[];
  anyOf?: OpenApiSchema[];
}

/** Rezolvă un $ref din `components.schemas` (singurul folosit de OpenAPI 3 pentru scheme). */
function resolveRef(ref: string, schemas: Record<string, OpenApiSchema>): OpenApiSchema | undefined {
  const key = ref.split('/').pop();
  return key ? schemas[key] : undefined;
}

/** Generează o valoare exemplu dintr-o schemă OpenAPI, urmând $ref/allOf/oneOf/anyOf. */
function exampleFromSchema(
  schema: OpenApiSchema | undefined,
  schemas: Record<string, OpenApiSchema>,
  depth = 0,
  seenRefs: ReadonlySet<string> = new Set(),
): unknown {
  if (!schema || depth > 8) return null;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;

  if (schema.$ref) {
    if (seenRefs.has(schema.$ref)) return {};
    const resolved = resolveRef(schema.$ref, schemas);
    return exampleFromSchema(resolved, schemas, depth + 1, new Set([...seenRefs, schema.$ref]));
  }

  if (schema.allOf?.length) {
    return schema.allOf.reduce<unknown>((acc, sub) => {
      const val = exampleFromSchema(sub, schemas, depth + 1, seenRefs);
      return typeof acc === 'object' && acc !== null && typeof val === 'object' && val !== null
        ? { ...acc, ...val }
        : val;
    }, {});
  }
  if (schema.oneOf?.length) return exampleFromSchema(schema.oneOf[0], schemas, depth + 1, seenRefs);
  if (schema.anyOf?.length) return exampleFromSchema(schema.anyOf[0], schemas, depth + 1, seenRefs);
  if (schema.enum?.length) return schema.enum[0];

  const type = schema.type ?? (schema.properties ? 'object' : undefined);
  switch (type) {
    case 'object': {
      const result: Record<string, unknown> = {};
      for (const [key, propSchema] of Object.entries(schema.properties ?? {})) {
        result[key] = exampleFromSchema(propSchema, schemas, depth + 1, seenRefs);
      }
      return result;
    }
    case 'array':
      return [exampleFromSchema(schema.items, schemas, depth + 1, seenRefs)];
    case 'string':
      if (schema.format === 'date-time') return '2024-01-01T00:00:00Z';
      if (schema.format === 'date') return '2024-01-01';
      return 'string';
    case 'integer':
    case 'number':
      return 0;
    case 'boolean':
      return true;
    default:
      return null;
  }
}

function extractBodyExample(op: OpenApiOperation, schemas: Record<string, OpenApiSchema>): string | undefined {
  const json = op.requestBody?.content?.['application/json'];
  if (!json) return undefined;
  if (json.example !== undefined) return JSON.stringify(json.example, null, 2);
  if (!json.schema) return undefined;
  try {
    return JSON.stringify(exampleFromSchema(json.schema, schemas), null, 2);
  } catch {
    return undefined;
  }
}

export function parseEndpoints(schemaRaw: string | null | undefined): OpenApiEndpoint[] {
  const doc = parseSchema(schemaRaw);
  const paths = doc?.paths as Record<string, Record<string, OpenApiOperation | OpenApiParameter[]>> | undefined;
  if (!paths) return [];

  const schemas = ((doc?.components as { schemas?: Record<string, OpenApiSchema> } | undefined)?.schemas ?? {}) as Record<
    string,
    OpenApiSchema
  >;

  const list: OpenApiEndpoint[] = [];
  for (const [path, methods] of Object.entries(paths)) {
    const pathLevelParams = Array.isArray(methods.parameters) ? methods.parameters : [];
    for (const [method, info] of Object.entries(methods)) {
      if (!HTTP_OPERATIONS.has(method.toLowerCase())) continue;
      const op = info as OpenApiOperation;
      const opParams = Array.isArray(op.parameters) ? op.parameters : [];

      const merged = new Map<string, OpenApiParameter>();
      for (const p of [...pathLevelParams, ...opParams]) {
        merged.set(`${p.in}:${p.name}`, { name: p.name, in: p.in, required: p.required });
      }

      list.push({
        method: method.toUpperCase(),
        path,
        summary: op.summary,
        parameters: [...merged.values()],
        hasBody: op.requestBody != null || ['post', 'put', 'patch'].includes(method.toLowerCase()),
        bodyExample: extractBodyExample(op, schemas),
      });
    }
  }
  return list.sort((a, b) => a.path.localeCompare(b.path));
}

/** Date ISO 8601 UTC din backend. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return `${new Date(iso).toLocaleString('en-US', { timeZone: 'UTC' })} UTC`;
}
