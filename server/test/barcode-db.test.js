// GET / POST /barcode against a REAL PostgreSQL (from server/.env) with fake outside websites.
// Everything happens in a temporary schema that is dropped at the end; your data is not touched.
process.env.JWT_SECRET ||= 'test-secret';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Readable } = require('stream');
const express = require('express');
const { Pool } = require('pg');
const { signToken } = require('../auth');
const { createRouter } = require('../routes/barcode');
const sources = require('../barcode/sources');
const kroger = require('../barcode/sources/kroger');
const { importExport } = require('../import-obf');
const { fakeWeb, json } = require('./fake-web');

const SCHEMA = `test_barcode_${process.pid}`;
const TEACHER_12 = '072785146662';
const TEACHER_13 = '0072785146662';
const ALL_KEYS = {
  KROGER_CLIENT_ID: 'id', KROGER_CLIENT_SECRET: 'secret', UPCDATABASE_KEY: 'k1', OPENGTINDB_QUERYID: 'q1',
  GOUPC_KEY: 'k2', BARCODELOOKUP_KEY: 'k3', EANSEARCH_TOKEN: 'k4',
};
const quiet = { warn() {}, log() {} };

// The same settings as db.js: DATABASE_URL (Render) or the DB_* values
const config = process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME,
  user: process.env.DB_USER, password: process.env.DB_PASSWORD,
};
let admin;
let db;
let server;
let baseUrl;
let token;
let web = fakeWeb();
let env = {};

test.before(async () => {
  admin = new Pool(config);
  await admin.query(`CREATE SCHEMA ${SCHEMA}`);
  db = new Pool({ ...config, options: `-c search_path=${SCHEMA}` });
  for (const file of ['01_core.sql', '04_barcode_products.sql', '05_barcode_sources.sql', '05_barcode_sources.sql']) {
    await db.query(fs.readFileSync(path.join(__dirname, '..', 'schema', file), 'utf8'));
  }
  const user = await db.query(
    "INSERT INTO users (username, email, password_hash) VALUES ('andre', 'andre@test.ro', 'x') RETURNING id"
  );
  token = signToken(user.rows[0].id);

  const app = express();
  app.use(express.json());
  // web and env change from test to test
  app.use('/barcode', createRouter({
    db, sources, env: new Proxy({}, { get: (_, name) => env[name] }),
    fetch: (...args) => web(...args), log: quiet,
  }));
  app.use((error, req, res, next) => res.status(500).json({ error: error.message }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://localhost:${server.address().port}`;
});

test.after(async () => {
  server?.close();
  await db?.end();
  await admin?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await admin?.end();
});

test.beforeEach(async () => {
  await db.query('DELETE FROM barcode_products');
  kroger.forgetToken();
  web = fakeWeb();
  env = {};
});

async function call(method, code, body, auth = true) {
  const response = await fetch(`${baseUrl}/barcode/${code}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

const obfProduct = (code) => json(200, {
  code, status: 'success', result: { id: 'product_found' },
  product: { product_name: 'Teacher Cream', brands: 'Teacher Brand', ingredients_text: 'Aqua, Glycerin, Niacinamide' },
});
const isUrl = (host, part = '') => (url) => new URL(url).host === host && url.includes(part);

test('needs a login', async () => {
  assert.equal((await call('GET', TEACHER_13, null, false)).status, 401);
});

test('teacher code: 12 digits finds the product stored with 13 digits, then PostgreSQL answers', async () => {
  web = fakeWeb([[isUrl('world.openbeautyfacts.org', `/product/${TEACHER_13}?`), () => obfProduct(TEACHER_13)]]);
  const first = await call('GET', TEACHER_12);
  assert.equal(first.status, 200);
  assert.equal(first.body.name, 'Teacher Cream');
  assert.equal(first.body.ingredients, 'Aqua, Glycerin, Niacinamide');
  assert.equal(first.body.source, 'openbeautyfacts');
  assert.equal(first.body.key, '72785146662');
  assert.deepEqual(web.calls.map((c) => c.url.split('?')[0].split('/').pop()), [TEACHER_12, TEACHER_13]);

  const asked = web.calls.length;
  const second = await call('GET', TEACHER_13); // the other form: same row, no website asked
  assert.equal(second.status, 200);
  assert.equal(second.body.name, 'Teacher Cream');
  assert.equal(web.calls.length, asked);
});

test('teacher code: 13 digits finds the product stored with 12 digits', async () => {
  web = fakeWeb([[isUrl('world.openbeautyfacts.org', `/product/${TEACHER_12}?`), () => obfProduct(TEACHER_12)]]);
  const result = await call('GET', TEACHER_13);
  assert.equal(result.status, 200);
  assert.equal(result.body.ingredients, 'Aqua, Glycerin, Niacinamide');
});

test('openFDA is the second source', async () => {
  web = fakeWeb([[isUrl('api.fda.gov', '%220072785146662%22'), () => json(200, { results: [{
    openfda: { brand_name: ['Sport Sunscreen SPF 50'], manufacturer_name: ['Sun Labs'] },
    active_ingredient: ['Active ingredients Avobenzone 3% Octocrylene 10% Purpose Sunscreen'],
    inactive_ingredient: ['Inactive ingredients: water, glycerin.'],
  }] })]]);
  const result = await call('GET', TEACHER_12);
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'openfda');
  assert.equal(result.body.name, 'Sport Sunscreen SPF 50');
  assert.equal(result.body.brand, 'Sun Labs');
  assert.equal(result.body.ingredients, 'Avobenzone, Octocrylene, water, glycerin');
});

test('UPCitemdb gives a name; other name-only sources are skipped, ingredient sources still asked', async () => {
  env = { ...ALL_KEYS };
  web = fakeWeb([[isUrl('api.upcitemdb.com'), () => json(200, {
    code: 'OK', total: 1, items: [{ title: "Kiehl's Ultra Facial Cream 1.7 oz", brand: "KIEHL'S SINCE 1851" }],
  })]]);
  const result = await call('GET', TEACHER_13);
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'upcitemdb');
  assert.equal(result.body.ingredients, '');
  const hosts = new Set(web.hosts());
  for (const skipped of ['api.kroger.com', 'api.upcdatabase.org', 'opengtindb.org', 'api.ean-search.org']) {
    assert.ok(!hosts.has(skipped), `${skipped} should be skipped`);
  }
  assert.ok(hosts.has('go-upc.com') && hosts.has('api.barcodelookup.com'));
});

test('sources without a key in .env are skipped', async () => {
  const result = await call('GET', TEACHER_13);
  assert.equal(result.status, 404);
  assert.deepEqual([...new Set(web.hosts())], ['world.openbeautyfacts.org', 'api.fda.gov', 'api.upcitemdb.com']);
});

test('Kroger: OAuth token, then the 13-digit id without check digit', async () => {
  env = { ...ALL_KEYS };
  web = fakeWeb([[isUrl('api.kroger.com', 'filter.productId=0007278514666'), () => json(200, {
    data: [{ productId: '0007278514666', description: 'Gentle Skin Cleanser', brand: 'Cetaphil' }],
  })]]);
  const result = await call('GET', TEACHER_12);
  assert.equal(result.body.source, 'kroger');
  assert.equal(result.body.name, 'Gentle Skin Cleanser');
  const tokenCall = web.calls.find((c) => c.url.includes('/oauth2/token'));
  assert.equal(tokenCall.options.body, 'grant_type=client_credentials&scope=product.compact');
  assert.equal(tokenCall.options.headers.Authorization, `Basic ${Buffer.from('id:secret').toString('base64')}`);
  const productCall = web.calls.find((c) => c.url.includes('filter.productId'));
  assert.equal(productCall.options.headers.Authorization, 'Bearer kroger-token');
});

test('UPC Database answers with a name', async () => {
  env = { ...ALL_KEYS };
  web = fakeWeb([[isUrl('api.upcdatabase.org', TEACHER_12), () => json(200, { success: true, title: 'Hydrating Toner', brand: 'Pixi' })]]);
  const result = await call('GET', TEACHER_13);
  assert.equal(result.body.source, 'upcdatabase');
  assert.equal(result.body.brand, 'Pixi');
});

test('Open EAN/GTIN DB answers in Latin-1 key=value text', async () => {
  env = { ...ALL_KEYS };
  const latin1 = Buffer.from('error=0\n---\nname=Feuchtigkeitscreme\ndetailname=Gesichtscreme für Männer\nvendor=Nivea\n---\n', 'latin1');
  web = fakeWeb([[isUrl('opengtindb.org', `ean=${TEACHER_13}`), () => new Response(latin1, { status: 200 })]]);
  const result = await call('GET', TEACHER_12);
  assert.equal(result.body.source, 'opengtindb');
  assert.equal(result.body.name, 'Gesichtscreme für Männer');
});

test('Go-UPC gives ingredients and keeps the earlier name if it has none', async () => {
  env = { ...ALL_KEYS };
  web = fakeWeb([
    [isUrl('api.upcitemdb.com'), () => json(200, { code: 'OK', total: 1, items: [{ title: 'Nice Serum', brand: 'Nice' }] })],
    [isUrl('go-upc.com'), () => json(200, { product: { name: '', brand: '', ingredients: { text: 'Water, Niacinamide' } } })],
  ]);
  const result = await call('GET', TEACHER_13);
  assert.equal(result.body.source, 'goupc');
  assert.equal(result.body.name, 'Nice Serum');
  assert.equal(result.body.ingredients, 'Water, Niacinamide');
});

test('Barcode Lookup and EAN-Search', async () => {
  env = { ...ALL_KEYS };
  web = fakeWeb([[isUrl('api.barcodelookup.com'), () => json(200, {
    products: [{ title: 'Body Lotion', brand: 'Lotion Co', ingredients: 'Water, Shea Butter' }],
  })]]);
  assert.equal((await call('GET', TEACHER_13)).body.source, 'barcodelookup');

  await db.query('DELETE FROM barcode_products');
  web = fakeWeb([[isUrl('api.ean-search.org', `ean=${TEACHER_13}`), () => json(200, [{ ean: TEACHER_13, name: 'Lip Balm' }])]]);
  const result = await call('GET', TEACHER_12);
  assert.equal(result.body.source, 'eansearch');
  assert.equal(result.body.name, 'Lip Balm');
});

test('404 when nobody knows the code, 502 when a source was down', async () => {
  assert.equal((await call('GET', '3600523614455')).status, 404);
  web = fakeWeb([[isUrl('world.openbeautyfacts.org'), () => json(503, { status: 'failure' })]]);
  const down = await call('GET', '3600523614455');
  assert.equal(down.status, 502);
  assert.deepEqual(down.body, { error: 'source_unavailable', failed: ['openbeautyfacts'] });
  assert.equal((await call('GET', '123')).status, 400);
});

test('POST saves what a user typed, completes name-only rows and never overwrites ingredients', async () => {
  const typed = await call('POST', TEACHER_12, { name: 'My Cream', brand: 'Me', ingredients: 'Aqua, Glycerin' });
  assert.equal(typed.status, 201);
  assert.equal(typed.body.source, 'user');
  assert.equal((await call('GET', TEACHER_13)).body.ingredients, 'Aqua, Glycerin');
  assert.equal(web.calls.length, 0);

  const again = await call('POST', TEACHER_13, { name: 'Other', ingredients: 'Alcohol' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'ingredients_known');
  assert.equal(again.body.product.ingredients, 'Aqua, Glycerin');

  await db.query('DELETE FROM barcode_products');
  web = fakeWeb([[isUrl('api.upcitemdb.com'), () => json(200, { code: 'OK', total: 1, items: [{ title: 'Ultra Facial Cream', brand: "Kiehl's" }] })]]);
  await call('GET', TEACHER_13);
  const confirmed = await call('POST', TEACHER_13, {
    name: 'Ultra Facial Cream', brand: "Kiehl's", ingredients: 'Aqua, Glycerin, Squalane', catalogKey: 'kiehls ultra facial cream',
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.source, 'catalog');
  assert.equal(confirmed.body.catalogKey, 'kiehls ultra facial cream');

  assert.equal((await call('POST', TEACHER_13, { name: 'x', ingredients: '' })).status, 400);
});

test('name-only rows are asked again after 7 days', async () => {
  await db.query(
    `INSERT INTO barcode_products (barcode_key, code, name, source, checked_at)
     VALUES ('72785146662', $1, 'Old Name', 'upcitemdb', now() - interval '8 days')`, [TEACHER_13]
  );
  web = fakeWeb([[isUrl('world.openbeautyfacts.org', TEACHER_13), () => obfProduct(TEACHER_13)]]);
  const result = await call('GET', TEACHER_12);
  assert.equal(result.body.source, 'openbeautyfacts');
  assert.equal(result.body.ingredients, 'Aqua, Glycerin, Niacinamide');

  await db.query(`UPDATE barcode_products SET ingredients = '', source = 'upcitemdb', checked_at = now() - interval '2 days'`);
  const calls = web.calls.length;
  assert.equal((await call('GET', TEACHER_12)).body.ingredients, ''); // fresh enough: not asked
  assert.equal(web.calls.length, calls);
});

test('db:import-obf imports the TSV export in batches and keeps user and catalog rows', async () => {
  await call('POST', TEACHER_13, { name: 'Typed by a user', ingredients: 'Aqua' });
  const tsv = [
    'code\turl\tproduct_name\tbrands\tingredients_text\timage_url',
    `${TEACHER_12}\thttps://x\tExport Name\tExport Brand\tAqua, Alcohol\thttps://images.openbeautyfacts.org/a.jpg`,
    '3600523614455\thttps://x\tRevitalift Cream\tL\'Oréal Paris,L\'Oréal\tAqua, Glycerin\t',
    '3600523614455\thttps://x\tRevitalift Cream (newer line)\tL\'Oréal Paris\tAqua, Glycerin, Niacinamide\t',
    '12345\thttps://x\tBad code\t\t\t',
    '4005900000000\thttps://x\t\t\t\t',
    '4005808000000\thttps://x\tName Only\tNivea\t\t',
  ].join('\n');
  const stats = await importExport(db, Readable.from(zlib.gzipSync(Buffer.from(tsv, 'utf8'))), quiet);
  assert.deepEqual(stats, { lines: 6, usable: 4, written: 2 });

  const rows = (await db.query('SELECT * FROM barcode_products ORDER BY barcode_key')).rows;
  const byKey = Object.fromEntries(rows.map((r) => [r.barcode_key, r]));
  assert.equal(byKey['72785146662'].name, 'Typed by a user');
  assert.equal(byKey['72785146662'].source, 'user');
  assert.equal(byKey['3600523614455'].name, 'Revitalift Cream (newer line)');
  assert.equal(byKey['3600523614455'].brand, "L'Oréal Paris");
  assert.equal(byKey['4005808000000'].ingredients, '');
});
