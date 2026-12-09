// Small helpers shared by the barcode sources.
// "fetch" is passed in, so the tests can answer instead of the real websites.

const USER_AGENT = 'SkinCheck/1.0 (student project; https://github.com/iarinatoma/SkinCheck)';
const TIMEOUT_MS = 8000;

// Thrown when a source is down, over its daily limit or answers something we can't read.
// The route then answers 502 if nobody else knows the product.
class SourceError extends Error {
  constructor(source, message) {
    super(`${source}: ${message}`);
    this.source = source;
  }
}

async function request(fetch, source, url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      redirect: 'follow', // Open Beauty Facts sends food or other products to their own website
      ...options,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...options.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new SourceError(source, `network error (${error.message})`);
  }
  return response;
}

// Reads a JSON answer. 404 -> null (= not found); other errors -> SourceError
async function getJson(fetch, source, url, options = {}, okStatuses = [200]) {
  const response = await request(fetch, source, url, options);
  if (response.status === 404) return null;
  if (!okStatuses.includes(response.status)) throw new SourceError(source, `HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new SourceError(source, 'invalid JSON');
  }
}

// First non-empty text among the values (strings or lists of strings)
function text(...values) {
  for (const value of values) {
    const item = Array.isArray(value) ? value.find((v) => String(v ?? '').trim()) : value;
    const trimmed = String(item ?? '').trim();
    if (trimmed && trimmed !== 'null') return trimmed;
  }
  return '';
}

// The common shape every source returns: { name, brand, ingredients, imageUrl }
function product(name, brand, ingredients, imageUrl) {
  const result = { name: text(name), brand: text(brand), ingredients: text(ingredients), imageUrl: null };
  const image = text(imageUrl);
  if (image.startsWith('https://')) result.imageUrl = image;
  return result.name || result.ingredients ? result : null;
}

module.exports = { SourceError, request, getJson, text, product, USER_AGENT };
