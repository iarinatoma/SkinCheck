// Barcodes (Andre): GET /barcode/:code finds a product, POST /barcode/:code saves
// what a user confirmed or typed. Logged-in users only.
const express = require('express');
const { requireAuth } = require('../auth');
const { findBarcode, submitBarcode } = require('../barcode/lookup');

// deps can be replaced in the tests (another database, fake websites)
function createRouter(deps = {}) {
  const options = {
    db: deps.db || require('../db'),
    sources: deps.sources || require('../barcode/sources'),
    fetch: deps.fetch || globalThis.fetch,
    env: deps.env || process.env,
    log: deps.log || console,
  };
  const router = express.Router();

  // GET /barcode/0072785146662 -> 200 product, 404 nobody knows it, 502 not found and a source was down
  router.get('/:code', requireAuth, async (req, res) => {
    const { status, body } = await findBarcode(req.params.code, { ...options, now: Date.now() });
    res.status(status).json(body);
  });

  // POST /barcode/0072785146662 { name, brand, ingredients, catalogKey? } -> 201 / 200, 409 if ingredients are known
  router.post('/:code', requireAuth, async (req, res) => {
    const { status, body } = await submitBarcode(req.params.code, req.body, req.userId, options);
    res.status(status).json(body);
  });

  return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
