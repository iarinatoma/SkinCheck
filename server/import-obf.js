// Imports the full nightly Open Beauty Facts export into barcode_products (Andre).
// Run with: npm run db:import-obf            (downloads the export, about 30 MB)
//      or:  npm run db:import-obf -- file.csv.gz   (a copy you already downloaded)
// The export is a tab-separated file WITHOUT quotes, gzip-compressed. Data: ODbL licence.
// Rows written by users ('user') or confirmed from our catalog ('catalog') are never overwritten.
require('dotenv').config();
const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');
const { Readable } = require('stream');
const { clean, key } = require('./barcode/barcodes');

const EXPORT_URL = 'https://static.openbeautyfacts.org/data/en.openbeautyfacts.org.products.csv.gz';
const BATCH_SIZE = 1000;

// One line of the export -> a row for barcode_products, or null if it is not usable
function readRow(fields, columns) {
  const value = (name) => (columns[name] === undefined ? '' : String(fields[columns[name]] || '').trim());
  const code = clean(value('code'));
  if (!code) return null;
  const name = value('product_name');
  const ingredients = value('ingredients_text');
  if (!name && !ingredients) return null;
  const image = value('image_url') || value('image_small_url');
  return {
    key: key(code),
    code,
    name: name.slice(0, 200),
    brand: value('brands').split(',')[0].trim().slice(0, 200),
    ingredients: ingredients.slice(0, 12000),
    imageUrl: image.startsWith('https://') ? image : null,
  };
}

// Writes one batch. The same product may appear twice in the export: keep the last one.
async function writeBatch(db, rows) {
  const unique = [...new Map(rows.map((r) => [r.key, r])).values()];
  const result = await db.query(
    `INSERT INTO barcode_products (barcode_key, code, name, brand, ingredients, image_url, source, checked_at)
     SELECT k, c, n, b, i, u, 'openbeautyfacts', now()
     FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS t(k, c, n, b, i, u)
     ON CONFLICT (barcode_key) DO UPDATE SET
       name        = COALESCE(NULLIF(EXCLUDED.name, ''), barcode_products.name),
       brand       = COALESCE(NULLIF(EXCLUDED.brand, ''), barcode_products.brand),
       ingredients = CASE WHEN EXCLUDED.ingredients <> '' THEN EXCLUDED.ingredients ELSE barcode_products.ingredients END,
       image_url   = COALESCE(EXCLUDED.image_url, barcode_products.image_url),
       source      = CASE WHEN EXCLUDED.ingredients <> '' OR barcode_products.ingredients = ''
                          THEN 'openbeautyfacts' ELSE barcode_products.source END,
       checked_at  = now()
     WHERE barcode_products.source NOT IN ('user', 'catalog')`,
    [
      unique.map((r) => r.key), unique.map((r) => r.code), unique.map((r) => r.name),
      unique.map((r) => r.brand), unique.map((r) => r.ingredients), unique.map((r) => r.imageUrl),
    ]
  );
  return result.rowCount;
}

// Reads the (gzip) export line by line and writes it in batches
async function importExport(db, input, log = console) {
  const lines = readline.createInterface({ input: input.pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let columns = null;
  let batch = [];
  const stats = { lines: 0, usable: 0, written: 0 };
  for await (const line of lines) {
    if (!columns) {
      columns = Object.fromEntries(line.split('\t').map((name, index) => [name.trim(), index]));
      if (columns.code === undefined) throw new Error('The export has no "code" column');
      continue;
    }
    stats.lines++;
    const row = readRow(line.split('\t'), columns);
    if (!row) continue;
    stats.usable++;
    batch.push(row);
    if (batch.length >= BATCH_SIZE) {
      stats.written += await writeBatch(db, batch);
      batch = [];
      if (stats.usable % 20000 === 0) log.log(`${stats.usable} products...`);
    }
  }
  if (batch.length > 0) stats.written += await writeBatch(db, batch);
  return stats;
}

async function open(file) {
  if (file) return fs.createReadStream(file);
  const response = await fetch(EXPORT_URL, { headers: { 'User-Agent': 'SkinCheck/1.0 (student project)' } });
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
  return Readable.fromWeb(response.body);
}

async function main() {
  const db = require('./db');
  const file = process.argv[2];
  console.log(`Importing ${file || EXPORT_URL}`);
  const stats = await importExport(db, await open(file));
  console.log(`${stats.lines} lines, ${stats.usable} usable products, ${stats.written} written or updated`);
  await db.end();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { readRow, writeBatch, importExport, EXPORT_URL };
