// 6. Open EAN/GTIN Database (opengtindb.org, free query id): name and vendor.
// The answer is plain text "key=value" lines in Latin-1 (ISO-8859-1), not JSON.
const { gtin13 } = require('../barcodes');
const { request, product, SourceError } = require('../http');

function url(code, queryId) {
  return `http://opengtindb.org/?ean=${gtin13(code)}&cmd=query&queryid=${encodeURIComponent(queryId)}`;
}

// "error=0\n---\nname=Creme\nvendor=Nivea\n---" -> { error: '0', name: 'Creme', vendor: 'Nivea' }
function parse(textBody) {
  const values = {};
  for (const line of String(textBody).split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const k = line.slice(0, at).trim();
    if (!(k in values)) values[k] = line.slice(at + 1).trim(); // first product only
  }
  return values;
}

// error 0 = found, 1 = not found; 2-8 = bad code, limit reached, bad query id, server error
function read(values) {
  if (values.error === '1') return null;
  if (values.error !== '0') throw new SourceError('opengtindb', `error=${values.error ?? '?'}`);
  return product([values.detailname, values.name], values.vendor, '', null);
}

async function lookup(code, { fetch, env }) {
  const response = await request(fetch, 'opengtindb', url(code, env.OPENGTINDB_QUERYID), {
    headers: { Accept: 'text/plain' },
  });
  if (response.status !== 200) throw new SourceError('opengtindb', `HTTP ${response.status}`);
  const body = new TextDecoder('latin1').decode(await response.arrayBuffer());
  return read(parse(body));
}

module.exports = { id: 'opengtindb', namesOnly: true, keys: ['OPENGTINDB_QUERYID'], lookup, read, parse, url };
