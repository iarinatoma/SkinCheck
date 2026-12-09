// 7. Go-UPC (paid, 7-day trial): name, brand, and sometimes the ingredients.
const { upc12 } = require('../barcodes');
const { getJson, product } = require('../http');

function url(code) {
  return `https://go-upc.com/api/v1/code/${upc12(code)}`;
}

function read(body) {
  const p = body?.product;
  if (!p) return null;
  const ingredients = typeof p.ingredients === 'string' ? p.ingredients : p.ingredients?.text;
  return product(p.name, p.brand, ingredients, p.imageUrl);
}

async function lookup(code, { fetch, env }) {
  const headers = { Authorization: `Bearer ${env.GOUPC_KEY}` };
  return read(await getJson(fetch, 'goupc', url(code), { headers }));
}

module.exports = { id: 'goupc', namesOnly: false, keys: ['GOUPC_KEY'], lookup, read, url };
