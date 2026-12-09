// 4. Kroger Products API (free developer account, OAuth2 client credentials,
// scope product.compact): name and brand of products sold in Kroger stores.
// The Kroger product id = 13 digits WITHOUT the check digit.
const { krogerId } = require('../barcodes');
const { getJson, request, product, text, SourceError } = require('../http');

const TOKEN_URL = 'https://api.kroger.com/v1/connect/oauth2/token';
let cached = { token: null, expires: 0, clientId: null };

async function token(fetch, env) {
  if (cached.token && cached.clientId === env.KROGER_CLIENT_ID && Date.now() < cached.expires) return cached.token;
  const basic = Buffer.from(`${env.KROGER_CLIENT_ID}:${env.KROGER_CLIENT_SECRET}`).toString('base64');
  const response = await request(fetch, 'kroger', TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=product.compact',
  });
  if (response.status !== 200) throw new SourceError('kroger', `token HTTP ${response.status}`);
  const body = await response.json().catch(() => ({}));
  if (!body.access_token) throw new SourceError('kroger', 'no access token');
  const seconds = Number(body.expires_in) || 1800;
  cached = { token: body.access_token, expires: Date.now() + (seconds - 60) * 1000, clientId: env.KROGER_CLIENT_ID };
  return cached.token;
}

function url(code) {
  return `https://api.kroger.com/v1/products?filter.productId=${krogerId(code)}`;
}

function read(body) {
  const item = Array.isArray(body?.data) ? body.data[0] : body?.data;
  if (!item) return null;
  const image = (item.images || []).flatMap((i) => i.sizes || []).map((s) => s.url);
  return product(item.description, item.brand, '', text(image));
}

async function lookup(code, { fetch, env }) {
  if (!krogerId(code)) return null;
  const access = await token(fetch, env);
  return read(await getJson(fetch, 'kroger', url(code), { headers: { Authorization: `Bearer ${access}` } }));
}

function forgetToken() {
  cached = { token: null, expires: 0, clientId: null };
}

module.exports = {
  id: 'kroger', namesOnly: true, keys: ['KROGER_CLIENT_ID', 'KROGER_CLIENT_SECRET'],
  lookup, read, url, forgetToken,
};
