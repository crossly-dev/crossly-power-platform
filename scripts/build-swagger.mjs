#!/usr/bin/env node
/**
 * Builds certified-connectors/Crossly/apiDefinition.swagger.json (Swagger 2.0, the format Power Platform
 * connectors use) from Crossly's live OpenAPI 3 spec.
 *
 *   node scripts/build-swagger.mjs                 # reads https://crossly.net/openapi/seller.json
 *   node scripts/build-swagger.mjs --spec file.json
 *   node scripts/build-swagger.mjs --check         # exit 1 when the committed file differs from a fresh build
 *
 * The operation set and every user-facing string live in scripts/operations.mjs. This script only converts:
 * parameter types, request body fields and response schemas come from the spec, so a field Crossly renames or
 * retypes surfaces as a diff here instead of a broken flow.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OPERATIONS, TRIGGERS } from './operations.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'certified-connectors', 'Crossly', 'apiDefinition.swagger.json');
const SPEC_URL = 'https://crossly.net/openapi/seller.json';

/** The connector's version. Raise it with every submission; Microsoft also asks for a raise when the OAuth secret changes. */
const CONNECTOR_VERSION = '1.0.0';

/** OAuth scopes the operations need (Crossly scope ids; https://crossly.net/docs/api-scopes). */
export const SCOPES = [
  'openid',
  'offline_access',
  'listings:read',
  'listings:write',
  'inventory:read',
  'inventory:write',
  'orders:read',
  'orders:write',
  'sales:read',
  'analytics:read',
  'inbox:read',
  'inbox:write',
  'accounts:read',
  'webhooks:read',
  'webhooks:write',
];

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const warnings = [];
const warn = (msg) => warnings.push(msg);

async function loadSpec() {
  const file = argValue('--spec');
  if (file) return JSON.parse(await readFile(file, 'utf8'));
  const res = await fetch(SPEC_URL, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`GET ${SPEC_URL} answered ${res.status}`);
  return res.json();
}

// ── Strings ─────────────────────────────────────────────────────────────────────────────────────────────────────

const ACRONYMS = { id: 'ID', ids: 'IDs', url: 'URL', urls: 'URLs', sku: 'SKU', skus: 'SKUs', api: 'API', uri: 'URI', hs: 'HS', pat: 'PAT', ai: 'AI', iso: 'ISO', db: 'DB', zip: 'ZIP' };
/** Words spelled out in a label. */
const WORDS = { avg: 'average', qty: 'quantity' };
/** Whole names a word split cannot label well. */
const NAMES = { sold30d: 'Sold in last 30 days' };

/** `platformOrderId` → `Platform order ID`: an x-ms-summary (letters, digits, spaces and parentheses only). */
export function humanize(name) {
  if (NAMES[name]) return NAMES[name];
  const words = String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([a-z])([0-9])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/[^A-Za-z0-9 ()]/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.toLowerCase())
    .map((w) => WORDS[w] ?? w);
  return words
    .map((w, i) => ACRONYMS[w] ?? (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');
}

// ── Schema conversion (OpenAPI 3 → Swagger 2.0) ────────────────────────────────────────────────────────────────

const KEEP = ['type', 'format', 'enum', 'default', 'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems'];
const MAX_DEPTH = 4;

function makeConverter(spec) {
  const schemas = spec.components?.schemas ?? {};
  const deref = (s, seen = []) => {
    let x = s;
    while (x && x.$ref) {
      const name = x.$ref.split('/').pop();
      if (seen.includes(name)) return { type: 'object' };
      seen = [...seen, name];
      x = schemas[name];
    }
    return x ?? {};
  };

  /** Collapse anyOf/oneOf/allOf and OAS 3.1 type arrays into one schema plus a nullable flag. */
  function flatten(raw) {
    let s = deref(raw);
    let nullable = Boolean(s.nullable);
    if (Array.isArray(s.type)) {
      const types = s.type.filter((t) => t !== 'null');
      nullable ||= types.length < s.type.length;
      s = { ...s, type: types.length === 1 ? types[0] : undefined };
    }
    if (s.allOf) {
      const parts = s.allOf.map((p) => flatten(p).schema);
      const merged = { type: 'object', properties: {}, required: [] };
      for (const p of parts) {
        Object.assign(merged.properties, p.properties ?? {});
        merged.required.push(...(p.required ?? []));
      }
      const { allOf, ...rest } = s;
      s = { ...rest, ...merged };
    }
    const union = s.anyOf ?? s.oneOf;
    if (union) {
      const members = union.map((m) => deref(m)).filter((m) => !(m.type === 'null' || (m.enum && m.enum.length === 1 && m.enum[0] === null)));
      nullable ||= members.length < union.length;
      const { anyOf, oneOf, ...rest } = s;
      if (members.length === 1) {
        const inner = flatten(members[0]);
        return { schema: inner.schema, nullable: nullable || inner.nullable };
      }
      const flat = members.map((m) => flatten(m).schema);
      if (flat.every((m) => m.type === 'object' || m.properties)) {
        const properties = {};
        for (const m of flat) Object.assign(properties, m.properties ?? {});
        return { schema: { ...rest, type: 'object', properties }, nullable };
      }
      const types = [...new Set(flat.map((m) => m.type))];
      if (types.length === 1 && types[0] && types[0] !== 'array') {
        const enums = flat.every((m) => m.enum) ? [...new Set(flat.flatMap((m) => m.enum))] : undefined;
        return { schema: { ...rest, type: types[0], ...(enums ? { enum: enums } : {}) }, nullable };
      }
      // Mixed primitive types (for example number or string): leave the type open.
      return { schema: { ...rest, type: undefined }, nullable };
    }
    if (s.const !== undefined) s = { ...s, enum: [s.const] };
    return { schema: s, nullable };
  }

  /**
   * Convert one schema. `pick` keeps only these properties of an object (in this order); `nestedPick` does the
   * same for named child properties (an array's items included).
   */
  function convert(raw, { depth = 0, pick, nestedPick = {}, where = '' } = {}) {
    const { schema: s, nullable } = flatten(raw);
    const out = {};
    for (const k of KEEP) if (s[k] !== undefined && s[k] !== null) out[k] = s[k];
    if (out.enum) {
      out.enum = out.enum.filter((v) => v !== null);
      if (!out.enum.length) delete out.enum;
    }
    if (out.format && !['date-time', 'date', 'uuid', 'email', 'uri', 'int32', 'int64', 'float', 'double', 'byte', 'binary'].includes(out.format)) delete out.format;
    if (out.default !== undefined && typeof out.default === 'object') delete out.default;
    if (s.exclusiveMinimum !== undefined && typeof s.exclusiveMinimum === 'number') out.minimum = s.exclusiveMinimum;
    // The spec's own descriptions are written for developers (they cite code and migrations), so outputs carry
    // only their labels (x-ms-summary); descriptions a maker reads are the hand-written ones in operations.mjs.
    if (nullable) out['x-nullable'] = true;

    const isObject = s.type === 'object' || (s.properties && !s.type);
    if (isObject) {
      out.type = 'object';
      if (depth >= MAX_DEPTH) return out;
      const props = s.properties ?? {};
      const names = pick ?? Object.keys(props);
      const properties = {};
      for (const name of names) {
        if (!props[name]) {
          if (pick) warn(`${where}: picked field "${name}" is not in the spec`);
          continue;
        }
        const child = convert(props[name], {
          depth: depth + 1,
          pick: nestedPick[name],
          where: `${where}.${name}`,
        });
        child['x-ms-summary'] = humanize(name);
        properties[name] = child;
      }
      if (Object.keys(properties).length) out.properties = properties;
      // No `required` on outputs: the runtime checks a response against it, and a field Crossly leaves out of one
      // row (a marketplace that sends no fee) would fail the whole action.
      return out;
    }
    if (s.type === 'array') {
      out.type = 'array';
      const items = s.items ? convert(s.items, { depth: depth + 1, pick, nestedPick, where: `${where}[]` }) : {};
      delete items['x-ms-summary'];
      out.items = depth >= MAX_DEPTH ? { type: items.type ?? 'object' } : items;
      return out;
    }
    return out;
  }

  return { deref, flatten, convert };
}

// ── Operations ──────────────────────────────────────────────────────────────────────────────────────────────────

const ERROR_RESPONSE = { description: 'The error Crossly returned.' };

function buildOperation(spec, conv, op) {
  const specOp = spec.paths?.[op.path]?.[op.method];
  if (!specOp) throw new Error(`${op.method.toUpperCase()} ${op.path} (${op.id}) is not in the spec`);

  const parameters = [];
  const configured = op.params ?? {};
  for (const rawParam of specOp.parameters ?? []) {
    const p = conv.deref(rawParam);
    if (p.in === 'header' || p.in === 'cookie') continue;
    const cfg = configured[p.name];
    if (!cfg) {
      if (p.in === 'path' || p.required) throw new Error(`${op.id}: required parameter "${p.name}" has no strings in operations.mjs`);
      continue; // a filter this connector leaves out
    }
    const schema = conv.convert(p.schema ?? { type: 'string' }, { where: `${op.id}.${p.name}` });
    const param = {
      name: p.name,
      in: p.in,
      required: Boolean(p.required || p.in === 'path'),
      type: schema.type ?? 'string',
    };
    for (const k of ['format', 'enum', 'default', 'minimum', 'maximum', 'minLength', 'maxLength']) if (schema[k] !== undefined) param[k] = schema[k];
    if (param.type === 'array') {
      param.items = { type: schema.items?.type ?? 'string' };
      param.collectionFormat = 'multi';
    }
    param['x-ms-summary'] = cfg.summary;
    param.description = cfg.description;
    if (cfg.visibility) param['x-ms-visibility'] = cfg.visibility;
    if (cfg.dynamicValues) param['x-ms-dynamic-values'] = cfg.dynamicValues;
    parameters.push(param);
  }
  for (const name of Object.keys(configured)) {
    if (!parameters.some((p) => p.name === name)) throw new Error(`${op.id}: parameter "${name}" is not in the spec`);
  }

  if (op.body) {
    const specBody = specOp.requestBody?.content?.['application/json']?.schema;
    const bodySchema = specBody ? conv.flatten(specBody).schema : { properties: {} };
    const specProps = bodySchema.properties ?? {};
    const properties = {};
    for (const [name, cfg] of Object.entries(op.body.fields)) {
      properties[name] = bodyField(conv, op.id, name, cfg, specProps[name]);
    }
    parameters.push({
      name: 'body',
      in: 'body',
      required: true,
      schema: {
        type: 'object',
        ...(op.body.required?.length ? { required: op.body.required } : {}),
        properties,
      },
    });
  }

  const success = specOp.responses?.['200'] ?? specOp.responses?.['201'];
  const specResponse = success?.content?.['application/json']?.schema;
  let schema;
  if (specResponse) {
    if (op.list) {
      const flat = conv.flatten(specResponse).schema;
      const dataProp = flat.properties?.data;
      const item = dataProp ? conv.flatten(dataProp).schema.items : undefined;
      schema = {
        type: 'object',
        properties: {
          data: {
            type: 'array',
            'x-ms-summary': 'Results',
            description: 'The records on this page.',
            items: item ? stripSummary(conv.convert(item, { depth: 1, pick: op.pick, nestedPick: op.nestedPick, where: `${op.id}.data[]` })) : { type: 'object' },
          },
          ...(flat.properties?.pagination
            ? { pagination: { ...conv.convert(flat.properties.pagination, { depth: 1, where: `${op.id}.pagination` }), 'x-ms-summary': 'Pagination', 'x-ms-visibility': 'advanced' } }
            : {}),
        },
      };
    } else {
      let source = specResponse;
      if (op.baseFromList) {
        // The spec's schema for this response is incomplete: start from the list action's item and add what the
        // spec does type for this response (for example platformListings on a single item).
        const own = conv.flatten(specResponse).schema;
        const item = listItemSchema(spec, conv, op.baseFromList);
        source = { type: 'object', properties: { ...item.properties, ...(own.properties ?? {}) } };
      }
      schema = conv.convert(source, { pick: op.pick, nestedPick: op.nestedPick, where: op.id });
      for (const [prop, from] of Object.entries(op.nestedFromList ?? {})) {
        const item = listItemSchema(spec, conv, from.path);
        schema.properties[prop] = {
          ...conv.convert(item, { depth: 1, pick: from.pick, where: `${op.id}.${prop}` }),
          'x-ms-summary': humanize(prop),
        };
      }
    }
    if (!schema.properties) warn(`${op.id}: the response schema has no properties`);
  } else {
    warn(`${op.id}: the spec has no JSON response schema`);
  }

  const responses = {};
  const ok = { description: 'Success.', ...(schema ? { schema } : {}) };
  if (op.method === 'post' && specOp.responses?.['201'] === undefined) {
    // Crossly answers a create with 201 and an action with 200; the spec lists 200 for both. Describe both so the
    // outputs parse whichever arrives.
    responses['200'] = ok;
    responses['201'] = ok;
  } else {
    responses[specOp.responses?.['201'] ? '201' : '200'] = ok;
  }

  return {
    tags: [op.tag],
    summary: op.summary,
    description: op.description,
    operationId: op.id,
    'x-ms-visibility': op.visibility ?? 'important',
    parameters,
    responses: { ...responses, '400': ERROR_RESPONSE, '401': ERROR_RESPONSE, '404': ERROR_RESPONSE, '429': ERROR_RESPONSE },
  };
}

/** The item schema of a list action's `data` array (GET <path>). */
function listItemSchema(spec, conv, path) {
  const res = spec.paths?.[path]?.get?.responses?.['200']?.content?.['application/json']?.schema;
  const data = res ? conv.flatten(res).schema.properties?.data : undefined;
  const items = data ? conv.flatten(data).schema.items : undefined;
  if (!items) throw new Error(`GET ${path} has no list item schema`);
  return conv.flatten(items).schema;
}

function stripSummary(s) {
  delete s['x-ms-summary'];
  return s;
}

/** One request body field: its type from the spec (or from operations.mjs when the spec leaves it open). */
function bodyField(conv, opId, name, cfg, specProp) {
  let field;
  if (cfg.type || cfg.properties) {
    field = { type: cfg.type ?? 'object' };
    for (const k of ['enum', 'minimum', 'maximum']) if (cfg[k] !== undefined) field[k] = cfg[k];
    if (cfg.items) field.items = { ...cfg.items };
    if (cfg.properties) {
      field.properties = {};
      for (const [k, sub] of Object.entries(cfg.properties)) field.properties[k] = bodyField(conv, `${opId}.${name}`, k, sub, undefined);
      if (cfg.required) field.required = cfg.required;
    }
  } else if (specProp) {
    field = conv.convert(specProp, { depth: 1, where: `${opId}.body.${name}` });
    delete field.description;
    delete field['x-nullable'];
    if (field.type === 'object' && !field.properties) warn(`${opId}.body.${name}: an open object; give it properties in operations.mjs`);
    if (!field.type) field.type = 'string';
  } else {
    throw new Error(`${opId}: body field "${name}" is neither in the spec nor typed in operations.mjs`);
  }
  field['x-ms-summary'] = cfg.summary;
  field.description = cfg.description;
  if (cfg.visibility) field['x-ms-visibility'] = cfg.visibility;
  return field;
}

// ── Webhook triggers ────────────────────────────────────────────────────────────────────────────────────────────

/** The `data` payload of each event, from the examples in Crossly's webhook reference. */
async function eventPayloadSchemas() {
  const res = await fetch('https://crossly.net/docs/api-webhooks.md');
  if (!res.ok) throw new Error(`GET api-webhooks.md answered ${res.status}`);
  const md = await res.text();
  const out = {};
  for (const t of TRIGGERS) {
    const at = md.indexOf(`### \`${t.event}\``);
    if (at < 0) throw new Error(`api-webhooks.md has no section for ${t.event}`);
    const block = md.slice(at).match(/```json\n([\s\S]*?)```/);
    if (!block) throw new Error(`api-webhooks.md has no JSON example for ${t.event}`);
    const example = JSON.parse(block[1]);
    out[t.event] = schemaFromExample(example.data ?? {}, '');
  }
  return out;
}

/** A schema from a documented example: cents and counts are integers, money in dollars is a number. */
function schemaFromExample(value, key) {
  if (value === null) return { type: 'string', 'x-nullable': true };
  if (Array.isArray(value)) return { type: 'array', items: value.length ? stripSummary(schemaFromExample(value[0], key)) : { type: 'string' } };
  if (typeof value === 'object') {
    const properties = {};
    for (const [k, v] of Object.entries(value)) properties[k] = { ...schemaFromExample(v, k), 'x-ms-summary': humanize(k) };
    return { type: 'object', properties };
  }
  if (typeof value === 'number') return { type: Number.isInteger(value) && /Cents$|^quantity$/.test(key) ? 'integer' : 'number' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return { type: 'string', format: 'date-time' };
  return { type: 'string' };
}

function buildTrigger(t, dataSchema) {
  return {
    tags: ['Triggers'],
    summary: t.summary,
    description: t.description,
    operationId: t.id,
    'x-ms-trigger': 'single',
    'x-ms-trigger-hint': t.hint,
    'x-ms-visibility': 'important',
    parameters: [
      {
        name: 'body',
        in: 'body',
        required: true,
        schema: {
          type: 'object',
          required: ['url'],
          properties: {
            url: {
              type: 'string',
              'x-ms-notification-url': true,
              'x-ms-visibility': 'internal',
              'x-ms-summary': 'Callback URL',
              description: 'The URL Crossly sends the event to.',
            },
          },
        },
      },
    ],
    responses: {
      '201': {
        description: `The ${t.event} event Crossly sends.`,
        schema: {
          type: 'object',
          properties: {
            id: { type: 'string', 'x-ms-summary': 'Event ID', description: 'The ID of the event. Use it to skip a repeated delivery.' },
            type: { type: 'string', 'x-ms-summary': 'Event type', description: 'The event name.' },
            created: { type: 'string', format: 'date-time', 'x-ms-summary': 'Event time', description: 'When the event happened.' },
            test: { type: 'boolean', 'x-ms-summary': 'Is test', description: 'True when the event is a test sent from Crossly.', 'x-ms-visibility': 'advanced' },
            data: { ...dataSchema, 'x-ms-summary': 'Data', description: 'The details of the event.' },
          },
        },
      },
    },
  };
}

const DELETE_SUBSCRIPTION = {
  tags: ['Triggers'],
  summary: 'Delete a trigger subscription',
  description: 'Deletes the webhook subscription of a trigger. The platform calls it when a flow with the trigger is turned off or deleted.',
  operationId: 'DeleteTriggerSubscription',
  'x-ms-visibility': 'internal',
  parameters: [
    {
      name: 'id',
      in: 'path',
      required: true,
      type: 'string',
      'x-ms-summary': 'Subscription ID',
      description: 'The ID of the webhook subscription.',
    },
  ],
  responses: {
    '200': {
      description: 'Success.',
      schema: { type: 'object', properties: { ok: { type: 'boolean', 'x-ms-summary': 'OK', description: 'True when the subscription was deleted.' } } },
    },
  },
};

// ── Document ────────────────────────────────────────────────────────────────────────────────────────────────────

async function build() {
  const spec = await loadSpec();
  const conv = makeConverter(spec);
  const paths = {};
  for (const op of OPERATIONS) {
    paths[op.path] ??= {};
    if (paths[op.path][op.method]) throw new Error(`${op.method} ${op.path} is defined twice`);
    paths[op.path][op.method] = buildOperation(spec, conv, op);
  }
  const payloads = await eventPayloadSchemas();
  for (const t of TRIGGERS) paths[`/v1/webhooks/triggers/${t.slug}`] = { post: buildTrigger(t, payloads[t.event]) };
  paths['/v1/webhooks/{id}'] = { delete: DELETE_SUBSCRIPTION };

  const doc = {
    swagger: '2.0',
    info: {
      title: 'Crossly',
      description:
        'Crossly is a crosslisting platform for resellers: one inventory, listed on eBay, Poshmark, Mercari, Depop, Etsy and more, with sales detected and delisted everywhere at once. Create and crosspost listings, keep stock in sync, ship orders, answer offers and read sales reports.',
      version: CONNECTOR_VERSION,
      contact: { name: 'Crossly support', url: 'https://crossly.net/support', email: 'support@crossly.net' },
    },
    host: 'crossly.net',
    basePath: '/api',
    schemes: ['https'],
    consumes: ['application/json'],
    produces: ['application/json'],
    paths,
    definitions: {},
    parameters: {},
    responses: {},
    securityDefinitions: {
      oauth2_auth: {
        type: 'oauth2',
        flow: 'accessCode',
        authorizationUrl: 'https://crossly.net/atlas/oauth2/authorize',
        tokenUrl: 'https://crossly.net/atlas/oauth2/token',
        scopes: Object.fromEntries(SCOPES.map((s) => [s, s])),
      },
    },
    security: [{ oauth2_auth: SCOPES }],
    tags: [],
    'x-ms-connector-metadata': [
      { propertyName: 'Website', propertyValue: 'https://crossly.net' },
      { propertyName: 'Privacy policy', propertyValue: 'https://crossly.net/privacy' },
      { propertyName: 'Categories', propertyValue: 'Commerce;Sales and CRM' },
    ],
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

const text = await build();
for (const w of warnings) console.warn(`warning: ${w}`);
if (args.includes('--check')) {
  const current = await readFile(OUT, 'utf8').catch(() => '');
  if (current.replace(/\r\n/g, '\n') !== text) {
    console.error('apiDefinition.swagger.json is out of date with the live spec: run npm run build and commit the result.');
    process.exit(1);
  }
  console.log('apiDefinition.swagger.json matches the live spec.');
} else {
  await writeFile(OUT, text);
  const ops = Object.values(JSON.parse(text).paths).flatMap((p) => Object.values(p));
  const triggers = ops.filter((o) => o['x-ms-trigger']).length;
  const internal = ops.filter((o) => o['x-ms-visibility'] === 'internal').length;
  console.log(`wrote ${OUT}: ${ops.length - triggers - internal} actions, ${triggers} triggers, ${internal} internal`);
}
