// 5. UPC Database (upcdatabase.org, free key, 100 lookups a day): name and brand.
const { upc12 } = require('../barcodes');
const { getJson, product } = require('../http');

function url(code) {
  return `https://api.upcdatabase.org/product/${upc12(code)}`;
}

function read(body) {
  if (!body || body.success === false) return null;
  return product(body.title || body.description, body.brand || body.manufacturer, '', body.images);
}

async function lookup(code, { fetch, env }) {
  const headers = { Authorization: `Bearer ${env.UPCDATABASE_KEY}` };
  return read(await getJson(fetch, 'upcdatabase', url(code), { headers }));
}

module.exports = { id: 'upcdatabase', namesOnly: true, keys: ['UPCDATABASE_KEY'], lookup, read, url };
