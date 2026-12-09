// 3. UPCitemdb trial API (free, no key, about 100 requests a day): only the product name.
const { upc12 } = require('../barcodes');
const { getJson, product, SourceError } = require('../http');

function url(code) {
  return `https://api.upcitemdb.com/prod/trial/lookup?upc=${upc12(code)}`;
}

function read(body) {
  if (!body) return null;
  if (body.code === 'INVALID_UPC') return null;
  if (body.code !== 'OK') throw new SourceError('upcitemdb', body.code || 'unexpected answer');
  const item = (body.items || [])[0];
  return item ? product(item.title, item.brand, '', item.images) : null;
}

async function lookup(code, { fetch }) {
  // 400 = the code is not a valid UPC/EAN for them; 429 = daily limit reached (-> error)
  return read(await getJson(fetch, 'upcitemdb', url(code), {}, [200, 400]));
}

module.exports = { id: 'upcitemdb', namesOnly: true, keys: [], lookup, read, url };
