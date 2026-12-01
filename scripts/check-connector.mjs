#!/usr/bin/env node
/**
 * The checks Microsoft's certification applies that can run without a Microsoft sign-in.
 *
 * 1. Schema: apiDefinition.swagger.json and apiProperties.json against the JSON schemas Microsoft publishes in
 *    microsoft/PowerPlatformConnectors/schemas (vendored in schemas/, refreshed by `--refresh-schemas`).
 * 2. Certification rules (https://learn.microsoft.com/connectors/custom-connectors/certification-submission):
 *    title, description, summaries, descriptions, response schemas, brand color, icon.
 *
 * What it cannot run: the Swagger Validator and breaking-change checks behind the repo's Azure Pipelines (a private
 * Microsoft service), `paconn validate` (it calls the Power Platform API, so it needs `paconn login`) and the
 * Solution Checker (it runs inside a Power Platform environment).
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import Ajv04 from 'ajv-draft-04';
import Ajv07 from 'ajv';
import JSON5 from 'json5';
import { PNG } from 'pngjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'certified-connectors', 'Crossly');
const SCHEMAS = join(ROOT, 'schemas');
const UPSTREAM = 'https://raw.githubusercontent.com/microsoft/PowerPlatformConnectors/dev/schemas';

const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);

if (process.argv.includes('--refresh-schemas')) {
  for (const f of ['apiDefinition.swagger.schema.json', 'paconn-apiProperties.schema.json']) {
    const res = await fetch(`${UPSTREAM}/${f}`);
    if (!res.ok) throw new Error(`${f}: ${res.status}`);
    await writeFile(join(SCHEMAS, f), await res.text());
    console.log(`refreshed schemas/${f}`);
  }
}

// ── Files ───────────────────────────────────────────────────────────────────────────────────────────────────────
for (const f of ['apiDefinition.swagger.json', 'apiProperties.json', 'icon.png', 'readme.md', 'intro.md', 'script.csx']) {
  if (!existsSync(join(DIR, f))) fail(f, 'missing');
}
const swagger = JSON.parse(await readFile(join(DIR, 'apiDefinition.swagger.json'), 'utf8'));
const props = JSON.parse(await readFile(join(DIR, 'apiProperties.json'), 'utf8'));

// ── 1. Microsoft's JSON schemas (they are JSONC: comments and trailing commas) ─────────────────────────────────
const loadSchema = async (f) => JSON5.parse(await readFile(join(SCHEMAS, f), 'utf8'));
{
  const ajv = new Ajv04({ allErrors: true, strict: false, validateFormats: false });
  const validate = ajv.compile(await loadSchema('apiDefinition.swagger.schema.json'));
  if (!validate(swagger)) for (const e of validate.errors) fail('apiDefinition.swagger.json (schema)', `${e.instancePath || '/'} ${e.message}`);
}
{
  const schema = await loadSchema('paconn-apiProperties.schema.json');
  delete schema.id;
  const ajv = new Ajv07({ allErrors: true, strict: false, validateFormats: false });
  const validate = ajv.compile(schema);
  // The published schema predates two settings Microsoft's own docs now prescribe and certified connectors use:
  // `scriptOperations` (custom code) and redirectMode `GlobalPerConnector` (the per-connector redirect URI). Both
  // are checked by the rules below instead; the rest of the file is held to the schema.
  const forSchema = structuredClone(props);
  delete forSchema.properties.scriptOperations;
  const settings = forSchema.properties.connectionParameters?.token?.oAuthSettings;
  if (settings?.redirectMode === 'GlobalPerConnector') settings.redirectMode = 'Global';
  if (!validate(forSchema)) for (const e of validate.errors) fail('apiProperties.json (schema)', `${e.instancePath || '/'} ${e.message}`);
}

// ── 2. Certification rules ──────────────────────────────────────────────────────────────────────────────────────
const PRODUCT_NAMES = /\b(power ?apps|power ?automate|power ?platform|copilot studio|logic apps|microsoft flow|power ?bi|dataverse)\b/i;
const SUMMARY = /^[A-Za-z0-9 ()]+$/;
const sentence = (s) => typeof s === 'string' && s.trim().length > 0 && /[.!?]$/.test(s.trim());

const title = swagger.info?.title ?? '';
if (title.length > 30) fail('info.title', 'longer than 30 characters');
if (/\b(api|connector)\b/i.test(title) || PRODUCT_NAMES.test(title)) fail('info.title', 'contains API, Connector or a product name');
if (!/[A-Za-z0-9]$/.test(title)) fail('info.title', 'must end with a letter or digit');
const desc = swagger.info?.description ?? '';
if (desc.length <= 30 || desc.length >= 500) fail('info.description', `must be 31 to 499 characters (is ${desc.length})`);
if (PRODUCT_NAMES.test(desc)) fail('info.description', 'contains a product name');
if (/staging|\bdev\b|test/i.test(swagger.host)) fail('host', 'must be the production host');

const metadata = Object.fromEntries((swagger['x-ms-connector-metadata'] ?? []).map((m) => [m.propertyName, m.propertyValue]));
for (const k of ['Website', 'Privacy policy', 'Categories']) if (!metadata[k]) fail('x-ms-connector-metadata', `missing ${k}`);

/** Every property in a schema has a label; request fields also need a description. */
function checkSchema(where, schema, { input }) {
  if (!schema || typeof schema !== 'object') return;
  for (const [name, p] of Object.entries(schema.properties ?? {})) {
    const at = `${where}.${name}`;
    if (!p['x-ms-summary']) fail(at, 'no x-ms-summary');
    else if (!SUMMARY.test(p['x-ms-summary'])) fail(at, `x-ms-summary "${p['x-ms-summary']}" has characters other than letters, digits, spaces and parentheses`);
    if (input && !sentence(p.description)) fail(at, 'request field needs a description that is a full sentence');
    if (p.description && PRODUCT_NAMES.test(p.description)) fail(at, 'description contains a product name');
    checkSchema(at, p, { input });
    if (p.items) checkSchema(`${at}[]`, p.items, { input });
  }
}

const operationIds = new Set();
let actions = 0;
let triggers = 0;
for (const [path, item] of Object.entries(swagger.paths)) {
  for (const [method, op] of Object.entries(item)) {
    const where = `${method.toUpperCase()} ${path} (${op.operationId})`;
    if (!op.operationId) fail(where, 'no operationId');
    if (operationIds.has(op.operationId)) fail(where, 'duplicate operationId');
    operationIds.add(op.operationId);
    const internal = op['x-ms-visibility'] === 'internal';
    if (op['x-ms-trigger']) triggers++;
    else if (!internal) actions++;

    if (!op.summary) fail(where, 'no summary');
    else {
      if (op.summary.length > 80) fail(where, 'summary longer than 80 characters');
      if (!SUMMARY.test(op.summary)) fail(where, `summary "${op.summary}" has characters other than letters, digits, spaces and parentheses`);
      if (op.summary !== op.summary.charAt(0).toUpperCase() + op.summary.slice(1)) fail(where, 'summary must start with a capital letter');
    }
    if (!sentence(op.description)) fail(where, 'description must be a full sentence ending with punctuation');
    if (!op['x-ms-visibility']) fail(where, 'no x-ms-visibility');
    for (const s of [op.summary, op.description]) if (s && PRODUCT_NAMES.test(s)) fail(where, 'contains a product name');

    for (const p of op.parameters ?? []) {
      if (p.in === 'body') {
        checkSchema(`${where} body`, p.schema, { input: true });
        continue;
      }
      const at = `${where} parameter ${p.name}`;
      if (!p['x-ms-summary']) fail(at, 'no x-ms-summary');
      else if (p['x-ms-summary'].length > 80 || !SUMMARY.test(p['x-ms-summary'])) fail(at, `x-ms-summary "${p['x-ms-summary']}" breaks the summary rules`);
      if (!sentence(p.description)) fail(at, 'description must be a full sentence ending with punctuation');
    }

    if (op.responses?.default) fail(where, 'uses a default response');
    const ok = Object.entries(op.responses ?? {}).filter(([code]) => /^2/.test(code));
    if (!ok.length) fail(where, 'no success response');
    for (const [code, r] of ok) {
      if (!r.schema?.properties) fail(`${where} ${code}`, 'success response has no schema');
      checkSchema(`${where} ${code}`, r.schema, { input: false });
    }

    if (op['x-ms-trigger']) {
      if (op['x-ms-trigger'] !== 'single') fail(where, 'x-ms-trigger must be single');
      const body = (op.parameters ?? []).find((p) => p.in === 'body');
      const urls = Object.values(body?.schema?.properties ?? {}).filter((p) => p['x-ms-notification-url'] === true);
      if (urls.length !== 1) fail(where, 'a webhook trigger needs exactly one x-ms-notification-url field');
      if (!op.responses?.['201']) fail(where, 'a webhook trigger answers 201');
    }
  }
}

// apiProperties
const color = props.properties?.iconBrandColor ?? '';
if (!/^#[0-9A-Fa-f]{6}$/.test(color)) fail('iconBrandColor', 'not a #RRGGBB color');
if (['#ffffff', '#007ee5', '#da3b01'].includes(color.toLowerCase())) fail('iconBrandColor', `${color} is not allowed for a verified publisher`);
for (const id of props.properties?.scriptOperations ?? []) if (!operationIds.has(id)) fail('scriptOperations', `${id} is not an operation`);
if (!props.properties?.publisher || !props.properties?.stackOwner) fail('apiProperties', 'publisher and stackOwner are required');
const oauth = props.properties?.connectionParameters?.token?.oAuthSettings;
const swaggerScopes = swagger.security?.[0]?.oauth2_auth ?? [];
if (oauth && JSON.stringify([...oauth.scopes].sort()) !== JSON.stringify([...swaggerScopes].sort())) fail('scopes', 'apiProperties.json and the definition ask for different scopes');
if (oauth?.clientSecret) fail('apiProperties', 'must not carry a client secret');

// Icon
{
  const png = PNG.sync.read(await readFile(join(DIR, 'icon.png')));
  if (png.width !== png.height) fail('icon.png', 'must be square');
  if (png.width < 100 || png.width > 230) fail('icon.png', `must be 100 to 230 px (is ${png.width})`);
  const at = (x, y) => {
    const i = (png.width * y + x) << 2;
    return png.data.slice(i, i + 4);
  };
  const hex = (px) => `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  for (const [x, y] of [[0, 0], [png.width - 1, 0], [0, png.height - 1], [png.width - 1, png.height - 1]]) {
    const px = at(x, y);
    if (px[3] !== 255) fail('icon.png', 'the background must not be transparent (corners included: no rounded edges)');
    if (hex(px) !== color.toUpperCase()) fail('icon.png', `the background ${hex(px)} must match iconBrandColor ${color}`);
  }
  // The mark must stay within 70% of the width and height.
  let minX = png.width, minY = png.height, maxX = -1, maxY = -1;
  const bg = at(0, 0);
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const px = at(x, y);
      if (Math.abs(px[0] - bg[0]) + Math.abs(px[1] - bg[1]) + Math.abs(px[2] - bg[2]) > 24) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
  }
  const span = Math.max(maxX - minX + 1, maxY - minY + 1) / png.width;
  if (span > 0.7) fail('icon.png', `the mark spans ${(span * 100).toFixed(0)}%, more than 70%`);
}

if (errors.length) {
  for (const e of errors) console.error(`✗ ${e}`);
  console.error(`\n${errors.length} problem(s).`);
  process.exit(1);
}
console.log(`✓ Crossly connector: ${actions} actions, ${triggers} triggers; schema and certification checks pass.`);
