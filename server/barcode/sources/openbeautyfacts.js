// 1. Open Beauty Facts (open database, ODbL): name, brand, ingredients and photo.
// API v3 with product_type=all finds every product type; a food or other product is
// redirected to its own website (Open Food Facts...), so redirects are followed.
const { variants } = require('../barcodes');
const { getJson, product, SourceError } = require('../http');

const FIELDS = [
  'code', 'product_name', 'product_name_en', 'brands',
  'ingredients_text', 'ingredients_text_en', 'image_front_url', 'image_url',
].join(',');

function url(code) {
  return `https://world.openbeautyfacts.org/api/v3/product/${code}?product_type=all&fields=${FIELDS}`;
}

// v3 answer -> our product, or null when not found
function read(body) {
  if (body === null) return null; // HTTP 404 = not found
  if (!body || typeof body.status !== 'string') throw new SourceError('openbeautyfacts', 'unexpected answer');
  if (body.status === 'failure') {
    if (body.result?.id === 'product_not_found') return null;
    throw new SourceError('openbeautyfacts', `failure (${body.result?.id || 'unknown'})`);
  }
  if (!body.status.startsWith('success') || !body.product) return null;
  const p = body.product;
  return product(
    [p.product_name, p.product_name_en],
    p.brands,
    [p.ingredients_text, p.ingredients_text_en],
    [p.image_front_url, p.image_url]
  );
}

async function lookup(code, { fetch }) {
  // Try the scanned form first, then the 12 and 13-digit ones
  for (const form of variants(code)) {
    const found = read(await getJson(fetch, 'openbeautyfacts', url(form)));
    if (found) return found;
  }
  return null;
}

module.exports = { id: 'openbeautyfacts', namesOnly: false, keys: [], lookup, read, url };
