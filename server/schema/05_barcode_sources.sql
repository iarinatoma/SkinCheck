-- More barcode sources (Kroger, UPC Database, Open EAN/GTIN DB, Go-UPC, Barcode Lookup,
-- EAN-Search). Replaces the CHECK on barcode_products.source; safe to run again.

ALTER TABLE barcode_products DROP CONSTRAINT IF EXISTS barcode_products_source_check;
ALTER TABLE barcode_products ADD CONSTRAINT barcode_products_source_check
  CHECK (source IN (
    'openbeautyfacts', 'openfda', 'upcitemdb', 'kroger', 'upcdatabase', 'opengtindb',
    'goupc', 'barcodelookup', 'eansearch', 'user', 'catalog'
  ));
