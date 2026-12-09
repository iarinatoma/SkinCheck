// 8. Barcode Lookup (barcodelookup.com, paid, free test account): name, brand, ingredients.
const { upc12 } = require('../barcodes');
const { getJson, product } = require('../http');

function url(code, key) {
  return `https://api.barcodelookup.com/v3/products?barcode=${upc12(code)}&formatted=y&key=${encodeURIComponent(key)}`;
}

function read(body) {
  const p = (body?.products || [])[0];
  if (!p) return null;
  return product(p.title || p.product_name, p.brand || p.manufacturer, p.ingredients, p.images);
}

async function lookup(code, { fetch, env }) {
  return read(await getJson(fetch, 'barcodelookup', url(code, env.BARCODELOOKUP_KEY)));
}

module.exports = { id: 'barcodelookup', namesOnly: false, keys: ['BARCODELOOKUP_KEY'], lookup, read, url };
