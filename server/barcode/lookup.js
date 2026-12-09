// Barcode lookup for GET / POST /barcode/:code (Andre).
// 1) our shared PostgreSQL catalog (barcode_products), 2) the outside sources one by one.
// Everything found or written by a user is saved, so the next person gets it at once.
const { clean, key } = require('./barcodes');

const RECHECK_DAYS = 7; // name-only rows are asked again after a week
const LIMITS = { name: 200, brand: 200, ingredients: 12000, catalogKey: 300 };

// What the app gets back
function publicProduct(row) {
  return {
    code: row.code,
    key: row.barcode_key,
    name: row.name,
    brand: row.brand,
    ingredients: row.ingredients,
    imageUrl: row.image_url,
    source: row.source,
    catalogKey: row.catalog_key,
    checkedAt: row.checked_at,
  };
}

// A source with a key is used only when all its keys are in .env
function enabled(source, env) {
  return source.keys.every((name) => String(env[name] || '').trim() !== '');
}

function isStale(row, now) {
  return now - new Date(row.checked_at).getTime() >= RECHECK_DAYS * 24 * 60 * 60 * 1000;
}

// Asks the sources in order. Stops at the first one with ingredients.
// Sources that give only a name are skipped once we already have a name (saves daily limits).
async function askSources(code, { sources, fetch, env, log = console }) {
  let named = null;
  const failed = [];
  for (const source of sources) {
    if (!enabled(source, env)) continue;
    if (named && source.namesOnly) continue;
    try {
      const found = await source.lookup(code, { fetch, env });
      if (!found) continue;
      const result = { ...found, source: source.id };
      if (result.ingredients) {
        if (named) {
          result.name ||= named.name;
          result.brand ||= named.brand;
          result.imageUrl ||= named.imageUrl;
        }
        return { found: result, failed };
      }
      named ||= result;
    } catch (error) {
      failed.push(source.id);
      log.warn(`barcode ${code}: ${error.message}`);
    }
  }
  return { found: named, failed };
}

// Saves what a source found. Never replaces ingredients we already know.
async function saveFound(db, code, found) {
  const result = await db.query(
    `INSERT INTO barcode_products (barcode_key, code, name, brand, ingredients, image_url, source, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now())
     ON CONFLICT (barcode_key) DO UPDATE SET
       name        = COALESCE(NULLIF(EXCLUDED.name, ''), barcode_products.name),
       brand       = COALESCE(NULLIF(EXCLUDED.brand, ''), barcode_products.brand),
       ingredients = EXCLUDED.ingredients,
       image_url   = COALESCE(EXCLUDED.image_url, barcode_products.image_url),
       source      = EXCLUDED.source,
       checked_at  = now()
     WHERE barcode_products.ingredients = ''
     RETURNING *`,
    [key(code), code, found.name, found.brand, found.ingredients, found.imageUrl, found.source]
  );
  if (result.rows[0]) return result.rows[0];
  return (await db.query('SELECT * FROM barcode_products WHERE barcode_key = $1', [key(code)])).rows[0];
}

// GET /barcode/:code -> { status, body }
async function findBarcode(input, deps) {
  const { db, now = Date.now() } = deps;
  const code = clean(input);
  if (!code) return { status: 400, body: { error: 'invalid_barcode' } };

  const known = (await db.query('SELECT * FROM barcode_products WHERE barcode_key = $1', [key(code)])).rows[0];
  if (known && (known.ingredients || !isStale(known, now))) {
    return { status: 200, body: publicProduct(known) };
  }

  const { found, failed } = await askSources(code, deps);
  if (found) return { status: 200, body: publicProduct(await saveFound(db, code, found)) };
  if (known) {
    // Nothing new: remember that we asked, unless a source was down (then try again next time)
    if (failed.length === 0) {
      await db.query('UPDATE barcode_products SET checked_at = now() WHERE barcode_key = $1', [known.barcode_key]);
    }
    return { status: 200, body: publicProduct(known) };
  }
  if (failed.length > 0) return { status: 502, body: { error: 'source_unavailable', failed } };
  return { status: 404, body: { error: 'not_found' } };
}

function field(value, max) {
  const text = String(value ?? '').trim();
  return text.length <= max ? text : null;
}

// POST /barcode/:code { name, brand, ingredients, catalogKey? }
// A user confirmed a catalog product (catalogKey = its search_text) or typed the label.
async function submitBarcode(input, body, userId, { db }) {
  const code = clean(input);
  if (!code) return { status: 400, body: { error: 'invalid_barcode' } };
  const name = field(body?.name, LIMITS.name);
  const brand = field(body?.brand, LIMITS.brand);
  const ingredients = field(body?.ingredients, LIMITS.ingredients);
  const catalogKey = field(body?.catalogKey, LIMITS.catalogKey);
  if (name === null || brand === null || ingredients === null || catalogKey === null) {
    return { status: 400, body: { error: 'too_long' } };
  }
  if (ingredients.length < 3) return { status: 400, body: { error: 'ingredients_required' } };

  const result = await db.query(
    `INSERT INTO barcode_products
       (barcode_key, code, name, brand, ingredients, source, catalog_key, added_by, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (barcode_key) DO UPDATE SET
       name        = COALESCE(NULLIF(EXCLUDED.name, ''), barcode_products.name),
       brand       = COALESCE(NULLIF(EXCLUDED.brand, ''), barcode_products.brand),
       ingredients = EXCLUDED.ingredients,
       source      = EXCLUDED.source,
       catalog_key = EXCLUDED.catalog_key,
       added_by    = EXCLUDED.added_by,
       checked_at  = now()
     WHERE barcode_products.ingredients = ''
     RETURNING *, (xmax = 0) AS inserted`,
    [key(code), code, name, brand, ingredients, catalogKey ? 'catalog' : 'user', catalogKey || null, userId]
  );
  const row = result.rows[0];
  if (!row) {
    // Ingredients are already known: they are never overwritten
    const existing = (await db.query('SELECT * FROM barcode_products WHERE barcode_key = $1', [key(code)])).rows[0];
    return { status: 409, body: { error: 'ingredients_known', product: publicProduct(existing) } };
  }
  return { status: row.inserted ? 201 : 200, body: publicProduct(row) };
}

module.exports = { findBarcode, submitBarcode, askSources, enabled, isStale, publicProduct, RECHECK_DAYS };
