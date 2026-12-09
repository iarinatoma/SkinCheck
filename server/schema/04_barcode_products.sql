-- Shared barcode catalog (Andre): what one user finds or writes, everybody sees.
-- Filled by GET /barcode/:code (from the outside sources), POST /barcode/:code (users)
-- and npm run db:import-obf (the full Open Beauty Facts export).

CREATE TABLE IF NOT EXISTS barcode_products (
  -- the digits without the zeros in front: 072785146662 and 0072785146662 are one product
  barcode_key TEXT PRIMARY KEY CHECK (barcode_key ~ '^[1-9][0-9]{0,13}$'),
  code        TEXT NOT NULL CHECK (code ~ '^[0-9]{8,14}$'),   -- the form we first saw
  name        TEXT NOT NULL DEFAULT '',
  brand       TEXT NOT NULL DEFAULT '',
  ingredients TEXT NOT NULL DEFAULT '',                       -- '' = only the name is known
  image_url   TEXT,
  source      TEXT NOT NULL,
  catalog_key TEXT,                                           -- search_text of the app catalog product
  added_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),             -- when the sources were last asked
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT barcode_products_source_check
    CHECK (source IN ('openbeautyfacts', 'openfda', 'upcitemdb', 'user', 'catalog'))
);

-- Name-only rows are asked again after 7 days
CREATE INDEX IF NOT EXISTS barcode_products_name_only
  ON barcode_products (checked_at) WHERE ingredients = '';
