// Fake answers of the outside barcode websites, so the tests never use the internet.
// By default every site answers "not found" the way the real one does;
// a test passes its own answers for the URLs it cares about.

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function notFound(url) {
  const host = new URL(url).host;
  switch (host) {
    case 'world.openbeautyfacts.org':
      return json(404, { status: 'failure', result: { id: 'product_not_found' }, errors: [] });
    case 'api.fda.gov':
      return json(404, { error: { code: 'NOT_FOUND', message: 'No matches found!' } });
    case 'api.upcitemdb.com':
      return json(200, { code: 'OK', total: 0, offset: 0, items: [] });
    case 'api.kroger.com':
      if (url.includes('/oauth2/token')) return json(200, { access_token: 'kroger-token', expires_in: 1800 });
      return json(200, { data: [] });
    case 'api.upcdatabase.org':
      return json(404, { success: false, error: { code: 404, message: 'No data found' } });
    case 'opengtindb.org':
      return new Response('error=1\n', { status: 200 });
    case 'go-upc.com':
      return json(404, { error: 'Product not found' });
    case 'api.barcodelookup.com':
      return json(404, {});
    case 'api.ean-search.org':
      return json(200, [{ error: 'Barcode not found' }]);
    default:
      throw new Error(`unexpected request to ${url}`);
  }
}

// answers: [ [ (url) => boolean, () => Response ], ... ]
function fakeWeb(answers = []) {
  const calls = [];
  async function fetch(url, options = {}) {
    calls.push({ url: String(url), options });
    for (const [matches, answer] of answers) {
      if (matches(String(url), options)) return answer(String(url), options);
    }
    return notFound(String(url));
  }
  fetch.calls = calls;
  fetch.hosts = () => calls.map((c) => new URL(c.url).host);
  return fetch;
}

module.exports = { fakeWeb, json };
