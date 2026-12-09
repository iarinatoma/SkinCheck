// 9. EAN-Search (ean-search.org, paid token): only the product name.
const { gtin13 } = require('../barcodes');
const { getJson, product, SourceError } = require('../http');

function url(code, token) {
  return `https://api.ean-search.org/api?op=barcode-lookup&format=json&token=${encodeURIComponent(token)}&ean=${gtin13(code)}`;
}

// [{ ean, name, categoryName }] or [{ error: "Barcode not found" }]
function read(body) {
  const item = Array.isArray(body) ? body[0] : body;
  if (!item) return null;
  if (item.error) {
    if (/not found/i.test(item.error)) return null;
    throw new SourceError('eansearch', item.error);
  }
  return product(item.name, '', '', null);
}

async function lookup(code, { fetch, env }) {
  return read(await getJson(fetch, 'eansearch', url(code, env.EANSEARCH_TOKEN)));
}

module.exports = { id: 'eansearch', namesOnly: true, keys: ['EANSEARCH_TOKEN'], lookup, read, url };
